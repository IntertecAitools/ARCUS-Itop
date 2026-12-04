// node --test ops/status/status.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { apply, load, main, parseArgs, save, validate } from "./status.mjs";

const NOW = new Date("2026-12-04T12:00:00Z");
const fresh = () => ({ components: [], incidents: [], maintenance: [] });

test("opens, updates and resolves an incident, newest update last in the file", () => {
  const f = fresh();
  apply(f, "incident", ["inc-1"], { title: "Email delayed", impact: "minor", message: "Looking.", components: "Email intake", tenants: "acme" }, NOW);
  apply(f, "update", ["inc-1"], { state: "identified", message: "Provider issue.", impact: "major" }, new Date("2026-12-04T12:10:00Z"));
  apply(f, "resolve", ["inc-1"], { message: "Fixed." }, new Date("2026-12-04T13:00:00Z"));
  const i = f.incidents[0];
  assert.equal(i.impact, "major");
  assert.deepEqual(i.components, ["Email intake"]);
  assert.deepEqual(i.tenants, ["acme"]);
  assert.deepEqual(i.updates.map((u) => [u.state, u.at]), [
    ["investigating", "2026-12-04T12:00:00.000Z"],
    ["identified", "2026-12-04T12:10:00.000Z"],
    ["resolved", "2026-12-04T13:00:00.000Z"],
  ]);
  assert.deepEqual(validate(f), []);
});

test("plans and cancels maintenance; refuses one that ends before it starts", () => {
  const f = fresh();
  apply(f, "maintenance", ["m-1"], { title: "Patching", start: "2026-12-10T22:00:00Z", end: "2026-12-11T00:00:00Z" }, NOW);
  apply(f, "cancel", ["m-1"], {}, NOW);
  assert.equal(f.maintenance[0].cancelled, true);
  assert.throws(() => apply(f, "maintenance", ["m-2"], { title: "x", start: "2026-12-10T22:00:00Z", end: "2026-12-10T21:00:00Z" }, NOW), /after --start/);
  assert.throws(() => apply(f, "maintenance", ["m-3"], { title: "x", start: "tomorrow", end: "2026-12-10T21:00:00Z" }, NOW), /date and time/);
});

test("refuses unknown impacts, states, duplicates and missing fields", () => {
  const f = fresh();
  assert.throws(() => apply(f, "incident", ["a"], { title: "t", impact: "huge", message: "m" }, NOW), /impact/);
  apply(f, "incident", ["a"], { title: "t", impact: "minor", message: "m" }, NOW);
  assert.throws(() => apply(f, "incident", ["a"], { title: "t", impact: "minor", message: "m" }, NOW), /exists already/);
  assert.throws(() => apply(f, "update", ["a"], { state: "fixed", message: "m" }, NOW), /state/);
  assert.throws(() => apply(f, "update", ["nope"], { state: "monitoring", message: "m" }, NOW), /no incident/);
  assert.throws(() => apply(f, "resolve", ["a"], {}, NOW), /--message is required/);
});

test("prune drops old resolved incidents and finished maintenance only", () => {
  const f = fresh();
  apply(f, "incident", ["old"], { title: "t", impact: "minor", message: "m" }, new Date("2026-06-01T00:00:00Z"));
  apply(f, "resolve", ["old"], { message: "ok" }, new Date("2026-06-01T01:00:00Z"));
  apply(f, "incident", ["open-old"], { title: "t", impact: "minor", message: "m" }, new Date("2026-06-01T00:00:00Z"));
  apply(f, "maintenance", ["m-old"], { title: "t", start: "2026-06-01T00:00:00Z", end: "2026-06-01T01:00:00Z" }, NOW);
  apply(f, "maintenance", ["m-new"], { title: "t", start: "2026-12-10T00:00:00Z", end: "2026-12-10T01:00:00Z" }, NOW);
  apply(f, "prune", [], { days: "90" }, NOW);
  assert.deepEqual(f.incidents.map((i) => i.id), ["open-old"]);
  assert.deepEqual(f.maintenance.map((m) => m.id), ["m-new"]);
});

test("validation refuses availability figures and broken entries", () => {
  assert.match(validate({ incidents: [{ id: "a", title: "Uptime 99.9 %", impact: "minor", updates: [{ at: "2026-12-04T10:00:00Z", state: "resolved", message: "m" }] }] }).join(), /availability/);
  assert.deepEqual(validate({ incidents: [{ id: "a", title: "t", impact: "minor", updates: [{ at: "2026-12-04T10:00:00Z", state: "monitoring", message: "10% of emails are late" }] }] }), []);
  assert.ok(validate({ maintenance: [{ id: "m", title: "t", start: "x", end: "y" }] }).length > 0);
  assert.ok(validate({ incidents: [{ id: "a", title: "t", impact: "minor", updates: [] }] }).length > 0);
});

test("main writes the file atomically and validate reads it back", () => {
  const dir = mkdtempSync(join(tmpdir(), "status-cli-"));
  const file = join(dir, "status.json");
  const lines = [];
  const out = (l) => lines.push(l);
  assert.equal(main(["--file", file, "components", "Service desk,Email intake"], out), 0);
  assert.equal(main(["--file", file, "incident", "inc-9", "--title", "Slow pages", "--impact", "minor", "--message", "Looking into it."], out), 0);
  assert.equal(main(["--file", file, "validate"], out), 0);
  const saved = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(saved.components, ["Service desk", "Email intake"]);
  assert.equal(saved.incidents[0].id, "inc-9");
  writeFileSync(file, JSON.stringify({ incidents: [{ id: "x" }] }));
  assert.equal(main(["--file", file, "validate"], out), 1);
  assert.throws(() => save(file, { ...load(file) }), /not saved/);
  assert.throws(() => parseArgs(["incident", "--title"]), /needs a value/);
});
