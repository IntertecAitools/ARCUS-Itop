import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { checkRelease, main, recordProduction, recordSandbox, REGISTER, validateRegister } from "./release-gate.mjs";

const empty = () => ({ minSandboxDays: 14, releases: [] });

describe("release gate (PAT-12)", () => {
  it("the register in the repository is valid", () => {
    assert.deepEqual(validateRegister(JSON.parse(readFileSync(REGISTER, "utf8"))), []);
  });

  it("holds a release until it has run 14 days on the sandboxes", () => {
    const reg = recordSandbox(empty(), "app-1.4.0", "2026-12-01");
    assert.equal(checkRelease(reg, "app-1.4.0", "2026-12-14").ok, false);
    assert.match(checkRelease(reg, "app-1.4.0", "2026-12-14").message, /13 days; production from 2026-12-15/);
    assert.equal(checkRelease(reg, "app-1.4.0", "2026-12-15").ok, true);
    assert.equal(checkRelease(reg, "app-9", "2026-12-15").ok, false);
    assert.throws(() => recordSandbox(reg, "app-1.4.0", "2026-12-02"), /already/);
  });

  it("records production only when allowed, or as an emergency with its reason", () => {
    const reg = recordSandbox(empty(), "app-1.4.0", "2026-12-01");
    assert.throws(() => recordProduction(reg, "app-1.4.0", "2026-12-05"), /4 days/);
    const done = recordProduction(reg, "app-1.4.0", "2026-12-20");
    assert.equal(done.releases[0].production, "2026-12-20");
    const hot = recordProduction(done, "app-1.4.1", "2026-12-21", "CVE fix under PAT-03 (critical, 72 h)");
    assert.equal(hot.releases[1].emergency, "CVE fix under PAT-03 (critical, 72 h)");
    assert.equal(checkRelease(hot, "app-1.4.1", "2026-12-21").ok, true);
    assert.deepEqual(validateRegister(hot), []);
  });

  it("refuses a register that shows a release rushed to production", () => {
    const bad = { minSandboxDays: 7, releases: [{ tag: "a", sandbox: "2026-12-01", production: "2026-12-03" }, { tag: "a" }] };
    const errors = validateRegister(bad);
    assert.ok(errors.some((e) => /at least 14/.test(e)));
    assert.ok(errors.some((e) => /2 days after/.test(e)));
    assert.ok(errors.some((e) => /twice/.test(e)));
  });

  it("the command line exits 1 when the release must wait", () => {
    let reg = empty();
    const io = { read: () => reg, write: (r) => (reg = r), log: () => {} };
    assert.equal(main(["sandbox", "--tag", "t1", "--today", "2026-12-01"], io), 0);
    assert.equal(main(["check", "--tag", "t1", "--today", "2026-12-10"], io), 1);
    assert.equal(main(["check", "--tag", "t1", "--today", "2026-12-15"], io), 0);
    assert.equal(main(["check"], io), 2);
  });
});
