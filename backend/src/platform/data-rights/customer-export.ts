import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, type FlatObject } from "../../itop/normalize.js";
import { defuseFormulas, writeCsv } from "../transfer/csv.js";
import type { BffRecords } from "./bff-records.js";

/**
 * A customer's whole data set in open formats (readiness BKP-13): every
 * record as JSON and CSV, every attachment as its original file, the
 * platform's own settings for the customer as JSON, and a manifest with a
 * SHA-256 per file so the customer can check nothing was lost or changed.
 *
 *   manifest.json                 what is in the export, with checksums
 *   README.txt                    the layout, for the customer
 *   records/<Type>.json|.csv      one file pair per record type
 *   attachments/<Type>/<id>/...   the files attached to each record
 *   platform/<table>.json         the customer's settings kept by the platform
 *
 * The per-list Export button (CSV, Excel, PDF) stays the everyday way to
 * take a slice; this is the complete copy for an exit or an audit. It runs
 * from the command line (`npm run data -- export`), since a large customer's
 * export takes longer than a web request should.
 */

/** Record types exported, in this order; `scope` is how a record belongs to an organisation. */
export const EXPORT_TYPES: { cls: string; scope: string; fields: string }[] = [
  { cls: "Organization", scope: "id", fields: "*+" },
  { cls: "Location", scope: "org_id", fields: "*+" },
  { cls: "Contact", scope: "org_id", fields: "*+" },
  // Accounts without their credentials.
  { cls: "User", scope: "org_id", fields: "login,status,finalclass,contactid,contactid_friendlyname,language,profile_list,allowed_org_list" },
  { cls: "Ticket", scope: "org_id", fields: "*+" },
  { cls: "FunctionalCI", scope: "org_id", fields: "*+" },
  { cls: "Document", scope: "org_id", fields: "*+" },
  { cls: "Contract", scope: "org_id", fields: "*+" },
  { cls: "Service", scope: "org_id", fields: "*+" },
];

const PAGE = 500;
const ATTACHMENT_PAGE = 20;

/** Where the files go: a folder on disk, or memory in tests. */
export interface ExportSink {
  write(path: string, data: string | Buffer): Promise<void>;
}

export class DirectorySink implements ExportSink {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  async write(path: string, data: string | Buffer): Promise<void> {
    const target = resolve(this.root, path);
    if (!target.startsWith(this.root + sep)) throw new Error(`Refusing to write outside the export folder: ${path}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { mode: 0o600 });
  }
}

export class MemorySink implements ExportSink {
  readonly files = new Map<string, Buffer>();
  async write(path: string, data: string | Buffer): Promise<void> {
    this.files.set(path, Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8"));
  }
}

export interface ExportOptions {
  /** The customer's organisations; undefined = every organisation (a single-company install). */
  orgIds?: number[];
  /** The tenant id, for the platform's own rows; omitted without tenancy. */
  tenantId?: string;
  /** Default true. */
  attachments?: boolean;
  /** Shown in the manifest. */
  customer?: string;
  /** Progress lines, for the command line. */
  progress?: (line: string) => void;
}

export interface ManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface ExportManifest {
  format: "arcus-customer-export/1";
  generatedAt: string;
  customer: string;
  tenantId: string | null;
  organizations: number[] | "all";
  counts: Record<string, number>;
  attachments: number;
  files: ManifestFile[];
}

/** A file name safe on every OS, keeping the extension. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "_")
    .replace(/^\.+/, "_")
    .trim()
    .slice(-150);
  return cleaned || "file";
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Records to CSV: id, class, then every field seen in any row. */
export function recordsToCsv(rows: FlatObject[]): string {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row.fields)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  const table = [["id", "class", ...columns], ...rows.map((r) => [String(r.id), r.class, ...columns.map((c) => cell(r.fields[c]))])];
  return "﻿" + writeCsv(defuseFormulas(table), ",", '"');
}

export class CustomerExportService {
  constructor(
    private readonly client: ItopClient,
    private readonly records: BffRecords,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private where(scope: string, orgIds: number[] | undefined): string {
    if (orgIds === undefined) return "";
    const list = orgIds.length ? orgIds.map((id) => Number(id)).join(", ") : "-1";
    return ` WHERE ${scope} IN (${list})`;
  }

  /** Every page of a query. */
  private async *pages(cls: string, oql: string, fields: string, size: number): AsyncGenerator<FlatObject[]> {
    for (let page = 1; ; page += 1) {
      const result = await this.client.call(
        "core/get",
        { class: cls, key: oql, output_fields: fields, limit: size, page },
        { asService: true },
      );
      const rows = normalizeObjects(result.objects);
      if (rows.length) yield rows;
      if (rows.length < size) return;
    }
  }

  async run(sink: ExportSink, options: ExportOptions = {}): Promise<ExportManifest> {
    const files: ManifestFile[] = [];
    const counts: Record<string, number> = {};
    const say = options.progress ?? (() => {});
    const put = async (path: string, data: string | Buffer) => {
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
      await sink.write(path, bytes);
      files.push({ path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    };

    for (const type of EXPORT_TYPES) {
      const rows: FlatObject[] = [];
      for await (const page of this.pages(type.cls, `SELECT ${type.cls}${this.where(type.scope, options.orgIds)}`, type.fields, PAGE)) {
        rows.push(...page);
      }
      counts[type.cls] = rows.length;
      say(`${type.cls}: ${rows.length}`);
      await put(`records/${type.cls}.json`, JSON.stringify(rows.map((r) => ({ id: r.id, class: r.class, fields: r.fields })), null, 2));
      await put(`records/${type.cls}.csv`, recordsToCsv(rows));
    }

    let attachments = 0;
    if (options.attachments !== false) {
      const index: Record<string, unknown>[] = [];
      const oql = `SELECT Attachment${this.where("item_org_id", options.orgIds)}`;
      const fields = "item_class,item_id,creation_date,contents";
      for await (const page of this.pages("Attachment", oql, fields, ATTACHMENT_PAGE)) {
        for (const row of page) {
          const contents = (row.fields["contents"] ?? {}) as { data?: string; filename?: string; mimetype?: string };
          const itemClass = safeFileName(String(row.fields["item_class"] ?? "Unknown"));
          const itemId = String(Number(row.fields["item_id"] ?? 0));
          const name = `${row.id}-${safeFileName(contents.filename || `attachment-${row.id}`)}`;
          const path = join("attachments", itemClass, itemId, name).split(sep).join("/");
          await put(path, Buffer.from(contents.data ?? "", "base64"));
          index.push({
            id: row.id,
            item_class: row.fields["item_class"],
            item_id: row.fields["item_id"],
            filename: contents.filename ?? "",
            mimetype: contents.mimetype ?? "",
            creation_date: row.fields["creation_date"],
            path,
          });
          attachments += 1;
        }
      }
      say(`Attachments: ${attachments}`);
      await put("records/Attachment.json", JSON.stringify(index, null, 2));
    }

    if (options.tenantId) {
      const platform = await this.records.exportTenant(options.tenantId);
      for (const [table, rows] of Object.entries(platform)) {
        if (rows.length) await put(`platform/${table}.json`, JSON.stringify(rows, null, 2));
      }
    }

    await put("README.txt", README);
    const manifest: ExportManifest = {
      format: "arcus-customer-export/1",
      generatedAt: this.now().toISOString(),
      customer: options.customer ?? options.tenantId ?? "",
      tenantId: options.tenantId ?? null,
      organizations: options.orgIds ?? "all",
      counts,
      attachments,
      files,
    };
    await sink.write("manifest.json", JSON.stringify(manifest, null, 2));
    return manifest;
  }
}

/** The SHA-256 of a manifest as written: what the deletion certificate quotes. */
export function manifestDigest(manifest: ExportManifest): string {
  return createHash("sha256").update(JSON.stringify(manifest, null, 2)).digest("hex");
}

const README = `Customer data export
====================

This folder is a complete copy of your service desk data.

manifest.json        When the export was made, how many records of each type,
                     and every file with its size and SHA-256 checksum.
records/<Type>.json  Every record of that type: {id, class, fields}. Links to
                     other records appear as <field>_id (the other record's id)
                     and <field>_id_friendlyname (its name).
records/<Type>.csv   The same records as a spreadsheet (UTF-8, comma-separated).
                     Lists inside a record (linked contacts, log entries) are
                     JSON text in their cell.
records/Attachment.json  Every attached file: the record it belongs to and
                     where the file is in attachments/.
attachments/<Type>/<record id>/<file>  The files themselves, as uploaded.
platform/*.json      Settings kept for you by the platform: branding, request
                     forms, assignment rules, saved documents.

Types: Organization, Location, Contact (people and teams), User (accounts,
without passwords), Ticket (requests, incidents, problems, changes),
FunctionalCI (configuration items), Document, Contract, Service.

To check the copy: compute the SHA-256 of each file and compare it with
manifest.json (PowerShell: Get-FileHash <file>; Linux: sha256sum <file>).
`;
