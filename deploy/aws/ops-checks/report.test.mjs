import assert from "node:assert/strict";
import { test } from "node:test";

import { buildReport, stampDate } from "./report.mjs";

const NOW = new Date("2026-12-03T03:00:00Z");
const FILES = [
  { name: "itop.sql.gz", bytes: 52_000_000 },
  { name: "arcus_bff.sql.gz", bytes: 40_000 },
  { name: "itop-files.tar.gz", bytes: 3_000_000 },
];
const base = {
  project: "arcus-servicedesk",
  bucket: "arcus-servicedesk-backups-1",
  folders: ["20261201T020000Z", "20261202T020000Z", "20261203T020000Z"],
  newestFiles: FILES,
  snapshots: [{ id: "snap-1", startTime: new Date("2026-12-02T23:00:00Z"), state: "completed" }],
  alarmsFiring: [],
  now: NOW,
};

test("stampDate reads the backup folder name as UTC", () => {
  assert.equal(stampDate("20261103T020000Z").toISOString(), "2026-11-03T02:00:00.000Z");
  assert.equal(stampDate("not-a-stamp"), null);
});

test("all fresh and complete: OK", () => {
  const r = buildReport(base);
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.match(r.subject, /Daily backup report 2026-12-03: OK$/);
  assert.match(r.body, /3 folders/);
  assert.match(r.body, /Newest: 20261203T020000Z \(1 hours ago\)/);
  assert.match(r.body, /49\.6 MB/);
});

test("a missed night (newest is 49 hours old): PROBLEM", () => {
  const r = buildReport({ ...base, folders: ["20261201T020000Z"] });
  assert.equal(r.ok, false);
  assert.match(r.subject, /PROBLEM$/);
  assert.match(r.problems[0], /49 hours old/);
});

test("a missing or empty file in the newest backup: PROBLEM", () => {
  const r = buildReport({ ...base, newestFiles: [FILES[0], { name: "arcus_bff.sql.gz", bytes: 0 }] });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /arcus_bff\.sql\.gz is empty/.test(p)));
  assert.ok(r.problems.some((p) => /no itop-files\.tar\.gz/.test(p)));
});

test("no backups at all, no snapshots: PROBLEM for both", () => {
  const r = buildReport({ ...base, folders: [], newestFiles: [], snapshots: [] });
  assert.deepEqual(r.problems, ["no backup in S3 at all", "no completed disk snapshot"]);
});

test("folders that are not backups are ignored", () => {
  const r = buildReport({ ...base, folders: [...base.folders, "manual-copy", "20261203T020000Z.partial"] });
  assert.match(r.body, /3 folders/);
  assert.equal(r.ok, true);
});

test("an old or failed snapshot: PROBLEM", () => {
  const r = buildReport({
    ...base,
    snapshots: [
      { id: "snap-old", startTime: new Date("2026-11-30T23:00:00Z"), state: "completed" },
      { id: "snap-bad", startTime: new Date("2026-12-02T23:00:00Z"), state: "error" },
    ],
  });
  assert.ok(r.problems.some((p) => /snapshot is 52 hours old/.test(p)));
  assert.ok(r.problems.includes("snapshot snap-bad failed"));
});

test("firing alarms are listed but do not by themselves make it a PROBLEM", () => {
  const r = buildReport({ ...base, alarmsFiring: ["arcus-servicedesk-disk-70"] });
  assert.equal(r.ok, true);
  assert.match(r.body, /Alarms firing now: arcus-servicedesk-disk-70/);
});
