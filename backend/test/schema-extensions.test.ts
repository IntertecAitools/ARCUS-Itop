import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { CmdbSchema } from "../src/schema/load.js";

/**
 * The BFF's schema must not keep a field that one of our iTop extensions
 * deletes. iTop's running model no longer has it, and asking for it in
 * output_fields makes iTop refuse the WHOLE request ("invalid attribute
 * code"). combodo-approval-extended deletes UserRequest.approver_id, and the
 * schema of 2026-10-19 still had it: every action on a user request failed.
 */
const extensionsDir = fileURLToPath(new URL("../../itop-extensions/", import.meta.url));
const schema = CmdbSchema.fromFile(
  fileURLToPath(new URL("../../cmdb-schema/cmdb-schema.json", import.meta.url)),
);

/** [class, field, file] for every `<field ... _delta="delete"/>` in the extensions. */
function deletedFields(): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const module of readdirSync(extensionsDir, { withFileTypes: true })) {
    if (!module.isDirectory()) continue;
    const dir = join(extensionsDir, module.name);
    for (const file of readdirSync(dir).filter((f) => /^datamodel\..*\.xml$/.test(f))) {
      let current: string | undefined;
      for (const line of readFileSync(join(dir, file), "utf8").split("\n")) {
        const cls = /<class id="(\w+)"/.exec(line);
        if (cls) current = cls[1];
        const field = /<field id="(\w+)"[^>]*_delta="delete"/.exec(line);
        if (field && current) out.push([current, field[1]!, `${module.name}/${file}`]);
      }
    }
  }
  return out;
}

describe("schema and our iTop extensions", () => {
  const deleted = deletedFields();

  it("finds the deletions (the approvals extension removes the approver)", () => {
    assert.ok(
      deleted.some(([cls, field]) => cls === "UserRequest" && field === "approver_id"),
      JSON.stringify(deleted),
    );
  });

  it("has no field an extension deletes", () => {
    for (const [cls, field, file] of deleted) {
      const info = schema.get(cls);
      if (!info) continue;
      assert.equal(info.fields[field], undefined, `${cls}.${field} is deleted by ${file}`);
      assert.ok(!info.writable.includes(field), `${cls}.${field} still writable`);
      assert.ok(!info.readonlyFields.includes(field), `${cls}.${field} still read-only`);
    }
  });
});
