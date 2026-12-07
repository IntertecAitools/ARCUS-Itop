/**
 * SESSION_SECRET rotation check (SEC-08), run by ops/rotation/rotate-local.sh
 * with backend's tsx. Uses the BFF's own sealer (read only, nothing changed):
 * proves what a rotation does, so the schedule in
 * docs/operations/secret-rotation.md states the impact correctly.
 *
 *   backend/node_modules/.bin/tsx ops/rotation/session-secret-check.ts
 */
import { randomBytes } from "node:crypto";

import { Sealer } from "../../backend/src/platform/auth/seal.js";

const oldSecret = randomBytes(48).toString("base64");
const newSecret = randomBytes(48).toString("base64");
let failed = 0;
const check = (name: string, ok: boolean): void => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failed += 1;
};

for (const purpose of ["session", "mfa", "mail-outbox"]) {
  const before = new Sealer(oldSecret, purpose);
  const after = new Sealer(newSecret, purpose);
  const sealed = before.seal("value sealed before the rotation", "binding:1");
  check(`${purpose}: opens under the old secret`, before.open(sealed, "binding:1") === "value sealed before the rotation");
  check(`${purpose}: does NOT open under the new secret (re-created after rotation)`, after.open(sealed, "binding:1") === undefined);
  const fresh = after.seal("value sealed after the rotation", "binding:1");
  check(`${purpose}: new values open under the new secret`, after.open(fresh, "binding:1") === "value sealed after the rotation");
}
process.exit(failed === 0 ? 0 : 1);
