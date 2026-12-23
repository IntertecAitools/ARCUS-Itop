import { getDocumentProxy } from "unpdf";

import { badRequest } from "../../../core/errors.js";
import type { Sheet } from "./types.js";
import { passwordProtected } from "./workbook.js";

const MAX_PAGES = 300;

/** A run of text on a page, with its place. */
export interface Piece {
  text: string;
  left: number;
  right: number;
  /** From the bottom of the page. */
  y: number;
  height: number;
}

/**
 * The table in a PDF. A PDF keeps no cells, only text at places on a page, so
 * rows are the lines of text and columns the gaps that run down the page.
 */
export async function pdfSheets(content: Buffer): Promise<Sheet[]> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(content), { verbosity: 0 });
  } catch (error) {
    if ((error as Error).name === "PasswordException") throw passwordProtected();
    throw badRequest("The PDF could not be read; it may be damaged.");
  }
  if (pdf.numPages > MAX_PAGES) throw badRequest(`The PDF has ${pdf.numPages} pages; the import reads at most ${MAX_PAGES}.`);
  const pages: Piece[][] = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    pages.push(
      items.flatMap((item) => {
        if (!("str" in item) || item.str.trim() === "") return [];
        const [, , , , x, y] = item.transform as number[];
        return [{ text: item.str, left: x!, right: x! + item.width, y: y!, height: item.height || 10 }];
      }),
    );
    page.cleanup();
  }
  if (pages.every((p) => p.length === 0)) {
    throw badRequest("The PDF has no text in it, only pictures (a scan?). Import the list it was made from, as Excel or CSV.");
  }
  return [{ grid: pagesGrid(pages) }];
}

/** Lines of text, each split where the gap is wider than a space. */
function linesOf(pieces: Piece[]): Piece[][] {
  const lines: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.left - b.left)) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0]!.y - piece.y) < Math.max(2, piece.height * 0.4)) line.push(piece);
    else lines.push([piece]);
  }
  return lines.map((line) => {
    const cells: Piece[] = [];
    for (const piece of line.sort((a, b) => a.left - b.left)) {
      const before = cells.at(-1);
      const gap = before ? piece.left - before.right : Infinity;
      if (before && gap < piece.height * 0.6) {
        before.text += (gap > piece.height * 0.12 && !/\s$/.test(before.text) ? " " : "") + piece.text;
        before.right = Math.max(before.right, piece.right);
      } else cells.push({ ...piece });
    }
    return cells;
  });
}

interface Column {
  left: number;
  right: number;
}

const over = (cell: Piece, column: Column) => cell.left < column.right && cell.right > column.left;

/**
 * Where the columns are. The fullest lines say so first: a heading or a row
 * with every cell filled. Then the others widen them, except lines that run
 * across two columns, which are titles and the like.
 */
function columnsOf(pages: Piece[][][]): Column[] {
  // The first and last line of a page are often its running head and foot.
  const inner = pages.flatMap((lines) => (lines.length > 6 ? lines.slice(1, -1) : lines)).filter((l) => l.length > 1);
  if (inner.length === 0) return [];
  const counts = inner.map((l) => l.length).sort((a, b) => b - a);
  const full = counts[Math.min(counts.length - 1, Math.max(1, Math.floor(counts.length / 10)))]!;

  const columns: Column[] = [];
  for (const cell of inner.filter((l) => l.length >= full).flat().sort((a, b) => a.left - b.left)) {
    const last = columns.at(-1);
    if (last && cell.left < last.right) last.right = Math.max(last.right, cell.right);
    else columns.push({ left: cell.left, right: cell.right });
  }
  const rows = inner.filter((line) => line.every((cell) => columns.filter((c) => over(cell, c)).length < 2));
  for (const cell of rows.flat()) {
    const mine = columns.filter((c) => over(cell, c));
    if (mine.length === 0) columns.push({ left: cell.left, right: cell.right });
    else if (mine.length === 1) {
      mine[0]!.left = Math.min(mine[0]!.left, cell.left);
      mine[0]!.right = Math.max(mine[0]!.right, cell.right);
    }
  }
  columns.sort((a, b) => a.left - b.left);
  // A heading on the left of its column and numbers on the right of it do not
  // overlap: two neighbours no line ever fills together are one column.
  for (let i = columns.length - 2; i >= 0; i -= 1) {
    const [a, b] = [columns[i]!, columns[i + 1]!];
    if (rows.some((line) => line.some((c) => over(c, a)) && line.some((c) => over(c, b)))) continue;
    columns.splice(i, 2, { left: a.left, right: Math.max(a.right, b.right) });
  }
  return columns;
}

const PAGE_NUMBER = /^(page|صفحة)?\s*\d+\s*((\/|of|من)\s*\d+)?$/i;
const withoutDigits = (line: Piece[]) => line.map((c) => c.text.replace(/\d+/g, "#").trim()).join("|");

/** Exported for tests: the rows of the table laid out on these pages. */
export function pagesGrid(pages: Piece[][]): string[][] {
  const laidOut = pages.map(linesOf);
  const columns = columnsOf(laidOut);
  if (columns.length < 2) return laidOut.flat().map((line) => [line.map((c) => c.text.trim()).join(" ")]);

  const isRow = (line: Piece[]) => line.length >= Math.max(2, columns.length * 0.6) && line.every((cell) => columns.filter((c) => over(cell, c)).length < 2);
  /** A page's running head or foot: not a row, and a page number, or the same on another page. */
  const isFurniture = (line: Piece[], page: number, end: 0 | -1) =>
    !isRow(line) &&
    (line.some((c) => PAGE_NUMBER.test(c.text.trim())) ||
      laidOut.some((other, n) => {
        const same = n !== page ? other.at(end) : undefined;
        return same !== undefined && Math.abs(same[0]!.y - line[0]!.y) < 3 && withoutDigits(same) === withoutDigits(line);
      }));
  const body = laidOut.map((lines, page) => {
    const from = lines.length > 1 && isFurniture(lines[0]!, page, 0) ? 1 : 0;
    const to = lines.length > 1 && isFurniture(lines.at(-1)!, page, -1) ? -1 : undefined;
    return lines.slice(from, to);
  });

  // How far apart rows are: the smallest usual step between two full lines.
  // Lines closer than that are one row, whose cells wrap.
  const steps = body
    .flatMap((lines) => lines.slice(1).flatMap((line, i) => (isRow(line) && isRow(lines[i]!) ? [lines[i]![0]!.y - line[0]!.y] : [])))
    .sort((a, b) => a - b);
  const step = steps.length > 1 ? steps[Math.floor(steps.length / 10)]! : undefined;

  const rows: string[][] = [];
  let heading: string | undefined;
  for (const lines of body) {
    const height = lines[0]?.[0]?.height ?? 10;
    const near = step === undefined ? height * 1.35 : step * 0.9;
    // No space between rows beyond that between lines: only an empty first column tells a wrapped line.
    const tight = step !== undefined && step <= height * 1.35;
    const groups: { lines: Piece[][]; y: number; gap: number }[] = [];
    for (const line of lines) {
      const y = line[0]!.y;
      const last = groups.at(-1);
      const gap = last ? last.y - y : Infinity;
      if (last && (gap < near || (tight && gap < step * 1.3 && !line.some((c) => over(c, columns[0]!)) && !isRow(line)))) {
        last.lines.push(line);
        last.y = y;
      } else groups.push({ lines: [line], y, gap });
    }
    const lastRow = groups.findLastIndex((g) => g.lines.some(isRow));
    for (const [i, group] of groups.entries()) {
      // Below the table, and well clear of it: a note or a total of the page.
      if (lastRow >= 0 && i > lastRow && group.gap > (step ?? height * 1.35) * 1.8) break;
      const row = columns.map(() => "");
      for (const cell of group.lines.flat()) {
        const at = Math.max(0, columns.findIndex((c) => over(cell, c)));
        const text = cell.text.trim();
        // "SRV-" and "024" were one word before the line broke.
        row[at] = row[at] ? `${row[at]}${row[at]!.endsWith("-") ? "" : " "}${text}` : text;
      }
      const signature = row.join("\u0001");
      if (signature === heading) continue;
      if (heading === undefined && group.lines.some(isRow)) heading = signature;
      rows.push(row);
    }
  }
  return rows;
}
