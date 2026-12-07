import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import type { CmdbSchema } from "../../schema/load.js";
import type { ExportManifest } from "./customer-export.js";

/**
 * Loads a customer export (customer-export.ts) into an install: the other
 * half of the round trip (BKP-13). Used to move a customer to a new install,
 * or to prove an export is complete by loading it into an empty one.
 *
 * - Every file is checked against the manifest's SHA-256 first; a damaged or
 *   edited export is refused before anything is written.
 * - Records get new ids in the target. Links between records (a ticket's
 *   caller, a person's organisation) are rewritten to the new ids; a link to
 *   something the export does not hold is left empty and reported.
 * - What is not carried over, by design: user accounts (they need new
 *   passwords; recreate them and send invitations), lifecycle states (a
 *   ticket starts in its first state; its original status and dates are in
 *   the export and noted in the History comment), and computed values.
 */

/** Values the engine computes or the lifecycle sets: never written on import. */
const COMPUTED_TYPES = new Set(["StopWatch", "SubItem", "MetaEnum", "Duration", "Blob", "Image", "Password", "OneWayPassword", "EncryptedString"]);
const COMPUTED_FIELDS = new Set(["ref", "last_update", "assignment_date", "close_date", "resolution_date", "last_pending_date", "friendlyname"]);

/** A case log as one imported entry, keeping each original entry's date and author in the text. */
function caseLogText(value: unknown): string | undefined {
  const entries = (value as { entries?: { date?: string; user_login?: string; message?: string }[] } | undefined)?.entries;
  if (!Array.isArray(entries) || entries.length === 0) return typeof value === "string" && value ? value : undefined;
  return entries
    .slice()
    .reverse()
    .map((e) => `[${e.date ?? ""} ${e.user_login ?? ""}]\n${e.message ?? ""}`)
    .join("\n\n");
}

/** Creation order: what is linked to comes before what links to it. */
export const IMPORT_ORDER = ["Organization", "Location", "Contact", "Contract", "Service", "FunctionalCI", "Document", "Ticket"] as const;

export interface ImportSource {
  read(path: string): Promise<Buffer | undefined>;
}

export class DirectorySource implements ImportSource {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  async read(path: string): Promise<Buffer | undefined> {
    const target = resolve(this.root, path);
    if (!target.startsWith(this.root + sep)) throw new Error(`Refusing to read outside the export folder: ${path}`);
    return readFile(target).catch(() => undefined);
  }
}

export class MapSource implements ImportSource {
  constructor(private readonly files: Map<string, Buffer>) {}
  async read(path: string): Promise<Buffer | undefined> {
    return this.files.get(path);
  }
}

export interface ImportOptions {
  /** Check and plan only; write nothing. */
  dryRun?: boolean;
  progress?: (line: string) => void;
}

export interface ImportReport {
  format: string;
  source: { customer: string; generatedAt: string };
  dryRun: boolean;
  created: Record<string, number>;
  attachments: number;
  skipped: Record<string, number>;
  /** Links to records the export did not hold, left empty. */
  unresolvedLinks: number;
  /** Old id -> new id, per record type. */
  idMap: Record<string, Record<string, number>>;
}

interface ExportedRow {
  id: number | string;
  class: string;
  fields: Record<string, unknown>;
}

export class CustomerImportService {
  constructor(
    private readonly client: ItopClient,
    private readonly schema: CmdbSchema,
  ) {}

  /** The export type a link target belongs to (Person -> Contact), if any. */
  private typeOf(target: string): string | undefined {
    return IMPORT_ORDER.find((t) => t === target || this.schema.lineage(target).includes(t));
  }

  async verify(source: ImportSource): Promise<ExportManifest> {
    const raw = await source.read("manifest.json");
    if (!raw) throw new Error("This folder has no manifest.json: it is not a customer export.");
    const manifest = JSON.parse(raw.toString("utf8")) as ExportManifest;
    if (manifest.format !== "arcus-customer-export/1") throw new Error(`Unknown export format "${String(manifest.format)}".`);
    for (const file of manifest.files) {
      const data = await source.read(file.path);
      if (!data) throw new Error(`The export is incomplete: ${file.path} is missing.`);
      const sum = createHash("sha256").update(data).digest("hex");
      if (sum !== file.sha256 || data.length !== file.bytes) {
        throw new Error(`The export is damaged or was changed: ${file.path} does not match its checksum.`);
      }
    }
    return manifest;
  }

  async run(source: ImportSource, options: ImportOptions = {}): Promise<ImportReport> {
    const manifest = await this.verify(source);
    const say = options.progress ?? (() => {});
    const dryRun = options.dryRun === true;
    const report: ImportReport = {
      format: manifest.format,
      source: { customer: manifest.customer, generatedAt: manifest.generatedAt },
      dryRun,
      created: {},
      attachments: 0,
      skipped: {},
      unresolvedLinks: 0,
      idMap: {},
    };
    const rowsOf = async (cls: string): Promise<ExportedRow[]> => {
      const data = await source.read(`records/${cls}.json`);
      return data ? (JSON.parse(data.toString("utf8")) as ExportedRow[]) : [];
    };

    // Accounts are never imported (no credentials travel); counted for the report.
    const users = await rowsOf("User");
    if (users.length) report.skipped["User"] = users.length;

    const all = new Map<string, ExportedRow[]>();
    for (const type of IMPORT_ORDER) all.set(type, await rowsOf(type));
    const exported = new Map<string, Set<string>>(IMPORT_ORDER.map((t) => [t, new Set(all.get(t)!.map((r) => String(r.id)))]));
    let fakeId = 0;
    const deferred: { cls: string; id: number; field: string; type: string; old: string }[] = [];

    for (const type of IMPORT_ORDER) {
      const map: Record<string, number> = (report.idMap[type] = {});
      let created = 0;
      for (const row of all.get(type)!) {
        const info = this.schema.get(row.class);
        if (!info || info.abstract) {
          report.skipped[row.class] = (report.skipped[row.class] ?? 0) + 1;
          continue;
        }
        const fields: Record<string, unknown> = {};
        const later: { field: string; type: string; old: string }[] = [];
        for (const code of info.writable) {
          const field = info.fields[code];
          const value = row.fields[code];
          if (!field || value === undefined || value === null || value === "") continue;
          if (COMPUTED_FIELDS.has(code) || COMPUTED_TYPES.has(field.type) || code === info.lifecycle?.attribute) continue;
          if (field.type === "CaseLog") {
            const text = caseLogText(value);
            if (text) fields[code] = text;
            continue;
          }
          if (field.ui === "picker") {
            const old = String(value);
            if (old === "0") continue;
            const targetType = field.target ? this.typeOf(field.target) : undefined;
            const mapped = targetType ? report.idMap[targetType]?.[old] : undefined;
            if (mapped !== undefined) fields[code] = mapped;
            else if (targetType && exported.get(targetType)?.has(old)) later.push({ field: code, type: targetType, old });
            else report.unresolvedLinks += 1;
            continue;
          }
          if (field.ui !== "scalar") continue;
          fields[code] = value;
        }
        const status = row.fields["status"];
        const comment = `Imported from a customer export of ${manifest.generatedAt.slice(0, 10)} (was #${row.id}${status ? `, status ${String(status)}` : ""})`;
        let newId: number;
        if (dryRun) newId = --fakeId;
        else {
          const result = await this.client.call(
            "core/create",
            { class: row.class, fields, output_fields: "id", comment },
            { asService: true },
          );
          newId = normalizeObjects(result.objects)[0]!.id;
        }
        map[String(row.id)] = newId;
        for (const l of later) deferred.push({ cls: row.class, id: newId, ...l });
        created += 1;
      }
      if (created) report.created[type] = created;
      say(`${type}: ${created}`);
    }

    // Links to records created after the one that holds them (a parent organisation, a parent ticket).
    for (const d of deferred) {
      const mapped = report.idMap[d.type]?.[d.old];
      if (mapped === undefined) {
        report.unresolvedLinks += 1;
        continue;
      }
      if (!dryRun) {
        await this.client.call(
          "core/update",
          { class: d.cls, key: d.id, fields: { [d.field]: mapped }, output_fields: "id", comment: "Imported link" },
          { asService: true },
        );
      }
    }

    const index = await source.read("records/Attachment.json");
    for (const a of index ? (JSON.parse(index.toString("utf8")) as Record<string, unknown>[]) : []) {
      const itemClass = String(a["item_class"] ?? "");
      const type = this.typeOf(itemClass);
      const itemId = type ? report.idMap[type]?.[String(a["item_id"])] : undefined;
      const data = await source.read(String(a["path"]));
      if (itemId === undefined || !data) {
        report.skipped["Attachment"] = (report.skipped["Attachment"] ?? 0) + 1;
        continue;
      }
      if (!dryRun) {
        await this.client.call(
          "core/create",
          {
            class: "Attachment",
            fields: {
              item_class: itemClass,
              item_id: itemId,
              contents: { data: data.toString("base64"), filename: String(a["filename"] ?? "file"), mimetype: String(a["mimetype"] ?? "application/octet-stream") },
            },
            output_fields: "id",
            comment: "Imported from a customer export",
          },
          { asService: true },
        );
      }
      report.attachments += 1;
    }
    say(`Attachments: ${report.attachments}`);
    return report;
  }
}
