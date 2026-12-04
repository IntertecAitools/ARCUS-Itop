// node --test deploy/operator/controller/
import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, buildValues } from "./reconcile.mjs";

const NOW = "2026-12-04T10:00:00Z";
const obs = (over = {}) => ({ release: { version: "1.0.0", status: "deployed" }, backups: [{ id: "20261204T020000Z", at: "2026-12-04T02:00:00Z" }], runningJobs: [], replicas: {}, now: NOW, ...over });
const res = (spec, status = {}) => ({ spec: { version: "1.0.0", ...spec }, status });
const types = (p) => p.actions.map((a) => a.type);

test("steady state: Ready, nothing to do, backup fresh", () => {
  const p = plan(res({}), obs());
  assert.equal(p.phase, "Ready");
  assert.deepEqual(p.actions, []);
  assert.equal(p.conditions.find((c) => c.type === "BackupFresh").status, "True");
});

test("no release yet: install", () => {
  const p = plan(res({ values: { publicUrl: "https://x" } }), obs({ release: null }));
  assert.equal(p.phase, "Installing");
  assert.deepEqual(types(p), ["helmInstall"]);
  assert.equal(p.actions[0].values.publicUrl, "https://x");
});

test("new version: backup first, then upgrade on the next pass", () => {
  const first = plan(res({ version: "1.1.0" }), obs());
  assert.equal(first.phase, "BackingUp");
  assert.deepEqual(types(first), ["backupJob", "setStatus"]);
  const second = plan(res({ version: "1.1.0" }, { upgradeBackupFor: "1.1.0" }), obs());
  assert.deepEqual(types(second), ["helmUpgrade"]);
  assert.equal(second.actions[0].version, "1.1.0");
});

test("upgrade without backup when switched off", () => {
  const p = plan(res({ version: "1.1.0", upgrade: { backupFirst: false } }), obs());
  assert.deepEqual(types(p), ["helmUpgrade"]);
});

test("running job: wait, whatever else changed", () => {
  const p = plan(res({ version: "1.1.0" }), obs({ runningJobs: ["arcus-backup-manual"] }));
  assert.equal(p.phase, "BackingUp");
  assert.deepEqual(types(p), ["wait"]);
});

test("restore: scale to zero, restore, mark handled; only once per requestId", () => {
  const spec = { restore: { requestId: "r1", backupId: "20261204T020000Z" } };
  const p = plan(res(spec), obs());
  assert.equal(p.phase, "Restoring");
  assert.deepEqual(types(p), ["scaleToZero", "restoreJob", "markRestoreHandled"]);
  const again = plan(res(spec, { handledRestoreRequest: "r1" }), obs());
  assert.equal(again.phase, "Ready");
});

test("restore of a missing backup fails without touching anything", () => {
  const p = plan(res({ restore: { requestId: "r2", backupId: "20200101T000000Z" } }), obs());
  assert.equal(p.phase, "Degraded");
  assert.deepEqual(types(p), ["markRestoreHandled"]);
  assert.equal(p.actions[0].outcome, "failed");
});

test("failed release: Degraded, no automatic rollback", () => {
  const p = plan(res({}), obs({ release: { version: "1.0.0", status: "failed" } }));
  assert.equal(p.phase, "Degraded");
  assert.deepEqual(p.actions, []);
});

test("stale backup is reported", () => {
  const p = plan(res({}), obs({ backups: [{ id: "20261201T020000Z", at: "2026-12-01T02:00:00Z" }] }));
  assert.equal(p.conditions.find((c) => c.type === "BackupFresh").reason, "BackupStale");
});

test("scale below the wanted count re-applies the values", () => {
  const p = plan(res({ scale: { bff: 4 } }), obs({ replicas: { bff: 2 } }));
  assert.deepEqual(types(p), ["helmUpgrade"]);
  assert.equal(p.actions[0].values.bff.autoscaling.minReplicas, 4);
});

test("paused: nothing", () => {
  assert.equal(plan(res({ paused: true, version: "9.9.9" }), obs()).phase, "Paused");
});

test("buildValues keeps the user's values and does not mutate them", () => {
  const spec = { values: { bff: { env: { LOG_LEVEL: "debug" } } }, scale: { bff: 3 }, backup: { keepDays: 30 } };
  const v = buildValues(spec);
  assert.equal(v.bff.env.LOG_LEVEL, "debug");
  assert.equal(v.bff.replicaCount, 3);
  assert.equal(v.backup.keepDays, 30);
  assert.equal(spec.values.bff.replicaCount, undefined);
});
