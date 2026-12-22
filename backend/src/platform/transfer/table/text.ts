import { parseCsv } from "../csv.js";

/**
 * The text of a file in whatever encoding it was saved: UTF-8, UTF-16 (Excel's
 * "Unicode text"), or a Windows code page (Excel's plain "CSV"): Arabic when
 * the bytes look like Arabic words, else Western European.
 */
export function decodeText(content: Buffer): string {
  const [a, b, c] = content;
  if (a === 0xef && b === 0xbb && c === 0xbf) return new TextDecoder("utf-8").decode(content);
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(content);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(content);

  // UTF-16 without its mark: Latin text has a zero in every other byte.
  const sample = content.subarray(0, 4096);
  const zeros = [0, 0];
  sample.forEach((byte, i) => byte === 0 && (zeros[i % 2]! += 1));
  if (zeros[1]! > sample.length / 5 && zeros[0]! < sample.length / 50) return new TextDecoder("utf-16le").decode(content);
  if (zeros[0]! > sample.length / 5 && zeros[1]! < sample.length / 50) return new TextDecoder("utf-16be").decode(content);

  const utf8 = new TextDecoder("utf-8").decode(content);
  const broken = utf8.split("�").length - 1;
  if (broken === 0) return utf8;
  // A damaged character or two in a file that is otherwise UTF-8.
  const nonAscii = utf8.match(/[^\x00-\x7f�]/g)?.length ?? 0;
  if (broken * 10 < nonAscii) return utf8;

  const declared = /(?:encoding|charset)=["']?([\w-]+)/i.exec(sample.toString("latin1"))?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    try {
      return new TextDecoder(declared).decode(content);
    } catch {
      // Not an encoding we know: go by the bytes.
    }
  }
  return new TextDecoder(looksArabic(content) ? "windows-1256" : "windows-1252").decode(content);
}

/** Arabic words are runs of high bytes; accents in Western text stand alone. */
function looksArabic(content: Buffer): boolean {
  let high = 0;
  let inRuns = 0;
  let run = 0;
  for (let i = 0; i <= content.length; i += 1) {
    if (i < content.length && content[i]! >= 0x80) {
      run += 1;
      continue;
    }
    high += run;
    if (run >= 3) inRuns += run;
    run = 0;
  }
  return inRuns > high / 2;
}

const SEPARATORS = [",", ";", "\t", "|"];

/**
 * The separator most lines agree on: how many times each splits a line, over
 * the first lines and outside quotes. A title line, or decimal commas in a
 * semicolon file, are then outvoted.
 */
export function guessSeparator(text: string): string {
  const lines = text
    .slice(0, 100_000)
    .replace(/"(?:[^"]|"")*"/g, "")
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim() !== "")
    .slice(0, 50);
  let best = { separator: ",", share: 0, count: 0 };
  for (const separator of SEPARATORS) {
    const tally = new Map<number, number>();
    for (const line of lines) {
      const n = line.split(separator).length - 1;
      if (n > 0) tally.set(n, (tally.get(n) ?? 0) + 1);
    }
    for (const [count, times] of tally) {
      const share = times / lines.length;
      if (share > best.share || (share === best.share && count > best.count)) best = { separator, share, count };
    }
  }
  return best.separator;
}

/** CSV or other separated text; Excel's own `sep=;` first line is obeyed. */
export function readSeparated(text: string): string[][] {
  const told = /^\s*"?sep=(.)"?\r?\n/i.exec(text);
  // Kept as a blank line, like the file's own, so line numbers stay the file's.
  if (told) return [[], ...parseCsv(text.slice(told[0].length), told[1]!, '"', true)];
  return parseCsv(text, guessSeparator(text), '"', true);
}
