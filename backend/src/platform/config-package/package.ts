import { createHash } from "node:crypto";

/**
 * A configuration package (BKP-15, FUN-19): a tenant's configuration --
 * workflows, request forms, service levels, the service catalogue, roles --
 * as one JSON file, to keep as a backup or to promote from a sandbox to
 * production. Never tickets, people or other records: those are data, and
 * leave through the customer export (BKP-13).
 *
 * Instance ids never travel: a package names what it refers to (a team, a
 * service, an organisation) by name, and the import finds the same name on
 * the other side.
 */
export const PACKAGE_FORMAT = "arcus-config-package";
export const PACKAGE_VERSION = 1;

export interface PackageItem {
  /** Stable within its section: "rules", "service:Email", "sla:Gold". */
  key: string;
  body: unknown;
}

export interface ConfigPackage {
  format: typeof PACKAGE_FORMAT;
  version: number;
  exportedAt: string;
  exportedBy: string;
  /** Where it came from: the tenant id ("" without tenancy) and a label. */
  source: { tenant: string; label: string };
  sections: Record<string, PackageItem[]>;
  /** sha256 of the sections, canonical JSON: a damaged or edited file is noticed. */
  digest: string;
}

/** JSON with object keys sorted, so equal content gives equal text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function digestOf(sections: Record<string, PackageItem[]>): string {
  return sha256(canonical(sections));
}

export type ChangeKind = "add" | "change" | "same" | "keep";

export interface ItemDiff {
  key: string;
  /**
   * add: new here; change: differs (fields lists what); same: identical;
   * keep: here but not in the package -- an import never deletes, it stays.
   */
  kind: ChangeKind;
  fields?: string[];
}

export interface SectionDiff {
  section: string;
  label: string;
  items: ItemDiff[];
  counts: Record<ChangeKind, number>;
  /** Why some or all of the section will not be applied (e.g. a name not found). */
  warnings: string[];
}

/** The paths at which two JSON values differ ("rules[2].teamName"), at most `limit`. */
export function changedPaths(a: unknown, b: unknown, path = "", out: string[] = [], limit = 20): string[] {
  if (out.length >= limit) return out;
  if (canonical(a) === canonical(b)) return out;
  const isObj = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n && out.length < limit; i++) changedPaths(a[i], b[i], `${path}[${i}]`, out, limit);
    return out;
  }
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const k of [...keys].sort()) {
      if (out.length >= limit) break;
      changedPaths((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k, out, limit);
    }
    return out;
  }
  out.push(path || "(value)");
  return out;
}

export function diffSection(section: string, label: string, incoming: PackageItem[], current: PackageItem[]): SectionDiff {
  const here = new Map(current.map((i) => [i.key, i.body]));
  const items: ItemDiff[] = [];
  const seen = new Set<string>();
  for (const item of incoming) {
    seen.add(item.key);
    if (!here.has(item.key)) items.push({ key: item.key, kind: "add" });
    else {
      const fields = changedPaths(here.get(item.key), item.body);
      items.push(fields.length ? { key: item.key, kind: "change", fields } : { key: item.key, kind: "same" });
    }
  }
  for (const item of current) if (!seen.has(item.key)) items.push({ key: item.key, kind: "keep" });
  const counts: Record<ChangeKind, number> = { add: 0, change: 0, same: 0, keep: 0 };
  for (const i of items) counts[i.kind]++;
  return { section, label, items, counts, warnings: [] };
}

/** Checks a file is a package this version reads, and that it was not altered. */
export function validatePackage(raw: unknown): ConfigPackage {
  if (!raw || typeof raw !== "object") throw new Error("This is not a configuration package.");
  const p = raw as Partial<ConfigPackage>;
  if (p.format !== PACKAGE_FORMAT) throw new Error("This is not a configuration package.");
  if (typeof p.version !== "number" || p.version > PACKAGE_VERSION) {
    throw new Error(`This package is version ${String(p.version)}; this server reads up to version ${PACKAGE_VERSION}. Upgrade first.`);
  }
  if (!p.sections || typeof p.sections !== "object") throw new Error("The package has no sections.");
  for (const [id, items] of Object.entries(p.sections)) {
    if (!Array.isArray(items) || items.some((i) => !i || typeof i.key !== "string")) {
      throw new Error(`Section ${id} is damaged.`);
    }
  }
  if (p.digest !== digestOf(p.sections)) throw new Error("The package's checksum does not match: it was damaged or edited.");
  return p as ConfigPackage;
}
