#!/usr/bin/env node
// Control evidence collector (readiness CMP-10). Writes a dated folder:
//
//   node security/evidence/collect-evidence.mjs [options]
//
//   --out DIR        parent folder (default: evidence/, ignored by Git)
//   --date D         folder date, YYYY-MM-DD (default: today, UTC)
//   --days N         period covered by the access review and backups (default 31)
//   --reports DIR    scanner reports already on disk (security-reports/ from
//                    security/scan-source.sh, scan-image.sh)
//   --ci             also fetch the latest CI run on main with the GitHub CLI:
//                    run list and its security-reports / image-reports artifacts
//   --bff URL        access review from a running BFF; needs EVIDENCE_SESSION,
//                    the session cookie of a signed-in administrator
//                    (BREAK_GLASS_LOGINS optional, comma-separated)
//   --aws            backup report from S3 (read-only `aws s3 ls`); needs
//                    BACKUP_BUCKET and AWS credentials (AWS_REGION, default us-east-1)
//
// Everything always collected comes from the repository. Each optional part
// that is not asked for, or fails, is listed as "not collected" with the
// reason in INDEX.md: the pack never pretends to hold what it does not.
// Nothing is changed anywhere: every call is a read.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 22).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}

const now = new Date();
const date = opts.date || now.toISOString().slice(0, 10);
const OUT = resolve(opts.out, date);
const from = new Date(Date.parse(`${date}T00:00:00Z`) - (opts.days - 1) * 86_400_000).toISOString().slice(0, 10);
mkdirSync(OUT, { recursive: true });

const collected = [];
const notCollected = [];
const notes = [];

function write(rel, content) {
  const path = join(OUT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
function json(rel, value) {
  write(rel, JSON.stringify(value, null, 2) + "\n");
}
function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}
async function part(name, fn) {
  try {
    const note = await fn();
    collected.push(name);
    if (note) notes.push(`${name}: ${note}`);
  } catch (error) {
    notCollected.push({ name, reason: error.message.split("\n")[0] });
  }
}
function skip(name, reason) {
  notCollected.push({ name, reason });
}

// --- Repository state --------------------------------------------------------
await part("repository", () => {
  let git = {};
  try {
    git = {
      commit: run("git", ["rev-parse", "HEAD"]),
      branch: run("git", ["rev-parse", "--abbrev-ref", "HEAD"]),
      dirty: run("git", ["status", "--porcelain"]).length > 0,
      commitDate: run("git", ["log", "-1", "--format=%cI"]),
    };
  } catch {
    git = { commit: process.env.GITHUB_SHA ?? "unknown" };
  }
  json("repo.json", { collectedAt: now.toISOString(), period: { from, to: date }, ...git, host: process.env.GITHUB_ACTIONS ? "GitHub Actions" : "workstation" });
});

// --- Policy register ---------------------------------------------------------
await part("policy register", () => {
  const folders = ["docs/policies", "docs/operations", "docs/compliance", "docs/security"];
  const rows = [];
  for (const folder of folders) {
    const dir = join(ROOT, folder);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".md") && n !== "README.md").sort()) {
      const info = policyInfo(`${folder}/${name}`, readFileSync(join(dir, name), "utf8"));
      rows.push([info.path, info.id, info.title, info.status, info.version, info.draft === null ? "no status line" : info.draft ? "yes" : "no"]);
    }
  }
  write("policies/policy-register.csv", toCsv(["path", "id", "title", "status", "version", "draft / needs approval"], rows));
  const drafts = rows.filter((r) => r[5] === "yes").length;
  return `${rows.length} documents, ${drafts} still draft or awaiting approval (approval is recorded in the document, not checked here)`;
});

// --- Patch status: pinned images, tools, accepted risks ----------------------
await part("patch status", () => {
  const files = ["backend/Dockerfile", "frontend/Dockerfile", "docker/docker-compose.prod.yml", "deploy/aws/buildspec-build.yml", ".github/workflows/ci.yml"];
  for (const dir of readdirSync(join(ROOT, "docker"))) {
    const df = `docker/${dir}/Dockerfile`;
    if (existsSync(join(ROOT, df))) files.push(df);
  }
  const pins = files.filter((f) => existsSync(join(ROOT, f))).flatMap((f) => findImagePins(f, readFileSync(join(ROOT, f), "utf8")));
  const tools = parseEnvFile(readFileSync(join(ROOT, "security/versions.env"), "utf8"));
  const accepted = parseTrivyIgnore(readFileSync(join(ROOT, "security/trivyignore.yaml"), "utf8"), now);
  const rows = [
    ...pins.map((p) => ["base image", p.name, p.image, p.file, ""]),
    ...Object.entries(tools).filter(([k]) => k.endsWith("_VERSION")).map(([k, v]) => ["scanner", k.replace(/_VERSION$/, "").toLowerCase(), v, "security/versions.env", ""]),
    ...accepted.map((a) => [a.kind, `${a.section}:${a.id}`, a.expires || "no expiry", a.paths, a.expired ? `EXPIRED: ${a.statement}` : a.statement]),
  ];
  write("patch/patch-status.csv", toCsv(["kind", "item", "version / expiry", "where", "note"], rows));
  const expired = accepted.filter((a) => a.expired).length;
  const images = new Set(pins.map((p) => p.image));
  return `${images.size} distinct base images; ${accepted.length} scanner acceptances, ${expired} expired`;
});

// --- Scan results --------------------------------------------------------------
function summariseReports(dir) {
  const summary = {};
  const read = (p) => JSON.parse(readFileSync(p, "utf8"));
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  for (const file of walk(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".cdx.json"))) {
    const rel = relative(dir, file).replace(/\\/g, "/");
    try {
      const report = read(file);
      if (rel.endsWith("gitleaks.json")) summary[rel] = { scanner: "gitleaks", ...summariseGitleaks(report) };
      else if (rel.endsWith("semgrep.json")) summary[rel] = { scanner: "semgrep", ...summariseSemgrep(report) };
      else if (report?.SchemaVersion !== undefined || report?.Results !== undefined) summary[rel] = { scanner: "trivy", ...summariseTrivy(report) };
    } catch (error) {
      summary[rel] = { error: `unreadable: ${error.message}` };
    }
  }
  return summary;
}

let reportsDir = opts.reports ? resolve(opts.reports) : "";

if (opts.ci) {
  await part("CI runs (GitHub)", () => {
    const runs = JSON.parse(run("gh", ["run", "list", "--workflow", "ci.yml", "--branch", "main", "--limit", "30", "--json", "databaseId,headSha,conclusion,status,createdAt,event,url"]));
    write("ci/ci-runs.csv", toCsv(["run", "created", "event", "status", "conclusion", "commit", "url"],
      runs.map((r) => [r.databaseId, r.createdAt, r.event, r.status, r.conclusion, r.headSha, r.url])));
    const done = runs.filter((r) => r.status === "completed");
    // Reports come from the newest run that finished (passed or failed), not one cancelled by a newer push.
    const latest = done.find((r) => r.conclusion === "success" || r.conclusion === "failure");
    if (!latest) throw new Error("no finished CI run on main");
    if (!reportsDir) {
      const target = join(OUT, "scans", "raw");
      mkdirSync(target, { recursive: true });
      for (const name of ["security-reports", "image-reports"]) {
        try {
          run("gh", ["run", "download", String(latest.databaseId), "--name", name, "--dir", join(target, name)]);
        } catch (error) {
          notes.push(`CI artifact ${name} of run ${latest.databaseId}: not downloaded (${error.message.split("\n")[0]})`);
        }
      }
      reportsDir = target;
      json("scans/source.json", { from: "GitHub CI", run: latest.databaseId, commit: latest.headSha, at: latest.createdAt, url: latest.url });
    }
    const failed = done.filter((r) => r.conclusion !== "success").length;
    return `${done.length} completed runs on main, ${failed} not successful (cancelled included); reports from run ${latest.databaseId}, ${latest.conclusion} (${latest.createdAt})`;
  });
}

if (reportsDir) {
  await part("scan results", () => {
    if (!existsSync(reportsDir)) throw new Error(`no reports at ${reportsDir}`);
    const target = join(OUT, "scans", "raw");
    if (resolve(reportsDir) !== resolve(target)) {
      cpSync(reportsDir, target, { recursive: true });
      json("scans/source.json", { from: reportsDir.replace(/\\/g, "/"), copiedAt: now.toISOString() });
    }
    const summary = summariseReports(target);
    if (Object.keys(summary).length === 0) throw new Error("no scanner JSON found in the reports");
    json("scans/scan-summary.json", summary);
    const values = Object.values(summary);
    const blocking = values.reduce((n, s) => n + (s.criticalHighWithFix ?? 0) + (s.findings ?? 0), 0);
    const open = values.reduce((n, s) => n + (s.vulnerabilities ? s.vulnerabilities.CRITICAL + s.vulnerabilities.HIGH : 0), 0);
    const worst = Object.entries(summary)
      .filter(([, s]) => s.vulnerabilities && s.vulnerabilities.CRITICAL + s.vulnerabilities.HIGH > 0)
      .map(([k, s]) => `${k} ${s.vulnerabilities.CRITICAL} critical / ${s.vulnerabilities.HIGH} high`);
    return `${values.length} reports; ${blocking} blocking (secrets, or critical/high with a fix available); ` +
      `${open} critical/high with no fix yet${worst.length ? ` (${worst.join("; ")})` : ""}: track under PAT-03`;
  });
} else {
  skip("scan results", "no --reports folder and no --ci");
}

// --- Access review -------------------------------------------------------------
if (opts.bff) {
  await part("access review", async () => {
    const cookie = process.env.EVIDENCE_SESSION;
    if (!cookie) throw new Error("EVIDENCE_SESSION (an administrator's session cookie) is not set");
    const get = async (path) => {
      const res = await fetch(`${opts.bff}${path}`, { headers: { cookie: `intertec_sid=${cookie}`, accept: "application/json" } });
      if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
      return res.json();
    };
    const users = [];
    for (let page = 1; ; page++) {
      const r = await get(`/api/admin/users?page=${page}&limit=200`);
      users.push(...r.items);
      if (page >= r.pages) break;
    }
    const since = Date.parse(`${from}T00:00:00Z`);
    const audit = [];
    let before;
    for (let i = 0; i < 200; i++) {
      const r = await get(`/api/admin/sign-in-audit?limit=500${before ? `&before=${before}` : ""}`);
      audit.push(...r.entries);
      const oldest = r.entries.at(-1)?.at;
      if (r.entries.length < 500 || !oldest || oldest < since) break;
      before = oldest;
    }
    const inPeriod = audit.filter((e) => e.at >= since);
    const breakGlass = (process.env.BREAK_GLASS_LOGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    // Flagged accounts first, so the reviewer starts with them.
    const rows = accessReview(users, audit, { now, breakGlass }).sort((a, b) => Number(!a.flags) - Number(!b.flags));
    write("access-review/users.csv", toCsv(
      ["login", "name", "email", "type", "status", "profiles", "last sign-in", "days since", "flags", "reviewer", "decision (keep / change / remove)", "done on"],
      rows.map((r) => [r.login, r.name, r.email, r.type, r.status, r.profiles, r.lastSignIn, r.daysSinceSignIn, r.flags, "", "", ""])));
    write("access-review/sign-in-audit.csv", toCsv(["at", "event", "login", "method", "address", "detail"],
      inPeriod.map((e) => [new Date(e.at).toISOString(), e.event, e.login, e.method, e.address ?? "", e.detail ?? ""])));
    const flagged = rows.filter((r) => r.flags).length;
    return `${users.length} accounts (${flagged} flagged), ${inPeriod.length} sign-in events since ${from}. The review is done when every row has a decision.`;
  });
} else {
  skip("access review", "no --bff (needs an administrator session on the service; run by an operator, quarterly)");
}

// --- Backups -----------------------------------------------------------------
if (opts.aws) {
  await part("backup report", () => {
    const bucket = process.env.BACKUP_BUCKET;
    if (!bucket) throw new Error("BACKUP_BUCKET is not set");
    const region = process.env.AWS_REGION || "us-east-1";
    const listing = run("aws", ["s3", "ls", `s3://${bucket}/daily/`, "--region", region]);
    const stamps = listing.split(/\r?\n/).map((l) => (/PRE\s+(\S+)\/$/.exec(l.trim()) ?? [])[1]).filter(Boolean);
    const days = backupDays(stamps, from, date);
    write("backups/backup-report.csv", toCsv(["day (UTC)", "backups", "folders", "result"], days.map((d) => [d.day, d.backups, d.folders, d.result])));
    const missing = days.filter((d) => d.result === "MISSING").length;
    return `${days.length} days, ${missing} without a backup copy in S3 (bucket ${bucket})`;
  });
} else {
  skip("backup report", "no --aws (needs read access to the backup bucket; run by an operator, monthly)");
}

// --- Test history ------------------------------------------------------------
await part("test history", () => {
  const sessions = testSessions(readFileSync(join(ROOT, "docs/testing/TEST_LOG.md"), "utf8"));
  const recent = sessions.filter((s) => s.date.slice(0, 10) >= from);
  write("tests/test-sessions.csv", toCsv(["date", "session"], sessions.map((s) => [s.date, s.title])));
  return `${sessions.length} test sessions recorded, ${recent.length} in the period`;
});

// --- Index and manifest --------------------------------------------------------
const index = [
  `# Control evidence pack ${date}`,
  "",
  "*Internal.* Generated by `security/evidence/collect-evidence.mjs` (readiness CMP-10).",
  `Collected ${now.toISOString()}; period ${from} to ${date}. Controls each file supports: docs/compliance/CMP-10-continuous-evidence.md.`,
  "",
  "## Collected",
  "",
  ...collected.map((c) => `- ${c}`),
  "",
  "## Findings",
  "",
  ...(notes.length ? notes.map((n) => `- ${n}`) : ["- (none)"]),
  "",
  "## Not collected",
  "",
  ...(notCollected.length ? notCollected.map((n) => `- **${n.name}**: ${n.reason}`) : ["- (nothing missing)"]),
  "",
  "`manifest.json` holds the SHA-256 of every file in this folder.",
  "",
].join("\n");
write("INDEX.md", index);

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const files = walk(OUT).filter((f) => !f.endsWith("manifest.json")).sort().map((f) => ({
  path: relative(OUT, f).replace(/\\/g, "/"),
  bytes: statSync(f).size,
  sha256: createHash("sha256").update(readFileSync(f)).digest("hex"),
}));
json("manifest.json", { generator: "security/evidence/collect-evidence.mjs", date, collected, notCollected, files });

console.log(index);
console.log(`Evidence pack: ${OUT}`);
