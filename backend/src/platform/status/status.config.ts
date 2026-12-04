import { resolve } from "node:path";

/**
 * Where the status page's file is: STATUS_FILE, relative paths against the
 * package root; status/status.json there when unset. A missing file is not an
 * error: the page then says everything is working.
 */
export function statusFile(raw: string, packageRoot: string): string {
  return resolve(packageRoot, raw || "status/status.json");
}
