import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createGzip, gunzipSync } from "node:zlib";
import type { Readable, Writable } from "node:stream";

import { AppError } from "../../core/errors.js";
import { currentCaller, currentTenant, runAsServiceAccount } from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import type { DocStore } from "../../shared/doc-store.js";
import { type CustomerExportService, type ExportManifest, type ExportSink, manifestDigest } from "./customer-export.js";

/**
 * Self-service full export for a customer's administrator (BKP-13): one
 * click starts the same complete export the operator runs from the command
 * line, packed as a .tar.gz the administrator downloads when it is ready.
 *
 * The job's state is kept in the BFF database (any instance can answer
 * "is it ready?"); the archive is written to DATA_EXPORT_DIR, which must be
 * storage every BFF instance shares when there is more than one. Archives
 * are deleted after `keepHours`.
 */
export interface ExportJob {
  id: string;
  tenantId: string;
  requestedBy: string;
  requestedAt: string;
  status: "running" | "ready" | "failed";
  finishedAt?: string;
  bytes?: number;
  counts?: Record<string, number>;
  attachments?: number;
  manifestSha256?: string;
  error?: string;
}

const KIND = "data-export";

/** A tar (ustar) stream, gzip-compressed, written as files arrive. */
export class TarGzSink implements ExportSink {
  private readonly gzip = createGzip();
  private readonly done: Promise<void>;

  constructor(out: Writable) {
    this.gzip.pipe(out);
    this.done = new Promise((ok, fail) => {
      out.on("finish", ok);
      out.on("error", fail);
      this.gzip.on("error", fail);
    });
  }

  private push(chunk: Buffer): Promise<void> {
    return new Promise((ok) => {
      if (this.gzip.write(chunk)) ok();
      else this.gzip.once("drain", ok);
    });
  }

  async write(path: string, data: string | Buffer): Promise<void> {
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
    await this.push(tarHeader(path, body.length));
    await this.push(body);
    const pad = (512 - (body.length % 512)) % 512;
    if (pad) await this.push(Buffer.alloc(pad));
  }

  async close(): Promise<void> {
    await this.push(Buffer.alloc(1024));
    this.gzip.end();
    await this.done;
  }
}

function tarHeader(path: string, size: number): Buffer {
  const h = Buffer.alloc(512);
  let name = path;
  let prefix = "";
  if (Buffer.byteLength(name) > 100) {
    const cut = path.lastIndexOf("/", 154);
    prefix = path.slice(0, cut);
    name = path.slice(cut + 1);
    if (Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) throw new Error(`Path too long for the archive: ${path}`);
  }
  h.write(name, 0, 100, "utf8");
  h.write("0000600\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, "0") + "\0", 136);
  h.write("        ", 148);
  h.write("0", 156);
  h.write("ustar\0" + "00", 257);
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

/** Reads a .tar.gz made by TarGzSink back into files (tests, and the import of a downloaded export). */
export function untarGz(archive: Buffer): Map<string, Buffer> {
  const tar = gunzipSync(archive);
  const files = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const text = (from: number, len: number) => header.subarray(from, from + len).toString("utf8").replace(/\0.*$/s, "");
    const name = text(0, 100);
    const prefix = text(345, 155);
    const size = parseInt(text(124, 12).trim(), 8);
    const path = prefix ? `${prefix}/${name}` : name;
    files.set(path, Buffer.from(tar.subarray(at + 512, at + 512 + size)));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

export class SelfServiceExport {
  private readonly dir: string;

  constructor(
    private readonly exporter: CustomerExportService,
    private readonly store: DocStore,
    dir: string,
    private readonly logger?: Logger,
    private readonly keepHours = 72,
  ) {
    this.dir = resolve(dir);
  }

  /** The tenant the caller administers; "" on a single-company install. Refuses an unscoped operator on a multi-tenant platform. */
  private scope(tenancyOn: boolean): { tenantId: string; orgIds?: number[]; name: string } {
    const tenant = currentTenant();
    if (tenant) return { tenantId: tenant.id, orgIds: tenant.orgIds, name: tenant.name };
    if (tenancyOn) {
      throw new AppError("forbidden", "Open this from a customer's site to export that customer; the platform-wide export is run from the command line.");
    }
    return { tenantId: "", name: "" };
  }

  async start(tenancyOn: boolean, attachments = true): Promise<ExportJob> {
    const scope = this.scope(tenancyOn);
    const running = (await this.list(tenancyOn)).find((j) => j.status === "running");
    if (running) throw new AppError("conflict", "An export is already being made. Wait for it to finish.");
    const job: ExportJob = {
      id: randomUUID(),
      tenantId: scope.tenantId,
      requestedBy: currentCaller()?.login ?? "",
      requestedAt: new Date().toISOString(),
      status: "running",
    };
    await this.store.put(scope.tenantId, KIND, job.id, job, job.requestedBy);
    this.logger?.info?.({ event: "data_export_requested", tenant: scope.tenantId, login: job.requestedBy, id: job.id }, "Self-service data export requested");
    // In the background, as the service account (as the command line does).
    void runAsServiceAccount(() => this.make(job, scope, attachments)).catch(() => undefined);
    return job;
  }

  private file(job: ExportJob): string {
    return join(this.dir, `${job.tenantId || "all"}-${job.id}.tar.gz`);
  }

  private async make(job: ExportJob, scope: { tenantId: string; orgIds?: number[]; name: string }, attachments: boolean): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true });
      const sink = new TarGzSink(createWriteStream(this.file(job), { mode: 0o600 }));
      const manifest: ExportManifest = await this.exporter.run(sink, {
        ...(scope.orgIds ? { orgIds: scope.orgIds } : {}),
        ...(scope.tenantId ? { tenantId: scope.tenantId } : {}),
        customer: scope.name || scope.tenantId,
        attachments,
      });
      await sink.close();
      const done: ExportJob = {
        ...job,
        status: "ready",
        finishedAt: new Date().toISOString(),
        bytes: (await stat(this.file(job))).size,
        counts: manifest.counts,
        attachments: manifest.attachments,
        manifestSha256: manifestDigest(manifest),
      };
      await this.store.put(job.tenantId, KIND, job.id, done, job.requestedBy);
      this.logger?.info?.({ event: "data_export_ready", tenant: job.tenantId, id: job.id, bytes: done.bytes }, "Self-service data export ready");
    } catch (error) {
      await rm(this.file(job), { force: true }).catch(() => undefined);
      const failed: ExportJob = { ...job, status: "failed", finishedAt: new Date().toISOString(), error: error instanceof Error ? error.message : String(error) };
      await this.store.put(job.tenantId, KIND, job.id, failed, job.requestedBy).catch(() => undefined);
      this.logger?.error?.({ err: error, tenant: job.tenantId, id: job.id }, "Self-service data export failed");
    }
  }

  async list(tenancyOn: boolean): Promise<ExportJob[]> {
    const { tenantId } = this.scope(tenancyOn);
    const jobs = (await this.store.list<ExportJob>(tenantId, KIND)).map((d) => d.body);
    const cutoff = Date.now() - this.keepHours * 3_600_000;
    const kept: ExportJob[] = [];
    for (const job of jobs) {
      if (Date.parse(job.finishedAt ?? job.requestedAt) < cutoff && job.status !== "running") {
        await rm(this.file(job), { force: true }).catch(() => undefined);
        await this.store.delete(tenantId, KIND, job.id).catch(() => undefined);
      } else kept.push(job);
    }
    return kept.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  }

  async get(tenancyOn: boolean, id: string): Promise<ExportJob> {
    const job = (await this.list(tenancyOn)).find((j) => j.id === id);
    if (!job) throw new AppError("not_found", "No such export.");
    return job;
  }

  /** The archive of a ready export, as a stream. */
  async download(tenancyOn: boolean, id: string): Promise<{ job: ExportJob; stream: Readable }> {
    const job = await this.get(tenancyOn, id);
    if (job.status !== "ready") throw new AppError("conflict", job.status === "running" ? "The export is not ready yet." : "That export failed.");
    this.logger?.info?.({ event: "data_export_downloaded", tenant: job.tenantId, id, login: currentCaller()?.login }, "Self-service data export downloaded");
    return { job, stream: createReadStream(this.file(job)) };
  }
}
