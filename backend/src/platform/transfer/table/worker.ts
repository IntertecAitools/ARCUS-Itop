import { parentPort, workerData } from "node:worker_threads";

import { AppError } from "../../../core/errors.js";
import { parseTable } from "./parse.js";

/** Reads one file and answers with its table, or with why it can't be read. */
const { fileName, content, sheet } = workerData as { fileName: string; content: Uint8Array; sheet?: string };

try {
  parentPort!.postMessage({ table: await parseTable(fileName, Buffer.from(content), sheet) });
} catch (error) {
  parentPort!.postMessage(error instanceof AppError ? { refused: error.message } : { failed: String(error) });
}
