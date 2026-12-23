import { tmpdir } from "node:os";
import { Worker } from "node:worker_threads";

import { badRequest } from "../../../core/errors.js";
import type { UploadedTable } from "./types.js";

export { MAX_UPLOAD_BYTES } from "./types.js";
export type { TableFileKind, UploadedTable } from "./types.js";

/** Longest one file may take, and the most memory its reader may use. */
const READ_TIMEOUT_MS = 25_000;
const READ_MEMORY_MB = 384;

type Answer = { table?: UploadedTable; refused?: string; failed?: string };

// Compiled to .js; run from source (tests, `npm run dev`) through tsx.
const WORKER = new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url);

/** One file at a time: each may use READ_MEMORY_MB. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Reads an uploaded file of any common kind (parse.ts) into rows of text, in
 * a thread of its own with a time and memory limit and none of the server's
 * settings: a huge or hostile file is refused, and nobody else waits for it.
 */
export function readTable(fileName: string, content: Buffer, sheet?: string): Promise<UploadedTable> {
  const mine = queue.then(() => readInWorker(fileName, content, sheet));
  queue = mine.catch(() => undefined);
  return mine;
}

function readInWorker(fileName: string, content: Buffer, sheet?: string): Promise<UploadedTable> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, {
      workerData: { fileName, content, sheet },
      // Only where temporary files go: without it, Windows gets a folder named "undefined".
      env: { TEMP: tmpdir() },
      resourceLimits: { maxOldGenerationSizeMb: READ_MEMORY_MB },
    });
    const timer = setTimeout(() => finish({ refused: "The file takes too long to read. Split it into smaller files." }), READ_TIMEOUT_MS);
    const finish = (answer: Answer) => {
      clearTimeout(timer);
      void worker.terminate();
      if (answer.table) resolve(answer.table);
      else reject(badRequest(answer.refused ?? "The file could not be read; it may be damaged. Open it, save it again and upload the new copy."));
    };
    worker.once("message", (answer: Answer) => finish(answer));
    worker.once("error", (error: NodeJS.ErrnoException) =>
      finish(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? { refused: "The file holds too much to read at once. Split it into smaller files." } : { failed: String(error) }),
    );
    worker.once("exit", () => finish({ failed: "stopped" }));
  });
}
