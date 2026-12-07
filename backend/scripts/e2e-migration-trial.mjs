/**
 * Trial data migration (IMP-04): loads the customer migration templates
 * (docs/delivery/migration/templates/*.csv) through the data-import API of a
 * running BFF, the way a migration consultant would, and proves the result.
 *
 *   1. Every "Example"/"example" in the files becomes a run tag
 *      (ZZMIG<stamp>/zzmig<stamp>), so runs never collide with each other or
 *      with real data.
 *   2. Files load in file-name order: each is read through the upload
 *      endpoint, previewed (dry run), then run.
 *   3. A file whose rows refer to other rows of the same file (parent
 *      organisation, manager) fails those lookups on the first pass, since a
 *      file is planned before it is written; it is run a second time.
 *   4. One file is run again and must come back all "unchanged".
 *   5. Reconciliation: per class, the records read back through the BFF
 *      (by id from the run reports, and by a search for the run tag) against
 *      the rows in the file.
 *   6. A result file: docs/delivery/migration/trial-runs/<date>-local.md.
 *   7. Everything it created is deleted, in reverse order, pass or fail.
 *
 *   npm run e2e:migration-trial                                  BFF on http://127.0.0.1:4071
 *   E2E_BFF=http://127.0.0.1:4000 npm run e2e:migration-trial
 *
 * The account: { "migrationTrial": { "login", "password", "totpSecret"? } }
 * in backend/e2e.local.json (git-ignored), else its "dataImport" or "sla"
 * account. It must be an administrator. Exit code 1 on any unexpected error.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { timeStep, totpAt } from "../src/platform/auth/totp.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const TEMPLATES = path.join(REPO, "docs/delivery/migration/templates");
const RESULTS = path.join(REPO, "docs/delivery/migration/trial-runs");
const CONFIG = path.join(HERE, "../e2e.local.json");
const BFF = new URL(process.env.E2E_BFF ?? "http://127.0.0.1:4071");
const ORIGIN = process.env.E2E_ORIGIN ?? "http://localhost:5173";
const STAMP = new Date().toISOString().slice(0, 19).replace(/\D/g, "");
const TAG = `ZZMIG${STAMP}`;
const tagged = (text) => text.replace(/Example/g, TAG).replace(/example/g, TAG.toLowerCase());

if (!fs.existsSync(CONFIG)) {
  console.error(`No ${CONFIG}: add { "migrationTrial": { "login", "password" } } (see the comment at the top).`);
  process.exit(2);
}
const config = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
const accountKey = ["migrationTrial", "dataImport", "sla"].find((k) => config[k]?.login);
const account = accountKey ? config[accountKey] : undefined;
if (!account?.password) {
  console.error('e2e.local.json has no "migrationTrial" (or "dataImport"/"sla") account.');
  process.exit(2);
}

let cookie = "";
const failures = [];
/** [class, id, label], deleted in reverse order at the end. */
const created = [];
/** Per file: what happened, for the result table. */
const results = [];
const notes = [];

function request(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        method,
        hostname: BFF.hostname,
        port: BFF.port,
        path: urlPath,
        headers: {
          origin: ORIGIN,
          ...(cookie ? { cookie } : {}),
          ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function fail(message) {
  failures.push(message);
  console.log(`  FAIL  ${message}`);
}

function keepCookie(res) {
  const set = res.headers["set-cookie"];
  if (set) cookie = String(Array.isArray(set) ? set[0] : set).split(";")[0];
}

const code = (secret) => totpAt(secret, timeStep(Date.now()));

async function signIn() {
  const login = await request("POST", "/api/auth/login", { login: account.login, password: account.password });
  if (login.status !== 200) throw new Error(`sign-in: ${login.status} ${login.text.slice(0, 200)}`);
  keepCookie(login);
  if (login.json.user) return;
  if (login.json.mfa?.step === "enrol") {
    const enrol = await request("GET", "/api/auth/mfa/enrol");
    account.totpSecret = enrol.json.secret;
    const done = await request("POST", "/api/auth/mfa/enrol", { code: code(account.totpSecret) });
    keepCookie(done);
    fs.writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
    return;
  }
  for (const attempt of [0, 1]) {
    if (attempt) await new Promise((r) => setTimeout(r, (31 - (Math.floor(Date.now() / 1000) % 30)) * 1000));
    const verify = await request("POST", "/api/auth/mfa/verify", { code: code(account.totpSecret) });
    if (verify.status === 200) return keepCookie(verify);
  }
  throw new Error("MFA code refused");
}

async function call(method, urlPath, body, expect) {
  const res = await request(method, urlPath, body);
  if (res.status !== expect) throw new Error(`${method} ${urlPath}: ${res.status} ${res.text.slice(0, 400)}`);
  return res.json;
}

/** A template's class: "05-Server.csv" -> "Server". */
const classOf = (file) => file.replace(/^\d+-/, "").replace(/\.csv$/i, "");

/** Errors a first pass may have: a reference to a row of the same file, not yet written. */
const isLookupMiss = (message) => /^No \w+ has /.test(message);

const ms = (start) => Date.now() - start;
const fmt = (s) => `${s.create ?? s.created}/${s.update ?? s.updated}/${s.unchanged}/${s.error}`;

function rowErrors(rows) {
  return rows.filter((r) => r.errors?.length).map((r) => `line ${r.line}: ${r.errors.join("; ")}`);
}

/** preview then run one file; returns the run report. */
async function load(file, body, pass) {
  const className = classOf(file);
  let t = Date.now();
  const plan = await call("POST", `/api/admin/data-import/${className}/preview`, body, 200);
  const previewMs = ms(t);
  console.log(`  ${file} pass ${pass}: preview ${fmt(plan.summary)} (create/update/unchanged/error) in ${previewMs} ms`);
  t = Date.now();
  const report = await call("POST", `/api/admin/data-import/${className}/run`, body, 201);
  const runMs = ms(t);
  console.log(`  ${file} pass ${pass}: run     ${fmt(report.summary)} (created/updated/unchanged/error) in ${runMs} ms`);
  for (const e of rowErrors(report.rows)) console.log(`      ${e}`);
  for (const row of report.rows) if (row.outcome === "created" && row.id) created.push([className, row.id, row.key]);
  results.push({ file, className, pass, plan: plan.summary, report: report.summary, previewMs, runMs, errors: rowErrors(report.rows) });
  return report;
}

/** NetworkDeviceType is reference data the import does not load: make sure the template's type exists. */
async function ensureTypology(className, names) {
  for (const name of new Set(names.filter(Boolean))) {
    const found = await call("GET", `/api/objects/${className}?name=${encodeURIComponent(name)}&fields=name`, undefined, 200);
    if ((found.items ?? []).some((o) => o.fields?.name === name)) continue;
    const made = await call("POST", `/api/objects/${className}`, { fields: { name } }, 201);
    const id = made.id ?? made.object?.id;
    created.push([className, id, name]);
    notes.push(`${className} "${name}" did not exist and was created for the trial (deleted afterwards).`);
    console.log(`  created ${className} "${name}" (id ${id}) for the NetworkDevice file`);
  }
}

async function main() {
  console.log(`Migration trial against ${BFF.origin}, run tag ${TAG}`);
  await signIn();
  console.log(`  signed in as ${account.login}`);

  const files = fs.readdirSync(TEMPLATES).filter((f) => /\.csv$/i.test(f)).sort();
  const loaded = new Map();
  const finals = new Map();

  for (const file of files) {
    const content = tagged(fs.readFileSync(path.join(TEMPLATES, file), "utf8"));
    const table = await call(
      "POST",
      "/api/admin/data-import/read",
      { fileName: file, content: Buffer.from(content, "utf8").toString("base64") },
      200,
    );
    const className = classOf(file);
    const classes = await classList();
    const known = classes.find((c) => c.name === className);
    if (!known) throw new Error(`${file}: ${className} is not a class the import loads`);
    const body = { fileName: file, columns: table.headings, rows: table.rows, keys: known.defaultKeys, comment: `migration trial ${TAG}` };
    loaded.set(file, body);

    const ndt = table.headings.indexOf("networkdevicetype_id->name");
    if (ndt >= 0) await ensureTypology("NetworkDeviceType", table.rows.map((r) => r[ndt]));

    let report = await load(file, body, 1);
    const errors = report.rows.flatMap((r) => r.errors ?? []);
    if (errors.length && errors.every(isLookupMiss)) {
      console.log(`  ${file}: ${errors.length} lookup(s) of rows in the same file; second pass`);
      report = await load(file, body, 2);
    }
    const left = rowErrors(report.rows);
    if (left.length) fail(`${file}: ${left.length} row(s) failed: ${left.join(" | ")}`);
    finals.set(file, report);
  }

  // One file again: nothing may change.
  const rerunFile = files.find((f) => classOf(f) === "Server") ?? files[0];
  const rerun = await load(rerunFile, loaded.get(rerunFile), "re-run");
  const allUnchanged = rerun.summary.unchanged === rerun.rows.length && rerun.rows.length > 0;
  if (!allUnchanged) {
    const changed = rerun.rows.filter((r) => r.outcome !== "unchanged").map((r) => `line ${r.line} ${r.outcome} ${JSON.stringify(r.changes ?? r.errors)}`);
    fail(`${rerunFile} re-run was not all unchanged: ${changed.join(" | ")}`);
  }

  // Reconciliation.
  console.log("\nReconciliation");
  const recon = [];
  for (const file of files) {
    const className = classOf(file);
    const body = loaded.get(file);
    const report = finals.get(file);
    const ids = [...new Set(report.rows.map((r) => r.id).filter(Boolean))];
    let byId = 0;
    for (const id of ids) {
      const res = await request("GET", `/api/objects/${className}/${id}?fields=name`);
      if (res.status === 200) byId += 1;
    }
    const search = await call("GET", `/api/objects/${className}?q=${encodeURIComponent(TAG)}&fields=name&limit=100`, undefined, 200);
    const bySearch = (search.items ?? []).filter((o) => String(o.fields?.name ?? "").toLowerCase().includes(TAG.toLowerCase())).length;
    const ok = body.rows.length === ids.length && byId === ids.length && bySearch === body.rows.length;
    recon.push({ file, className, rows: body.rows.length, ids: ids.length, byId, bySearch, ok });
    if (!ok) fail(`reconciliation ${className}: file ${body.rows.length}, report ids ${ids.length}, read by id ${byId}, found by search ${bySearch}`);
  }
  console.log(table(["Class", "Rows in file", "Ids in report", "Read back by id", "Found by search", "Match"],
    recon.map((r) => [r.className, r.rows, r.ids, r.byId, r.bySearch, r.ok ? "yes" : "NO"])));
  return { rerunFile, rerun, allUnchanged, recon };
}

let classCache;
async function classList() {
  classCache ??= (await call("GET", "/api/admin/data-import/classes", undefined, 200)).classes;
  return classCache;
}

function table(head, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}

async function cleanup() {
  console.log("\nCleanup");
  let deleted = 0;
  for (const [className, id, label] of [...created].reverse()) {
    const res = await request("DELETE", `/api/objects/${className}/${id}?comment=${encodeURIComponent(`migration trial ${TAG}`)}`);
    if (res.status === 200 || res.status === 204) deleted += 1;
    else fail(`could not delete ${className} ${id} (${label}): ${res.status} ${res.text.slice(0, 160)}`);
  }
  // Nothing tagged may be left.
  const left = [];
  for (const className of [...new Set(created.map(([c]) => c))]) {
    const res = await request("GET", `/api/objects/${className}?q=${encodeURIComponent(TAG)}&fields=name&limit=100`);
    const n = (res.json?.items ?? []).filter((o) => String(o.fields?.name ?? "").toLowerCase().includes(TAG.toLowerCase())).length;
    if (n) left.push(`${className}: ${n}`);
  }
  if (left.length) fail(`left after cleanup: ${left.join(", ")}`);
  console.log(`  deleted ${deleted} of ${created.length} records; left after cleanup: ${left.length ? left.join(", ") : "none"}`);
  return { deleted, total: created.length, left };
}

function writeResult(outcome, clean, startedAt, totalMs) {
  fs.mkdirSync(RESULTS, { recursive: true });
  const day = startedAt.toISOString().slice(0, 10);
  const file = path.join(RESULTS, `${day}-local.md`);
  const loads = results.map((r) => [
    r.file,
    r.className,
    r.pass,
    fmt(r.plan),
    fmt(r.report),
    r.previewMs,
    r.runMs,
    r.errors.length ? r.errors.join("<br>").replace(/\|/g, "/") : "",
  ]);
  const lines = [
    `# Trial migration, local, ${day}`,
    "",
    "Generated by `backend/scripts/e2e-migration-trial.mjs` (`npm run e2e:migration-trial`).",
    "",
    `- Run tag: \`${TAG}\` (every "Example" in the templates replaced by it)`,
    `- BFF: ${BFF.origin}, account \`${account.login}\``,
    `- Started: ${startedAt.toISOString()}, total ${(totalMs / 1000).toFixed(1)} s`,
    `- Result: **${failures.length ? "FAILED" : "PASSED"}**`,
    "",
    "## Loads",
    "",
    "Counts are create/update/unchanged/error. Pass 2 is the second pass for rows that refer to rows of the same file (parent organisation, manager).",
    "",
    table(["File", "Class", "Pass", "Preview", "Run", "Preview ms", "Run ms", "Row errors"], loads),
    "",
  ];
  if (outcome?.rerun) {
    lines.push(
      "## Re-run",
      "",
      `\`${outcome.rerunFile}\` run again: ${fmt(outcome.rerun.summary)} -- ${outcome.allUnchanged ? "all unchanged" : "**not all unchanged**"}.`,
      "",
    );
  }
  if (outcome?.recon) {
    lines.push(
      "## Reconciliation",
      "",
      "Rows in the file against records read back through the BFF: by the ids in the run report, and by a search for the run tag.",
      "",
      table(["Class", "Rows in file", "Ids in report", "Read back by id", "Found by search", "Match"],
        outcome.recon.map((r) => [r.className, r.rows, r.ids, r.byId, r.bySearch, r.ok ? "yes" : "NO"])),
      "",
    );
  }
  lines.push("## Cleanup", "", `Deleted ${clean.deleted} of ${clean.total} records in reverse order; left after cleanup: ${clean.left.length ? clean.left.join(", ") : "none"}.`, "");
  if (notes.length) lines.push("## Notes", "", ...notes.map((n) => `- ${n}`), "");
  if (failures.length) lines.push("## Failures", "", ...failures.map((f) => `- ${f.replace(/\|/g, "/")}`), "");
  fs.writeFileSync(file, `${lines.join("\n")}`);
  console.log(`\nResult written to ${path.relative(REPO, file)}`);
}

const startedAt = new Date();
let outcome;
try {
  outcome = await main();
} catch (error) {
  fail(`aborted: ${error.message}`);
}
const clean = await cleanup().catch((e) => {
  fail(`cleanup failed: ${e.message}`);
  return { deleted: 0, total: created.length, left: ["unknown"] };
});
writeResult(outcome, clean, startedAt, ms(startedAt.getTime()));

console.log(`\n${failures.length ? `FAILED: ${failures.length} problem(s)` : "PASSED"}`);
if (failures.length) process.exit(1);
