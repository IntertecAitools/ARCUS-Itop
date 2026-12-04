// node --test security/evidence/lib.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  accessReview,
  backupDays,
  findImagePins,
  parseArgs,
  parseEnvFile,
  parseTrivyIgnore,
  policyInfo,
  summariseGitleaks,
  summariseSemgrep,
  summariseTrivy,
  testSessions,
  toCsv,
} from "./lib.mjs";

test("toCsv quotes every field and defuses formulas", () => {
  const csv = toCsv(["a", "b"], [["=SUM(A1)", 'say "hi"'], [null, 3]]);
  assert.equal(csv, '"a","b"\r\n"\'=SUM(A1)","say ""hi"""\r\n"","3"\r\n');
});

test("summariseTrivy counts vulnerabilities, failed misconfigurations, and blocking fixes", () => {
  const s = summariseTrivy({
    SchemaVersion: 2,
    Results: [
      { Vulnerabilities: [
        { Severity: "HIGH", FixedVersion: "1.2" },
        { Severity: "HIGH" },
        { Severity: "CRITICAL", FixedVersion: "2" },
        { Severity: "LOW", FixedVersion: "1" },
        { Severity: "WEIRD" },
      ] },
      { Misconfigurations: [{ Severity: "HIGH", Status: "FAIL" }, { Severity: "HIGH", Status: "PASS" }, { Severity: "MEDIUM" }] },
      {},
    ],
  });
  assert.deepEqual(s.vulnerabilities, { CRITICAL: 1, HIGH: 2, MEDIUM: 0, LOW: 1, UNKNOWN: 1 });
  assert.deepEqual(s.misconfigurations, { CRITICAL: 0, HIGH: 1, MEDIUM: 1, LOW: 0, UNKNOWN: 0 });
  assert.equal(s.criticalHighWithFix, 2);
  assert.equal(summariseTrivy({}).criticalHighWithFix, 0);
});

test("summariseGitleaks and summariseSemgrep", () => {
  assert.deepEqual(summariseGitleaks([{ RuleID: "b" }, { RuleID: "a" }, { RuleID: "b" }]), { findings: 3, rules: ["a", "b"] });
  assert.deepEqual(summariseGitleaks(null), { findings: 0, rules: [] });
  assert.deepEqual(summariseSemgrep({ results: [{ extra: { severity: "ERROR" } }, {}], errors: [{}] }), {
    results: 2, bySeverity: { ERROR: 1, UNKNOWN: 1 }, errors: 1,
  });
});

test("parseEnvFile reads KEY=value and skips comments", () => {
  assert.deepEqual(parseEnvFile("# c\nTRIVY_VERSION=0.76.1\n\nX=1\r\n"), { TRIVY_VERSION: "0.76.1", X: "1" });
});

test("findImagePins: Dockerfile ARG, compose default, YAML env, no duplicates", () => {
  assert.deepEqual(findImagePins("Dockerfile", "ARG NODE_IMAGE=node:24-alpine\nARG OTHER=1\n"), [
    { file: "Dockerfile", name: "NODE_IMAGE", image: "node:24-alpine" },
  ]);
  assert.deepEqual(findImagePins("c.yml", "image: ${MYSQL_IMAGE:-mysql:8.4.13}\n  x: ${MYSQL_IMAGE:-mysql:8.4.13}"), [
    { file: "c.yml", name: "MYSQL_IMAGE", image: "mysql:8.4.13" },
  ]);
  assert.deepEqual(findImagePins("ci.yml", "    NGINX_IMAGE: public.ecr.aws/nginx:1.30 # pin\n"), [
    { file: "ci.yml", name: "NGINX_IMAGE", image: "public.ecr.aws/nginx:1.30" },
  ]);
});

test("parseTrivyIgnore: false positives, accepted risks, expiry", () => {
  const text = [
    "vulnerabilities:",
    "  []",
    "misconfigurations:",
    "  # comment",
    "  - id: AWS-0086",
    '    paths: ["deploy/aws/terraform/main.tf"]',
    "    statement: False positive.",
    "  - id: AWS-0132",
    "    paths: [\"a.tf\", \"b.tf\"]",
    "    statement: SSE-S3 is enough.",
    "    expired_at: 2027-11-23",
    "  - id: OLD-1",
    "    statement: was accepted",
    "    expired_at: 2026-01-01",
  ].join("\n");
  const e = parseTrivyIgnore(text, new Date("2026-12-04T00:00:00Z"));
  assert.equal(e.length, 3);
  assert.deepEqual(e[0], { section: "misconfigurations", id: "AWS-0086", paths: "deploy/aws/terraform/main.tf", statement: "False positive.", expires: "", kind: "false positive", expired: false });
  assert.equal(e[1].paths, "a.tf, b.tf");
  assert.equal(e[1].kind, "accepted risk");
  assert.equal(e[1].expired, false);
  assert.equal(e[2].expired, true);
});

test("policyInfo reads id, status, version; flags drafts", () => {
  const p = policyInfo("docs/policies/DPP-01.md", "# DPP-01: UAE PDPL\n\n**Status: DRAFT — needs approval by Legal.**\nVersion 0.1, 2026");
  assert.equal(p.id, "DPP-01");
  assert.equal(p.status, "DRAFT — needs approval by Legal");
  assert.equal(p.version, "0.1");
  assert.equal(p.draft, true);
  const q = policyInfo("x.md", "# Thing\n> **Status: approved by the Security lead 2026-12-01.**");
  assert.equal(q.draft, false);
  assert.equal(policyInfo("y.md", "# Y").draft, null);
  const wrapped = policyInfo("z.md", "# PAT-03: Targets\n\n**Status: DRAFT — needs approval by the Security lead (Product to confirm\nthe summary in §6).**\n");
  assert.equal(wrapped.status, "DRAFT — needs approval by the Security lead (Product to confirm the summary in §6)");
});

test("accessReview: last sign-in, privileged, dormant, break-glass, never signed in", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  const day = 86_400_000;
  const users = [
    { login: "Admin1", name: "A", email: "a@x", type: "local", status: "enabled", profiles: ["Administrator"] },
    { login: "agent", name: "B", email: "b@x", type: "external", status: "enabled", profiles: ["Support Agent"] },
    { login: "old", name: "C", email: "", type: "local", status: "enabled", profiles: ["Portal user"] },
    { login: "gone", name: "D", email: "d@x", type: "local", status: "disabled", profiles: ["Portal user"] },
  ];
  const audit = [
    { at: now - 2 * day, event: "sign_in", login: "admin1" },
    { at: now - 5 * day, event: "sign_in", login: "admin1" },
    { at: now - 1 * day, event: "sign_in_refused", login: "agent" },
    { at: now - 120 * day, event: "sign_in", login: "old" },
  ];
  const rows = accessReview(users, audit, { now, breakGlass: ["ADMIN1"] });
  assert.equal(rows[0].daysSinceSignIn, 2);
  assert.equal(rows[0].flags, "privileged; break-glass");
  assert.equal(rows[1].lastSignIn, "");
  assert.equal(rows[1].flags, "no sign-in in audit period");
  assert.equal(rows[2].flags, "dormant > 90 days; no email");
  assert.equal(rows[3].flags, "");
  assert.equal(rows[0].profiles, "Administrator");
});

test("backupDays: one row per day, gaps marked MISSING, junk ignored", () => {
  const rows = backupDays(["20261202T020000Z", "20261202T140000Z", "20261204T020000Z", "notastamp"], "2026-12-01", "2026-12-04");
  assert.deepEqual(rows.map((r) => [r.day, r.backups, r.result]), [
    ["2026-12-01", 0, "MISSING"],
    ["2026-12-02", 2, "ok"],
    ["2026-12-03", 0, "MISSING"],
    ["2026-12-04", 1, "ok"],
  ]);
});

test("testSessions reads the dated session headings", () => {
  const log = "## Sessions\n\n### 2026-12-04 — DR and backup\n\ntext\n### 2026-12-03/04 — Performance readiness\n### 2026-12-04 (later) — PR #91 scan\n## Runs\n";
  assert.deepEqual(testSessions(log), [
    { date: "2026-12-04", title: "DR and backup" },
    { date: "2026-12-03/04", title: "Performance readiness" },
    { date: "2026-12-04", title: "PR #91 scan" },
  ]);
});

test("parseArgs: defaults, options, errors", () => {
  assert.deepEqual(parseArgs([]), { out: "evidence", date: "", reports: "", ci: false, bff: "", aws: false, days: 31 });
  const o = parseArgs(["--out", "x", "--date", "2026-12-01", "--ci", "--bff", "https://h/", "--aws", "--days", "92", "--reports", "r"]);
  assert.equal(o.bff, "https://h");
  assert.equal(o.days, 92);
  assert.throws(() => parseArgs(["--date", "1 Dec"]), /YYYY-MM-DD/);
  assert.throws(() => parseArgs(["--days", "0"]), /1-400/);
  assert.throws(() => parseArgs(["--nope"]), /unknown option/);
  assert.throws(() => parseArgs(["--out"]), /needs a value/);
});
