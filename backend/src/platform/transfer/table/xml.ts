import { badRequest } from "../../../core/errors.js";
import type { Sheet } from "./types.js";

export interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  /** The text directly inside, in order. */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function xmlText(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? "";
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/[^>]*>|<([^\s/>]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;

/**
 * XML into a tree. Only what files need: no DTD, so no entities of the file's
 * own (nothing outside the file is ever fetched). `w:tbl` keeps its prefix.
 */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { name: "", attributes: {}, children: [], text: "" };
  const open = [root];
  for (const m of text.matchAll(TOKEN)) {
    const top = open[open.length - 1]!;
    if (m[4] !== undefined) top.text += xmlText(m[4]);
    else if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      const raw = m[3] ?? "";
      const node: XmlNode = { name: m[2], attributes: {}, children: [], text: "" };
      for (const a of raw.matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attributes[a[1]!] = xmlText(a[2] ?? a[3] ?? "");
      top.children.push(node);
      if (!raw.trimEnd().endsWith("/")) open.push(node);
      if (open.length > 200) throw badRequest("The XML file is nested too deeply to be a list of records.");
    } else if (m[0].startsWith("</")) {
      const name = m[0].slice(2, -1).trim();
      const at = open.map((n) => n.name).lastIndexOf(name);
      if (at > 0) open.length = at;
    }
  }
  return root;
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);
const structured = (node: XmlNode) => node.children.length > 0 || Object.keys(node.attributes).some((a) => !a.startsWith("xmlns"));

/**
 * The records of an XML file: the outermost element that repeats and has
 * fields of its own. Attributes and child elements are the columns; deeper
 * ones are named `address.city`.
 */
export function xmlSheets(text: string): Sheet[] {
  let level = parseXml(text).children;
  let single: XmlNode | undefined;
  for (let depth = 0; depth < 8 && level.length > 0; depth += 1) {
    const sheets: Sheet[] = [];
    for (const parent of level) {
      const groups = new Map<string, XmlNode[]>();
      for (const child of parent.children) {
        if (!structured(child)) continue;
        const group = groups.get(child.name);
        if (group) group.push(child);
        else groups.set(child.name, [child]);
      }
      for (const [name, nodes] of groups) if (nodes.length > 1) sheets.push({ name: local(name), grid: recordsGrid(nodes.map(xmlRecord)) });
    }
    if (sheets.length > 0) return sheets;
    // A file with one record has nothing that repeats: its innermost structured element.
    single = level.find((n) => n.children.length > 0 && n.children.every((c) => !structured(c))) ?? single;
    level = level.flatMap((n) => n.children);
  }
  return single ? [{ name: local(single.name), grid: recordsGrid([xmlRecord(single)]) }] : [];
}

function xmlRecord(node: XmlNode): Map<string, string> {
  const out = new Map<string, string>();
  const put = (key: string, value: string) => {
    const text = value.trim();
    const before = out.get(key);
    out.set(key, before && text ? `${before}, ${text}` : before || text);
  };
  const walk = (n: XmlNode, prefix: string) => {
    for (const [name, value] of Object.entries(n.attributes)) if (!name.startsWith("xmlns")) put(prefix + local(name), value);
    for (const child of n.children) {
      const key = prefix + local(child.name);
      if (child.children.length === 0) put(key, child.text);
      if (structured(child)) walk(child, `${key}.`);
    }
  };
  walk(node, "");
  return out;
}

/** Records with named values as rows: every name met is a column, in the order met. */
export function recordsGrid(records: Map<string, string>[]): string[][] {
  const columns = new Map<string, number>();
  for (const record of records) for (const key of record.keys()) if (!columns.has(key)) columns.set(key, columns.size);
  return [
    [...columns.keys()],
    ...records.map((record) => {
      const row = Array.from({ length: columns.size }, () => "");
      for (const [key, value] of record) row[columns.get(key)!] = value;
      return row;
    }),
  ];
}
