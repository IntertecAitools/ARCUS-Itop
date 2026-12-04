import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { buildRegister, problems, SOURCES, toCsv, toMarkdown } from "./component-register.mjs";

const EOL = JSON.parse(readFileSync(new URL("./component-eol.json", import.meta.url), "utf8"));

describe("component version register (PAT-10)", () => {
  it("finds a pinned version for every component in the repository", () => {
    const rows = buildRegister(EOL, "2026-12-04");
    for (const r of rows) assert.notEqual(r.version, "not found", `${r.id}: no version read from ${r.pinnedIn}`);
    for (const c of EOL.components) assert.ok(SOURCES[c.id], `${c.id}: no source`);
  });

  it("every pinned version is on the line the EOL file tracks, and no gated component is past end-of-life", () => {
    const rows = buildRegister(EOL, "2026-12-04");
    assert.deepEqual(problems(rows).map((r) => `${r.id} ${r.version} ${r.status}`), []);
  });

  it("statuses follow the dates", () => {
    const eol = { components: [{ id: "nodejs", name: "Node", vendor: "x", line: "24", eol: "2028-04-30", gate: true, source: "s" }] };
    const at = (today) => buildRegister(eol, today, () => "ARG NODE_IMAGE=node:24.22.1-alpine3.24")[0];
    assert.equal(at("2026-12-04").status, "supported");
    assert.equal(at("2028-01-01").status, "ending");
    assert.equal(at("2028-05-01").status, "end-of-life");
    assert.equal(problems([at("2028-05-01")]).length, 1);
    const moved = buildRegister(eol, "2026-12-04", () => "ARG NODE_IMAGE=node:26.1.0-alpine3.24")[0];
    assert.equal(moved.status, "review", "a new major is not covered by the old line's date");
  });

  it("writes CSV and Markdown", () => {
    const rows = buildRegister(EOL, "2026-12-04");
    const csv = toCsv(rows);
    assert.match(csv.split("\n")[0], /^component,vendor,version,line,eol/);
    assert.equal(csv.trim().split("\n").length, rows.length + 1);
    assert.match(toMarkdown(rows, { today: "2026-12-04", reviewed: EOL.reviewed }), /\| Node\.js/);
  });
});
