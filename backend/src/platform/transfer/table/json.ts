import type { Sheet } from "./types.js";
import { recordsGrid } from "./xml.js";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (v: Json | undefined): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** Numbers as the file writes them, so a long id or "1.10" loses nothing. */
const asWritten = (_key: string, value: unknown, context?: { source?: string }) =>
  typeof value === "number" && context?.source !== undefined ? context.source : value;

/** The lists of records in a JSON file, or in one with a record per line; undefined when it is not JSON. */
export function jsonSheets(text: string): Sheet[] | undefined {
  let root: Json;
  try {
    root = JSON.parse(text, asWritten as (key: string, value: unknown) => unknown) as Json;
  } catch {
    try {
      const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
      root = lines.map((l) => JSON.parse(l, asWritten as (key: string, value: unknown) => unknown) as Json);
    } catch {
      return undefined;
    }
  }
  const found: Sheet[] = [];
  collect(root, "", 0, found);
  if (found.length > 0) return found;
  return isObject(root) && Object.keys(root).length > 0 ? [{ grid: recordsGrid([flatten(root)]) }] : [];
}

/** Lists of objects or of rows, outermost first; a list's own inner lists stay inside its cells. */
function collect(value: Json, path: string, depth: number, out: Sheet[]): void {
  const name = path ? { name: path } : {};
  if (Array.isArray(value)) {
    const objects = value.filter(isObject);
    if (objects.length > 0) out.push({ ...name, grid: recordsGrid(objects.map(flatten)) });
    else if (value.some(Array.isArray)) out.push({ ...name, grid: value.filter(Array.isArray).map((row) => row.map(cellText)) });
    return;
  }
  if (!isObject(value) || depth > 4) return;
  for (const [key, inner] of Object.entries(value)) collect(inner, path ? `${path}.${key}` : key, depth + 1, out);
  // Records kept by id: {"P1": {…}, "P2": {…}}.
  const values = Object.values(value);
  if (out.length === 0 && values.length > 1 && values.every(isObject)) out.push({ ...name, grid: recordsGrid(values.map((v) => flatten(v as JsonObject))) });
}

function flatten(record: JsonObject): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (object: JsonObject, prefix: string, depth: number) => {
    for (const [key, value] of Object.entries(object)) {
      if (isObject(value) && depth < 4) walk(value, `${prefix}${key}.`, depth + 1);
      else out.set(prefix + key, cellText(value));
    }
  };
  walk(record, "", 0);
  return out;
}

function cellText(value: Json): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value) && value.every((v) => typeof v !== "object")) return value.map(String).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
