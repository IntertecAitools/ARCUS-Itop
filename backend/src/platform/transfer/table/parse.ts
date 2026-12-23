import { badRequest } from "../../../core/errors.js";
import { jsonSheets } from "./json.js";
import { pdfSheets } from "./pdf.js";
import { decodeText, readSeparated } from "./text.js";
import { MAX_UPLOAD_BYTES, type Sheet, type TableFileKind, type UploadedTable } from "./types.js";
import { unzip } from "./unzip.js";
import { wordSheets } from "./word.js";
import { oleKind, passwordProtected, workbookSheets } from "./workbook.js";
import { xmlSheets } from "./xml.js";

/** What people have, when what they sent has no rows in it to read. */
const USE_INSTEAD = "Use Excel, CSV, LibreOffice, JSON, XML, or a table in a Word or PDF document.";

/**
 * Reads an uploaded file into headings and rows of text. The file is known by
 * its content, not its name: systems export web pages called .xls, and Excel
 * saves text in several encodings.
 *
 * Runs in a worker (index.ts): a parser given a hostile file can at worst
 * stop its own thread.
 */
export async function parseTable(fileName: string, content: Buffer, wanted?: string): Promise<UploadedTable> {
  if (content.length === 0) throw badRequest("The file is empty.");
  if (content.length > MAX_UPLOAD_BYTES) throw badRequest(`The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);

  const { kind, sheets } = await sheetsOf(content);
  const tables = sheets.map((sheet) => ({ name: sheet.name, table: findTable(sheet.grid) }));
  const filled = tables.filter((t) => t.table !== undefined);
  if (filled.length === 0) throw badRequest("The file has no rows.");
  if (wanted !== undefined && !filled.some((t) => t.name === wanted)) throw badRequest(`The file has no sheet "${wanted}" with rows in it.`);
  // The first sheet that looks like a list: a cover or "Read me" sheet has no columns.
  const chosen =
    filled.find((t) => t.name === wanted && wanted !== undefined) ??
    filled.find((t) => t.table!.rows.length > 0 && t.table!.headings.length > 1) ??
    filled.find((t) => t.table!.rows.length > 0) ??
    filled[0]!;
  const names = filled.flatMap((t) => (t.name ? [t.name] : []));
  return {
    fileName,
    kind,
    ...(chosen.name ? { sheet: chosen.name } : {}),
    ...(names.length > 1 ? { sheets: names } : {}),
    ...chosen.table!,
  };
}

async function sheetsOf(content: Buffer): Promise<{ kind: TableFileKind; sheets: Sheet[] }> {
  const starts = (...bytes: number[]) => bytes.every((b, i) => content[i] === b);
  if (starts(0x50, 0x4b)) {
    const entries = unzip(content);
    const word = entries.get("word/document.xml");
    if (word) {
      const sheets = wordSheets(word.toString("utf8"));
      if (sheets.length === 0) throw badRequest("The Word document has no table in it. Put the list in a table, or use Excel or CSV.");
      return { kind: "word", sheets };
    }
    if (entries.has("ppt/presentation.xml")) throw badRequest(`Presentations are not read. ${USE_INSTEAD}`);
    if (entries.has("xl/workbook.xml") || entries.has("xl/workbook.bin") || entries.has("content.xml") || [...entries.keys()].some((n) => /\.iwa$|^Index\.zip$/.test(n))) {
      return { kind: "spreadsheet", sheets: workbookSheets(content) };
    }
    throw badRequest(`This is a zip file with no spreadsheet in it. Unpack it and upload the file inside. ${USE_INSTEAD}`);
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    const kind = oleKind(content);
    if (kind === "protected") throw passwordProtected();
    if (kind === "word") throw badRequest("Old .doc documents are not read. Save it in Word as .docx and upload that.");
    if (kind === "other") throw badRequest(`This file could not be read. ${USE_INSTEAD}`);
    return { kind: "spreadsheet", sheets: workbookSheets(content) };
  }
  if (content.subarray(0, 1024).includes("%PDF-")) return { kind: "pdf", sheets: await pdfSheets(content) };
  if (isPicture(content)) throw badRequest(`This is a picture, and the import can't read text in pictures. ${USE_INSTEAD}`);
  // Excel 5 and older without a container, and dBase.
  if (starts(0x09, 0x08) || starts(0x09, 0x04) || starts(0x09, 0x02) || isDbase(content)) {
    return { kind: "spreadsheet", sheets: workbookSheets(content) };
  }

  const text = decodeText(content).replace(/^\uFEFF/, "");
  if (/[\x00-\x08\x0e-\x1a]/.test(text.slice(0, 10_000))) throw badRequest(`This file could not be read. ${USE_INSTEAD}`);
  const head = text.slice(0, 5_000).trimStart();
  if (head.startsWith("{\\rtf")) throw badRequest("Rich text (.rtf) is not read. Save it in Word as .docx and upload that.");
  if (/^[[{]/.test(head)) {
    const sheets = jsonSheets(text);
    if (sheets) return { kind: "json", sheets };
  }
  if (head.startsWith("ID;P")) return { kind: "spreadsheet", sheets: workbookSheets(text) };
  if (head.startsWith("<")) {
    if (/urn:schemas-microsoft-com:office:spreadsheet|<office:document\b/.test(head)) return { kind: "spreadsheet", sheets: workbookSheets(text) };
    if (/<table[\s>]/i.test(text) && !head.startsWith("<?xml version")) return { kind: "web", sheets: workbookSheets(text) };
    if (/^<!doctype html|^<html/i.test(head)) throw badRequest("The web page has no table in it.");
    return { kind: "xml", sheets: xmlSheets(text) };
  }
  return { kind: "text", sheets: [{ grid: readSeparated(text) }] };
}

/** dBase and FoxPro: a version, the day it was saved (year, month, day), and two reserved zero bytes. */
function isDbase(content: Buffer): boolean {
  const [version = 0, , month = 0, day = 0] = content;
  return (
    [0x02, 0x03, 0x30, 0x31, 0x32, 0x83, 0x8b, 0x8c, 0xf5].includes(version) &&
    month >= 1 && month <= 12 && day >= 1 && day <= 31 &&
    content[12] === 0 && content[13] === 0
  );
}

function isPicture(content: Buffer): boolean {
  const hex = content.subarray(0, 12).toString("hex");
  return (
    hex.startsWith("89504e47") || // PNG
    hex.startsWith("ffd8ff") || // JPEG
    hex.startsWith("47494638") || // GIF
    hex.startsWith("49492a00") || // TIFF
    hex.startsWith("4d4d002a") ||
    /^52494646.{8}57454250/.test(hex) || // WebP
    /^.{8}66747970(68656963|68656978|6d696631|61766966)/.test(hex) // HEIC, AVIF
  );
}

const filledCells = (row: string[]) => row.reduce((n, cell) => (cell.trim() === "" ? n : n + 1), 0);

/**
 * The headings and the rows under them. Files often open with a title or the
 * date they were printed: lines much narrower than the table are skipped
 * until one that is as wide as a heading row must be.
 */
export function findTable(grid: string[][]): Pick<UploadedTable, "headingLine" | "headings" | "rows"> | undefined {
  const first = grid.findIndex((r) => filledCells(r) > 0);
  if (first < 0) return undefined;
  const width = usualWidth(grid.slice(first, first + 500));
  const wide = grid.slice(first, first + 50).findIndex((r) => filledCells(r) >= Math.max(1, width * 0.6));
  const at = first + Math.max(0, wide);
  const body = grid.slice(at + 1).filter((r) => filledCells(r) > 0);
  const columns = body.reduce((n, r) => Math.max(n, r.length), grid[at]!.length);
  // A column with no heading and nothing in it is only spacing.
  const keep: number[] = [];
  for (let c = 0; c < columns; c += 1) {
    if ((grid[at]![c] ?? "").trim() !== "" || body.some((r) => (r[c] ?? "").trim() !== "")) keep.push(c);
  }
  return {
    headingLine: at + 1,
    headings: keep.map((c) => (grid[at]![c] ?? "").trim()),
    rows: body.map((r) => keep.map((c) => r[c] ?? "")),
  };
}

/** How many cells a row of the table fills: the middle of the rows with more than one, else one. */
function usualWidth(rows: string[][]): number {
  const widths = rows.map(filledCells).filter((n) => n > 1).sort((a, b) => a - b);
  return widths[Math.floor(widths.length / 2)] ?? 1;
}
