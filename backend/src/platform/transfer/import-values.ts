import type { ClassInfo, Field } from "../../schema/types.js";
import { isoToItopTime } from "../../shared/itop-time.js";
import { excelDate } from "./table/excel-date.js";

/**
 * A file's values, written the way iTop takes them. People's files say
 * "25/12/2026", "1,200.50" and "Production"; iTop takes 2026-12-25, 1200.50
 * and its own code for a status. What can't be understood is left as it is,
 * so the checks that follow name the value the file has.
 */
export function convertColumns(
  info: ClassInfo,
  rows: string[][],
  columns: { index: number; code: string }[],
  timeZone: string,
): string[][] {
  const converted = columns.flatMap(({ index, code }) => {
    const field = info.fields[code];
    const convert = field && converterFor(info, field, rows.map((r) => r[index] ?? ""), timeZone);
    return convert ? [{ index, convert }] : [];
  });
  if (converted.length === 0) return rows;
  return rows.map((cells) => {
    let out = cells;
    for (const { index, convert } of converted) {
      const before = (cells[index] ?? "").trim();
      const after = before === "" ? before : convert(before);
      if (after === before) continue;
      if (out === cells) out = [...cells];
      out[index] = after;
    }
    return out;
  });
}

type Convert = (cell: string) => string;

function converterFor(info: ClassInfo, field: Field, cells: string[], timeZone: string): Convert | undefined {
  if (field.ui === "picker") return undefined;
  switch (field.widget) {
    case "date":
    case "datetime":
      return dateConverter(cells, field.widget === "date", timeZone);
    case "select":
      return field.values ? choiceConverter(field.values, info.labels?.values[field.code] ?? {}) : undefined;
    case "integer":
      return (cell) => {
        const n = plainNumber(cell);
        return /^-?\d+\.0+$/.test(n) ? n.slice(0, n.indexOf(".")) : /^-?\d+$/.test(n) ? n : cell;
      };
    case "decimal":
      return (cell) => {
        const n = plainNumber(cell);
        return Number.isFinite(Number(n)) ? n : cell;
      };
    default:
      return undefined;
  }
}

// Choices ------------------------------------------------------------------

const loose = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s_\-./]+/g, "");

const YES = ["1", "true", "yes", "y", "on", "نعم"];
const NO = ["0", "false", "no", "n", "off", "لا"];

/** A choice by its code or its label, whatever the case, spaces and dashes. */
function choiceConverter(codes: string[], labels: Record<string, string>): Convert {
  const known = new Map<string, string | null>();
  const add = (name: string, code: string) => {
    const key = loose(name);
    const before = known.get(key);
    // A name two choices share decides nothing.
    known.set(key, before !== undefined && before !== code ? null : code);
  };
  for (const code of codes) if (labels[code]) add(labels[code]!, code);
  for (const code of codes) known.set(loose(code), code);
  for (const [words, code] of [[YES, codes.find((c) => /^(yes|true)$/i.test(c))], [NO, codes.find((c) => /^(no|false)$/i.test(c))]] as const) {
    if (code !== undefined) for (const word of words) if (!known.has(word)) known.set(word, code);
  }
  return (cell) => (codes.includes(cell) ? cell : (known.get(loose(cell)) ?? cell));
}

// Numbers ------------------------------------------------------------------

/** Arabic and Persian digits as 0-9. */
const latinDigits = (text: string) =>
  text.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf)).replace(/٫/g, ".").replace(/٬/g, ",");

/** "AED 1,200.50", "1.200,50" and "1 200" as 1200.50 and 1200. */
function plainNumber(cell: string): string {
  const text = latinDigits(cell)
    .replace(/^(?:[A-Z]{3}(?=[\s\d-])|[$€£¥₹])\s*|\s*(?:(?<=[\s\d])[A-Z]{3}|[$€£¥₹])$/g, "")
    .replace(/(?<=\d)[\s\u00a0\u202f'](?=\d{3})/g, "")
    .trim();
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return text.replace(/,/g, "");
  if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(text) || /^[+-]?\d{1,3}(\.\d{3}){2,}$/.test(text)) return text.replace(/\./g, "").replace(",", ".");
  if (/^[+-]?\d+,\d+$/.test(text)) return text.replace(",", ".");
  return text;
}

// Dates --------------------------------------------------------------------

const MONTHS: Record<string, number> = {};
["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].forEach((name, i) => {
  MONTHS[name] = i + 1;
  MONTHS[name.slice(0, 3)] = i + 1;
});
MONTHS["sept"] = 9;
["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"].forEach((name, i) => (MONTHS[name] = i + 1));

const TIME = String.raw`(?:[\s,T]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(am|pm|a\.m\.|p\.m\.|ص|م)?)?`;
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${TIME}$`, "i");
const YEAR_LAST = new RegExp(String.raw`^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})${TIME}$`, "i");
const DAY_NAME = String.raw`^(?:\p{L}{3,9}\.?,?\s+)?`;
const DAY_MONTH = new RegExp(String.raw`${DAY_NAME}(\d{1,2})(?:st|nd|rd|th)?[-\s/.]+(\p{L}{3,9})\.?[-\s/.,]+(\d{4}|\d{2})${TIME}$`, "iu");
const MONTH_DAY = new RegExp(String.raw`${DAY_NAME}(\p{L}{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})${TIME}$`, "iu");

/**
 * Dates as iTop writes them. 03/04/2026 is 3 April, day first, unless the
 * column shows it is month first: a 12/25/2026 in it, and no 25/12/2026.
 */
function dateConverter(cells: string[], dateOnly: boolean, timeZone: string): Convert {
  let dayFirst = false;
  let monthFirst = false;
  for (const cell of cells) {
    const m = YEAR_LAST.exec(latinDigits(cell.trim()));
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  const american = monthFirst && !dayFirst;

  return (cell) => {
    const instant = isoToItopTime(cell, timeZone);
    const text = instant ?? latinDigits(cell);
    let year: number;
    let month: number;
    let day: number;
    let time: (string | undefined)[];
    let m: RegExpExecArray | null;
    if ((m = YEAR_FIRST.exec(text))) {
      [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
      time = m.slice(4);
    } else if ((m = YEAR_LAST.exec(text))) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      [day, month] = (american && a <= 12) || b > 12 ? [b, a] : [a, b];
      year = fullYear(m[3]!);
      time = m.slice(4);
    } else if ((m = DAY_MONTH.exec(text)) && MONTHS[m[2]!.toLowerCase()]) {
      [year, month, day] = [fullYear(m[3]!), MONTHS[m[2]!.toLowerCase()]!, Number(m[1])];
      time = m.slice(4);
    } else if ((m = MONTH_DAY.exec(text)) && MONTHS[m[1]!.toLowerCase()]) {
      [year, month, day] = [Number(m[3]), MONTHS[m[1]!.toLowerCase()]!, Number(m[2])];
      time = m.slice(4);
    } else if (/^[2-7]\d{4}(\.\d+)?$/.test(text)) {
      // Excel's own number for a day, in a cell that was not formatted as a date.
      const written = excelDate(Number(text));
      return dateOnly ? written.slice(0, 10) : written;
    } else return cell;

    const real = new Date(Date.UTC(year, month - 1, day));
    if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return cell;
    const date = `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`;
    if (dateOnly || time[0] === undefined) return date;
    let hour = Number(time[0]);
    const half = time[3]?.toLowerCase();
    if (half && /^(p|م)/.test(half) && hour < 12) hour += 12;
    if (half && /^(a|ص)/.test(half) && hour === 12) hour = 0;
    if (hour > 23 || Number(time[1]) > 59 || Number(time[2] ?? 0) > 59) return cell;
    return `${date} ${two(hour)}:${time[1]}:${time[2] ?? "00"}`;
  };
}

const two = (n: number) => String(n).padStart(2, "0");
const fullYear = (text: string) => (text.length === 4 ? Number(text) : Number(text) + (Number(text) < 70 ? 2000 : 1900));
