import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";

// @ts-expect-error: a plain .mjs script module without type declarations
import { PRACTICES, renderRecord, summarise } from "../scripts/practice-run-lib.mjs";

/** FUN-05: the practice-script runner records each practice's result. */
type Practice = { id: string; practice: string; script: string };

describe("practice-script runner", () => {
  it("lists a script that exists for every practice, event management included", () => {
    const list = PRACTICES as Practice[];
    assert.ok(list.some((p) => p.id === "events"));
    for (const p of list) assert.ok(existsSync(new URL(`../scripts/${p.script}`, import.meta.url)), p.script);
    assert.equal(new Set(list.map((p) => p.id)).size, list.length);
  });

  it("reads a script's outcome", () => {
    assert.deepEqual(summarise(0, null, "  PASS  a\n\n12 passed, 0 failed\n"), { result: "passed", passed: 12, failed: 0, note: "" });
    const failed = summarise(1, null, "  PASS  a\n  FAIL  the fault opened one incident: found 0\n\n5 passed, 1 failed\n");
    assert.equal(failed.result, "failed");
    assert.equal(failed.failed, 1);
    assert.match(failed.note, /fault opened one incident/);
    assert.equal(summarise(2, null, "No event token: set EVENTS_TOKEN\n").result, "not run");
    assert.match(summarise(null, "SIGTERM", "").note, /timed out/);
  });

  it("writes a record with the candidate, commit and one row per practice", () => {
    const md = renderRecord({
      startedAt: new Date("2026-12-04T18:00:00Z"),
      finishedAt: new Date("2026-12-04T18:12:00Z"),
      rc: "v1.4.0-rc1",
      branch: "main",
      commit: "abc1234",
      bff: "http://127.0.0.1:4010",
      results: [
        { practice: "Incident management", script: "e2e-incidents.mjs", result: "passed", passed: 40, failed: 0, seconds: 300, note: "" },
        { practice: "Event management", script: "e2e-events.mjs", result: "failed", passed: 5, failed: 1, seconds: 40, note: "a | b" },
        { practice: "Service level management", script: "e2e-sla.mjs", result: "not run", passed: 0, failed: 0, seconds: 1, note: "no account" },
      ],
    }) as string;
    assert.match(md, /Release candidate: v1\.4\.0-rc1/);
    assert.match(md, /main@abc1234/);
    assert.match(md, /Duration: 720 s/);
    assert.match(md, /\*\*FAILED \(1 practice\)\*\*, 2 of 3 practices ran/);
    assert.match(md, /\| Event management \| `e2e-events.mjs` \| failed \| 5 \| 1 \| 40 s \| a \\\| b \|/);
  });
});
