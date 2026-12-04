import assert from "node:assert/strict";
import { describe, it } from "node:test";

// @ts-expect-error -- a plain .mjs script, no types
import { compare } from "../scripts/load/perf-gate.mjs";

const opts = { tolerance: 0.2, minDelta: 50, minCalls: 30, maxErrorRate: 0.001 };
const run = (classes: Record<string, { n: number; p95: number }>, errors = 0, total = 1000) => ({ total, errors, classes });

describe("performance gate (PRF-10)", () => {
  const base = run({ read: { n: 500, p95: 400 }, write: { n: 100, p95: 800 }, session: { n: 100, p95: 20 } });

  it("passes within 20 %", () => {
    const r = compare(base, run({ read: { n: 500, p95: 470 }, write: { n: 100, p95: 950 }, session: { n: 100, p95: 22 } }), opts);
    assert.equal(r.pass, true);
  });

  it("fails when a p95 is more than 20 % and 50 ms worse", () => {
    const r = compare(base, run({ read: { n: 500, p95: 520 }, write: { n: 100, p95: 800 }, session: { n: 100, p95: 20 } }), opts);
    assert.equal(r.pass, false);
    assert.equal(r.rows.find((x: { key: string }) => x.key === "read").verdict, "FAIL");
  });

  it("ignores a large relative change that is only a few milliseconds", () => {
    const r = compare(base, run({ read: { n: 500, p95: 400 }, write: { n: 100, p95: 800 }, session: { n: 100, p95: 40 } }), opts);
    assert.equal(r.pass, true);
  });

  it("fails when a class disappears or errors pass 0.1 %", () => {
    assert.equal(compare(base, run({ read: { n: 500, p95: 400 }, write: { n: 100, p95: 800 } }), opts).pass, false);
    assert.equal(compare(base, run({ read: { n: 500, p95: 400 }, write: { n: 100, p95: 800 }, session: { n: 100, p95: 20 } }, 5), opts).pass, false);
  });

  it("does not judge a class with too few calls", () => {
    const r = compare(base, run({ read: { n: 10, p95: 9000 }, write: { n: 100, p95: 800 }, session: { n: 100, p95: 20 } }), opts);
    assert.equal(r.pass, true);
  });
});
