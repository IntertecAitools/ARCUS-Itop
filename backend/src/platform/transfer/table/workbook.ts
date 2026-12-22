import * as XLSX from "xlsx";

import { badRequest } from "../../../core/errors.js";
import { excelDate } from "./excel-date.js";
import type { Sheet } from "./types.js";

const ERRORS: Record<number, string> = {
  0x00: "#NULL!",
  0x07: "#DIV/0!",
  0x0f: "#VALUE!",
  0x17: "#REF!",
  0x1d: "#NAME?",
  0x24: "#NUM!",
  0x2a: "#N/A",
};

/**
 * Every visible sheet of a workbook, or table of a web page, through SheetJS:
 * Excel of any age, LibreOffice, Apple Numbers, dBase. Dates become
 * `YYYY-MM-DD` (and `HH:MM:SS` when they have a time), which is what iTop takes.
 */
export function workbookSheets(content: Buffer | string): Sheet[] {
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(content, {
      type: typeof content === "string" ? "string" : "buffer",
      dense: true,
      raw: true,
      cellDates: false,
      cellNF: true,
      cellText: false,
      cellHTML: false,
      cellFormula: false,
    });
  } catch (error) {
    if (/password|encrypt/i.test(String(error))) throw passwordProtected();
    throw badRequest("The spreadsheet could not be read; it may be damaged. Open it, save it again as .xlsx and upload the new copy.");
  }
  const from1904 = book.Workbook?.WBProps?.date1904 === true;
  const visible = book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
  return (visible.length > 0 ? visible : book.SheetNames).map((name) => ({ name, grid: grid(book.Sheets[name]!, from1904) }));
}

export const passwordProtected = () =>
  badRequest("The file is protected with a password. Open it, remove the password, save it and upload the new copy.");

/** What an old binary Office file holds, by its inner streams. */
export function oleKind(content: Buffer): "workbook" | "word" | "protected" | "other" {
  let names: string[];
  try {
    names = XLSX.CFB.read(content, { type: "buffer" }).FullPaths.map((p: string) => p.slice(p.lastIndexOf("/") + 1));
  } catch {
    return "other";
  }
  if (names.includes("EncryptedPackage")) return "protected";
  if (names.includes("Workbook") || names.includes("Book")) return "workbook";
  return names.includes("WordDocument") ? "word" : "other";
}

function grid(sheet: XLSX.WorkSheet, from1904: boolean): string[][] {
  const data = (sheet as { "!data"?: (XLSX.CellObject | undefined)[][] })["!data"] ?? [];
  const rows = Array.from(data, (cells) => Array.from(cells ?? [], (cell) => cellText(cell, from1904)));
  // A value merged over several rows belongs to each of them.
  for (const { s, e } of sheet["!merges"] ?? []) {
    const value = rows[s.r]?.[s.c] ?? "";
    if (value === "") continue;
    for (let r = s.r + 1; r <= Math.min(e.r, rows.length - 1); r += 1) {
      const row = rows[r]!;
      while (row.length <= s.c) row.push("");
      row[s.c] = value;
    }
  }
  return rows;
}

function cellText(cell: XLSX.CellObject | undefined, from1904: boolean): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  if (cell.t === "e") return ERRORS[Number(cell.v)] ?? "#N/A";
  if (cell.t === "b") return cell.v ? "1" : "0";
  if (typeof cell.v !== "number") return String(cell.v);
  const format = typeof cell.z === "string" ? cell.z : "";
  if (format && XLSX.SSF.is_date(format)) return excelDate(cell.v + (from1904 ? 1462 : 0));
  // Fifteen digits, as Excel keeps: 0.1+0.2 is 0.3. A code formatted 00000 keeps its zeros.
  const text = String(Number(cell.v.toPrecision(15)));
  return /^0+$/.test(format) && /^\d+$/.test(text) ? text.padStart(format.length, "0") : text;
}
