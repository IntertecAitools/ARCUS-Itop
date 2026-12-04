import { badRequest } from "../../core/errors.js";
import type { CmdbSchema } from "../../schema/load.js";
import type { ClassInfo, Field } from "../../schema/types.js";
import type { ImportClass, ImportKind } from "./data-import.types.js";

/**
 * Most rows one import takes. Rows are written in batches (IMPORT_BATCH) a
 * few at a time, in the background (DataImportService.start), so a file of
 * this size does not have to fit in one HTTP request. 50,000 rows of a
 * 10 MB file is also about the most the upload limit lets through.
 */
export const MAX_IMPORT_ROWS = 50_000;

/** The column of a historical ticket import that holds the previous tool's reference. */
export const LEGACY_REF = "legacy_ref";

/** What a historical ticket's columns may fill: what a closed ticket says, nothing that drives a lifecycle. */
const HISTORICAL_FIELDS = [
  "title",
  "description",
  "org_id",
  "caller_id",
  "team_id",
  "agent_id",
  "service_id",
  "servicesubcategory_id",
  "origin",
  "impact",
  "urgency",
  "request_type",
  "start_date",
  "assignment_date",
  "resolution_date",
  "close_date",
  "status",
  "resolution_code",
  "solution",
  "user_satisfaction",
  "user_comment",
];

const HISTORICAL_TEMPLATE = [
  LEGACY_REF,
  "title",
  "description",
  "org_id->name",
  "caller_id->email",
  "team_id->name",
  "agent_id->email",
  "start_date",
  "resolution_date",
  "close_date",
  "status",
  "resolution_code",
  "solution",
];

interface ImportClassSpec {
  name: string;
  kind: ImportKind;
  keys: string[];
  template: string[];
}

const ci = (name: string, keys: string[], template: string[]): ImportClassSpec => ({ name, kind: "records", keys, template });

/**
 * The classes the wizard loads, and the columns a row is matched on unless
 * the admin picks others: people by email, organisations by name, the rest
 * by name within their organisation (a software instance within the system
 * it runs on), knowledge articles by title. Historical tickets match on the
 * previous tool's reference, always. Classes missing from the schema are
 * left out.
 */
const IMPORT_CLASSES: ImportClassSpec[] = [
  ci("Person", ["email"], ["first_name", "name", "email", "org_id->name", "phone", "function"]),
  ci("Organization", ["name"], ["name", "code", "parent_id->name"]),
  ci("Team", ["name", "org_id->name"], ["name", "org_id->name", "email"]),
  ci("Location", ["name", "org_id->name"], ["name", "org_id->name", "address", "city", "country"]),
  ci("Server", ["name", "org_id->name"], ["name", "org_id->name", "status", "location_id->name"]),
  ci("PC", ["name", "org_id->name"], ["name", "org_id->name", "status", "location_id->name"]),
  ci("NetworkDevice", ["name", "org_id->name"], ["name", "org_id->name", "status", "location_id->name"]),
  ci("ApplicationSolution", ["name", "org_id->name"], ["name", "org_id->name", "status"]),
  ci("DBServer", ["name", "system_id->name"], ["name", "system_id->name", "org_id->name"]),
  ci("Middleware", ["name", "system_id->name"], ["name", "system_id->name", "org_id->name"]),
  ci("WebServer", ["name", "system_id->name"], ["name", "system_id->name", "org_id->name"]),
  ci("PCSoftware", ["name", "system_id->name"], ["name", "system_id->name", "org_id->name"]),
  ci("OtherSoftware", ["name", "system_id->name"], ["name", "system_id->name", "org_id->name"]),
  ci("Software", ["name", "version"], ["name", "vendor", "version", "type"]),
  // Knowledge articles: the same records the knowledge module reads (FAQ,
  // KnownError). iTop keeps no language on them, so a file has none.
  { name: "FAQ", kind: "knowledge", keys: ["title"], template: ["title", "summary", "description", "category_id->name", "key_words", "error_code"] },
  { name: "KnownError", kind: "knowledge", keys: ["name"], template: ["name", "org_id->name", "symptom", "domain", "error_code", "root_cause", "workaround", "solution"] },
  { name: "UserRequest", kind: "historical_tickets", keys: [], template: HISTORICAL_TEMPLATE },
  { name: "Incident", kind: "historical_tickets", keys: [], template: HISTORICAL_TEMPLATE },
];

export function importClasses(schema: CmdbSchema): ImportClass[] {
  return IMPORT_CLASSES.filter((c) => schema.has(c.name)).map((c) => {
    const info = schema.require(c.name);
    const historical = c.kind === "historical_tickets";
    return {
      name: info.name,
      label: info.labels?.class ?? info.name,
      kind: c.kind,
      defaultKeys: historical ? [LEGACY_REF] : c.keys,
      // Only the template columns the class has (a datamodel may lack some).
      template: c.template.filter((t) => t === LEGACY_REF || info.fields[t.split("->")[0]!] !== undefined),
      ...(historical
        ? {
            extraFields: [{ code: LEGACY_REF, label: "Reference in the previous tool", required: true }],
            allowedFields: HISTORICAL_FIELDS.filter((f) => info.writable.includes(f)),
          }
        : {}),
    };
  });
}

export function importKind(className: string): ImportKind {
  return IMPORT_CLASSES.find((c) => c.name === className)?.kind ?? "records";
}

/** The fields a historical ticket's column may fill. */
export function isHistoricalField(code: string): boolean {
  return HISTORICAL_FIELDS.includes(code);
}

export function assertImportClass(schema: CmdbSchema, className: string): ClassInfo {
  const known = IMPORT_CLASSES.find((c) => c.name === className);
  if (!known || !schema.has(className)) {
    throw badRequest(`${className} is not a class the import loads. Use one of: ${IMPORT_CLASSES.map((c) => c.name).join(", ")}.`);
  }
  return schema.require(className);
}

/** A mapped column: the attribute it fills, and for a reference the field it is matched on. */
export interface ColumnTarget {
  /** The target as given: `name`, `org_id`, `org_id->name`, `id`. */
  target: string;
  code: string;
  field?: Field;
  /** For `org_id->name`: "name". */
  lookup?: string;
}

/**
 * Checks a column target against the schema: `id`, a writable attribute
 * (scalar, or a reference given by id), or a reference matched on a field of
 * the class it points at.
 */
export function parseTarget(schema: CmdbSchema, info: ClassInfo, target: string): ColumnTarget {
  if (target === "id") return { target, code: "id" };
  const [code = "", lookup, ...rest] = target.split("->");
  const field = info.fields[code];
  if (!field || !info.writable.includes(code) || (field.ui !== "scalar" && field.ui !== "picker") || field.type === "CaseLog") {
    throw badRequest(`"${code}" is not a field of ${info.name} that can be imported.`);
  }
  if (lookup === undefined) return { target, code, field };
  if (rest.length > 0 || field.ui !== "picker" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(lookup)) {
    throw badRequest(`"${target}" is not a column the import can match.`);
  }
  const targetInfo = field.target ? schema.get(field.target) : undefined;
  if (targetInfo && lookup !== "friendlyname" && lookup !== "id" && !targetInfo.fields[lookup]) {
    throw badRequest(`${targetInfo.name} has no field "${lookup}" to match "${code}" on.`);
  }
  return { target, code, field, lookup };
}

/**
 * The value iTop keeps, as text, for comparing a file's value with a
 * record's: references by id, numbers without trailing zeros, HTML without
 * its tags, text trimmed.
 */
export function comparable(field: Field | undefined, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (field?.ui === "picker") return String(value) === "0" ? "" : String(value);
  const text = String(value);
  if (field?.widget === "integer" || field?.widget === "decimal") {
    const n = Number(text);
    return text.trim() !== "" && Number.isFinite(n) ? String(n) : text.trim();
  }
  if (field && /HTML/i.test(field.type)) return htmlToText(text);
  return text.replace(/\r\n/g, "\n").trim();
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** How a key value is compared: iTop's database matches text without regard to case. */
export function keyPart(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

/** Splits a list into runs of at most `size`. */
export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs `work` over `items`, at most `limit` at once, keeping the order of results. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
