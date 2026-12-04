import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import type { CmdbSchema } from "../../schema/load.js";
import { EXPORT_TYPES, MemorySink, type CustomerExportService } from "./customer-export.js";

/**
 * Single-tenant restore (BKP-08) and restore into a sandbox (BKP-09).
 *
 * The database is shared by every customer, so a backup can only be
 * restored whole. One customer is restored in three steps
 * (docs/operations/tenant-restore.md):
 *   1. the backup (and binary logs up to the chosen time, where they are
 *      kept) is restored into a separate scratch copy -- never production;
 *   2. the customer's records are exported from the scratch copy with the
 *      customer export (BKP-13): that folder is the snapshot;
 *   3. this module compares the snapshot with the live records and puts
 *      back what the customer chooses: records deleted since, fields
 *      changed since -- or copies the whole snapshot into a sandbox tenant.
 *
 * What it cannot put back (the data model does not allow it through the
 * API): the original ids of recreated records, their history, a ticket's
 * state (a recreated ticket starts as new) and its log entries, link
 * records between CIs, attachments (they are in the export's files and are
 * re-attached by hand). The plan says which records are affected.
 */

export interface SnapshotRecord {
  id: number;
  class: string;
  fields: Record<string, unknown>;
}

/** The records of a customer export, by export type (Organization, Contact, Ticket...). */
export type Snapshot = Record<string, SnapshotRecord[]>;

export function readSnapshot(dir: string): Snapshot {
  const out: Snapshot = {};
  for (const { cls } of EXPORT_TYPES) {
    const path = join(dir, "records", `${cls}.json`);
    if (!existsSync(path)) throw new Error(`${path} is missing: is ${dir} a customer export?`);
    out[cls] = JSON.parse(readFileSync(path, "utf8")) as SnapshotRecord[];
  }
  return out;
}

/** The same records read live, through the export itself (so the two compare like for like). */
export async function liveSnapshot(exporter: CustomerExportService, orgIds: number[] | undefined): Promise<Snapshot> {
  const sink = new MemorySink();
  await exporter.run(sink, { ...(orgIds ? { orgIds } : {}), attachments: false });
  const out: Snapshot = {};
  for (const { cls } of EXPORT_TYPES) {
    const file = sink.files.get(`records/${cls}.json`);
    out[cls] = file ? (JSON.parse(file.toString("utf8")) as SnapshotRecord[]) : [];
  }
  return out;
}

/** Field types that are not written back: computed, links, logs, files. */
const SKIP_TYPES = new Set([
  "ExternalField",
  "LinkedSet",
  "LinkedSetIndirect",
  "CaseLog",
  "Image",
  "Blob",
  "Dashboard",
  "StopWatch",
  "SubItem",
  "FriendlyName",
  "Password",
  "OneWayPassword",
]);
const KEY_TYPES = new Set(["ExternalKey", "HierarchicalKey"]);
/** Never sent: the ticket's reference is iTop's to give, and the lifecycle moves only by its actions. */
const NEVER = new Set(["ref", "status", "operational_status", "finalclass", "friendlyname"]);

export interface RestoreField {
  code: string;
  type: string;
  /** For a key: the class it points at. */
  target?: string;
}

/** The fields of a class that can be written back. */
export function restorableFields(schema: CmdbSchema, className: string): RestoreField[] {
  const info = schema.get(className);
  if (!info) return [];
  const lifecycle = info.lifecycle?.attribute;
  return info.writable
    .filter((code) => code !== lifecycle && !NEVER.has(code))
    .map((code) => ({ code, type: info.fields[code]?.type ?? "", ...(info.fields[code]?.target ? { target: info.fields[code]!.target! } : {}) }))
    .filter((f) => f.type && !SKIP_TYPES.has(f.type));
}

export interface RecordRef {
  id: number;
  class: string;
  /** A name a person recognises: name, ref or title. */
  label: string;
}

export interface FieldChange {
  code: string;
  snapshot: unknown;
  live: unknown;
}

export interface TypePlan {
  type: string;
  /** In the snapshot, gone now. */
  deleted: RecordRef[];
  /** In both, with restorable fields that differ. */
  changed: (RecordRef & { fields: FieldChange[] })[];
  /** Made after the snapshot: left alone by a restore, listed so nothing is a surprise. */
  created: RecordRef[];
}

export interface RestorePlan {
  generatedAt: string;
  types: TypePlan[];
  totals: { deleted: number; changed: number; created: number };
  /** What a restore will not bring back for these records. */
  limits: string[];
}

const labelOf = (r: SnapshotRecord): string => String(r.fields["ref"] ?? r.fields["friendlyname"] ?? r.fields["name"] ?? r.fields["title"] ?? `#${r.id}`);
const ref = (r: SnapshotRecord): RecordRef => ({ id: r.id, class: r.class, label: labelOf(r) });
const same = (a: unknown, b: unknown) => String(a ?? "") === String(b ?? "");

export function planRestore(schema: CmdbSchema, snapshot: Snapshot, live: Snapshot, now = new Date()): RestorePlan {
  const types: TypePlan[] = [];
  for (const { cls } of EXPORT_TYPES) {
    const before = snapshot[cls] ?? [];
    const nowById = new Map((live[cls] ?? []).map((r) => [r.id, r]));
    const thenIds = new Set(before.map((r) => r.id));
    const plan: TypePlan = { type: cls, deleted: [], changed: [], created: [] };
    for (const record of before) {
      const current = nowById.get(record.id);
      if (!current) {
        plan.deleted.push(ref(record));
        continue;
      }
      const fields = restorableFields(schema, record.class)
        .filter((f) => !same(record.fields[f.code], current.fields[f.code]))
        .map((f) => ({ code: f.code, snapshot: record.fields[f.code] ?? null, live: current.fields[f.code] ?? null }));
      if (fields.length) plan.changed.push({ ...ref(record), fields });
    }
    for (const r of live[cls] ?? []) if (!thenIds.has(r.id)) plan.created.push(ref(r));
    types.push(plan);
  }
  const totals = types.reduce((t, p) => ({ deleted: t.deleted + p.deleted.length, changed: t.changed + p.changed.length, created: t.created + p.created.length }), { deleted: 0, changed: 0, created: 0 });
  const limits = [
    "Recreated records get new ids (and tickets new references); links to them from records not restored are not repaired.",
    "History, ticket logs, attachments and CI-to-CI links are not restored through the API; attachments are in the snapshot's files folder.",
    "A recreated ticket starts in its first state; its original state is in the snapshot for reference.",
  ];
  return { generatedAt: now.toISOString(), types, totals, limits };
}

export type RestoreMode =
  /** Recreate what was deleted since the snapshot. */
  | "recreate-deleted"
  /** Put changed fields back to their snapshot values. */
  | "revert-changed"
  /** Copy every snapshot record into another tenant (a sandbox), organisations mapped. */
  | "copy";

export interface RestoreOptions {
  mode: RestoreMode;
  /** Export types to act on; default all. */
  types?: string[];
  /** Only these record ids (recreate/revert). */
  ids?: number[];
  /** copy: snapshot organisation id -> target organisation id. Every organisation in the snapshot needs one. */
  orgMap?: Record<number, number>;
  /**
   * copy: keep keys to records outside the snapshot (brands, models, a provider)
   * as they are -- right on the same installation, wrong on another; default false (dropped).
   */
  keepOutsideKeys?: boolean;
  dryRun: boolean;
}

export interface RestoreResult {
  mode: RestoreMode;
  dryRun: boolean;
  created: { type: string; class: string; oldId: number; newId: number | null; label: string }[];
  updated: { type: string; class: string; id: number; fields: string[] }[];
  warnings: string[];
  errors: string[];
}

/** Applies a restore. Organisations first, tickets last, so what a record points at exists before it. */
export async function applyRestore(
  client: ItopClient,
  schema: CmdbSchema,
  snapshot: Snapshot,
  plan: RestorePlan,
  options: RestoreOptions,
): Promise<RestoreResult> {
  const result: RestoreResult = { mode: options.mode, dryRun: options.dryRun, created: [], updated: [], warnings: [], errors: [] };
  const wanted = (type: string) => !options.types?.length || options.types.includes(type);
  const pickId = (id: number) => !options.ids?.length || options.ids.includes(id);
  const inSnapshot = new Set<number>();
  for (const records of Object.values(snapshot)) for (const r of records) inSnapshot.add(r.id);
  const deletedIds = new Set(plan.types.flatMap((t) => t.deleted.map((d) => d.id)));
  /** old id -> new id, for records this run creates. */
  const idMap = new Map<number, number>();
  /** Keys pointing at a record created later in the run: set in a second pass. */
  const deferred: { cls: string; newId: number; code: string; oldTarget: number }[] = [];
  let fakeId = -1;

  if (options.mode === "copy") {
    const orgs = snapshot["Organization"] ?? [];
    const missing = orgs.filter((o) => !options.orgMap?.[o.id]);
    if (missing.length) throw new Error(`Map every organisation of the snapshot to one of the target's: ${missing.map((o) => `${labelOf(o)} (${o.id})`).join(", ")}.`);
    for (const o of orgs) idMap.set(o.id, options.orgMap![o.id]!);
  }

  /** A key's value to write, or undefined to leave the field out. */
  const keyValue = (record: SnapshotRecord, field: RestoreField, value: number, pending: Set<number>): number | "defer" | undefined => {
    if (!value) return 0;
    if (idMap.has(value)) return idMap.get(value)!;
    if (pending.has(value)) return "defer";
    if (options.mode === "copy") {
      if (inSnapshot.has(value)) return "defer";
      if (options.keepOutsideKeys) return value;
      result.warnings.push(`${labelOf(record)}: ${field.code} pointed at ${field.target ?? "a record"} ${value} outside the snapshot; left empty.`);
      return undefined;
    }
    if (deletedIds.has(value)) {
      result.warnings.push(`${labelOf(record)}: ${field.code} pointed at ${field.target ?? "a record"} ${value}, deleted and not restored; left empty.`);
      return undefined;
    }
    return value;
  };

  const fieldsFor = (record: SnapshotRecord, pending: Set<number>, onlyCodes?: string[]) => {
    const fields: Record<string, unknown> = {};
    const later: { code: string; oldTarget: number }[] = [];
    for (const f of restorableFields(schema, record.class)) {
      if (onlyCodes && !onlyCodes.includes(f.code)) continue;
      const value = record.fields[f.code];
      if (value === undefined || value === null) continue;
      if (KEY_TYPES.has(f.type)) {
        const v = keyValue(record, f, Number(value), pending);
        if (v === "defer") later.push({ code: f.code, oldTarget: Number(value) });
        else if (v !== undefined) fields[f.code] = v;
      } else fields[f.code] = value;
    }
    return { fields, later };
  };

  for (const { cls } of EXPORT_TYPES) {
    if (!wanted(cls)) continue;
    const typePlan = plan.types.find((t) => t.type === cls)!;
    if (options.mode === "revert-changed") {
      const byId = new Map((snapshot[cls] ?? []).map((r) => [r.id, r]));
      for (const change of typePlan.changed.filter((c) => pickId(c.id))) {
        const record = byId.get(change.id)!;
        const { fields } = fieldsFor(record, new Set(), change.fields.map((f) => f.code));
        if (!Object.keys(fields).length) continue;
        try {
          if (!options.dryRun) await client.call("core/update", { class: record.class, key: record.id, fields, comment: "Restored from a backup" });
          result.updated.push({ type: cls, class: record.class, id: record.id, fields: Object.keys(fields) });
        } catch (err) {
          result.errors.push(`${labelOf(record)}: ${(err as Error).message}`);
        }
      }
      continue;
    }
    if (options.mode === "copy" && cls === "Organization") continue;
    const records =
      options.mode === "copy"
        ? (snapshot[cls] ?? [])
        : (snapshot[cls] ?? []).filter((r) => typePlan.deleted.some((d) => d.id === r.id) && pickId(r.id));
    // Accounts are not recreated: they carry credentials and profiles, which a person sets again.
    if (cls === "User") {
      if (records.length) result.warnings.push(`${records.length} user account(s) not recreated: create them again in User admin (credentials and profiles are not in a backup export).`);
      continue;
    }
    const pending = new Set(records.map((r) => r.id));
    for (const record of records) {
      const { fields, later } = fieldsFor(record, pending);
      try {
        let newId: number;
        if (options.dryRun) newId = fakeId--;
        else {
          const created = await client.call("core/create", { class: record.class, fields, comment: "Restored from a backup", output_fields: "id" });
          newId = normalizeObjects(created.objects)[0]!.id;
        }
        idMap.set(record.id, newId);
        pending.delete(record.id);
        for (const l of later) deferred.push({ cls: record.class, newId, ...l });
        result.created.push({ type: cls, class: record.class, oldId: record.id, newId: options.dryRun ? null : newId, label: labelOf(record) });
      } catch (err) {
        pending.delete(record.id);
        result.errors.push(`${labelOf(record)} (${record.class} ${record.id}): ${(err as Error).message}`);
      }
    }
  }

  for (const d of deferred) {
    const target = idMap.get(d.oldTarget);
    if (!target) {
      result.warnings.push(`${d.cls} ${d.newId}: ${d.code} pointed at record ${d.oldTarget}, which was not restored; left empty.`);
      continue;
    }
    if (options.dryRun) continue;
    try {
      await client.call("core/update", { class: d.cls, key: d.newId, fields: { [d.code]: target }, comment: "Restored from a backup" });
    } catch (err) {
      result.errors.push(`${d.cls} ${d.newId}: setting ${d.code}: ${(err as Error).message}`);
    }
  }
  return result;
}
