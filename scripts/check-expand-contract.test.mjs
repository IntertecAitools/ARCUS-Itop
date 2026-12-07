import assert from "node:assert/strict";
import { test } from "node:test";

import { addedLines, violations } from "./check-expand-contract.mjs";

const diff = (file, lines) => `diff --git a/${file} b/${file}
--- a/${file}
+++ b/${file}
@@ -10,2 +10,${lines.length} @@
${lines.join("\n")}`;

test("adding a nullable column passes", () => {
  assert.deepEqual(violations(diff("backend/src/x.ts", [' const a = 1;', '+  "ALTER TABLE bff_x ADD COLUMN note VARCHAR(64) NULL"'])), []);
});

test("dropping or renaming a column fails, with the line number", () => {
  const v = violations(diff("backend/src/x.ts", [" const a = 1;", '+  "ALTER TABLE bff_x DROP COLUMN note"', '+  "ALTER TABLE bff_x RENAME COLUMN a TO b"']));
  assert.equal(v.length, 2);
  assert.equal(v[0].line, 11);
  assert.match(v[1].what, /renames/);
});

test("NOT NULL without DEFAULT fails; with DEFAULT passes", () => {
  assert.equal(violations(diff("backend/src/x.ts", ['+ "ALTER TABLE t ADD COLUMN c INT NOT NULL"'])).length, 1);
  assert.equal(violations(diff("backend/src/x.ts", ['+ "ALTER TABLE t ADD COLUMN c INT NOT NULL DEFAULT 0"'])).length, 0);
});

test("a contract-step marker within 3 lines allows it", () => {
  const lines = [" // contract-step: note unused since 1.3.0 (expand in #120)", '+  "ALTER TABLE bff_x DROP COLUMN note"'];
  assert.deepEqual(violations(diff("backend/src/x.ts", lines)), []);
});

test("engine data model: delete fails, add passes; tests and removed lines are ignored", () => {
  assert.equal(violations(diff("itop-extensions/m/datamodel.m.xml", ['+ <field id="x" _delta="delete"/>'])).length, 1);
  assert.equal(violations(diff("itop-extensions/m/datamodel.m.xml", ['+ <field id="x" xsi:type="AttributeString" _delta="define">'])).length, 0);
  assert.equal(violations(diff("backend/src/x.test.ts", ['+ "DROP TABLE t"'])).length, 0);
  assert.equal(violations(diff("backend/src/x.ts", ['- "DROP TABLE t"'])).length, 0);
});

test("addedLines tracks line numbers across context", () => {
  const a = addedLines(diff("backend/src/x.ts", [" a", "+b", " c", "+d"]));
  assert.deepEqual(a.map((x) => x.line), [11, 13]);
});
