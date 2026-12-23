import { inflateRawSync } from "node:zlib";

import { badRequest } from "../../../core/errors.js";

/** Most a zipped file (.xlsx, .ods, .docx) may unpack to. */
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;

/**
 * Unpacks a zip archive, bounded: what is really unpacked is counted, not
 * what the archive claims, so a "zip bomb" is refused before a parser sees it.
 */
export function unzip(buf: Buffer): Map<string, Buffer> {
  // End of central directory: the last "PK\x05\x06" (a comment may follow it).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw badRequest("The file is damaged. Open it, save it again and upload the new copy.");
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const entries = new Map<string, Buffer>();
  let left = MAX_UNPACKED_BYTES;
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    at += 46 + nameLen + extraLen + commentLen;
    if (local + 30 > buf.length) throw badRequest("The file is damaged. Open it, save it again and upload the new copy.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    let unpacked: Buffer;
    if (method === 0) unpacked = data;
    else if (method === 8) {
      try {
        unpacked = inflateRawSync(data, { maxOutputLength: Math.max(1, left) });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw tooMuch();
        throw badRequest("The file is damaged. Open it, save it again and upload the new copy.");
      }
    } else throw badRequest("The file is packed in a way the import does not read. Save it again as .xlsx or CSV.");
    left -= unpacked.length;
    if (left < 0) throw tooMuch();
    entries.set(name, unpacked);
  }
  return entries;
}

const tooMuch = () => badRequest("The file unpacks to too much data. Split it into smaller files.");
