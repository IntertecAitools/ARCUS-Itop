#!/usr/bin/env node
/**
 * Runs every ITIL practice script against a running BFF and the local system
 * of record, and writes the run down (FUN-05): one Markdown record per run
 * under docs/testing/practice-runs/, named by date and commit, with each
 * practice's result, counts and duration. Use it on a release candidate:
 *
 *   npm run practice:run -- --rc v1.4.0-rc1
 *   npm run practice:run -- --only incidents,events      a subset
 *   npm run practice:run -- --list                       the practices and their scripts
 *
 * Each script keeps its own requirements (backend/e2e.local.json accounts,
 * Mailpit, EVENTS_TOKEN; see the head of each script). A script that cannot
 * start for want of one exits 2 and is recorded as "not run", not "failed".
 * Exit code: 0 when every practice that ran passed, 1 otherwise.
 */
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PRACTICES, renderRecord, summarise } from "./practice-run-lib.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes("--list")) {
  for (const p of PRACTICES) console.log(`${p.id.padEnd(18)} ${p.practice.padEnd(28)} scripts/${p.script}`);
  process.exit(0);
}

const only = flag("only")?.split(",").map((s) => s.trim()).filter(Boolean);
const selected = only ? PRACTICES.filter((p) => only.includes(p.id)) : PRACTICES;
if (only && selected.length !== only.length) {
  console.error(`Unknown practice in --only. Known: ${PRACTICES.map((p) => p.id).join(", ")}`);
  process.exit(2);
}
const timeoutMs = Number(flag("timeout-minutes") ?? 15) * 60_000;
const backend = fileURLToPath(new URL("..", import.meta.url));
const git = (...a) => {
  try {
    return execFileSync("git", a, { cwd: backend, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

function run(practice) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, ["--import", "tsx", `scripts/${practice.script}`], {
      cwd: backend,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const keep = (chunk) => {
      const text = chunk.toString("utf8");
      process.stdout.write(text);
      output = (output + text).slice(-20_000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ ...practice, ...summarise(code, signal, output), seconds: Math.round((Date.now() - started) / 1000) });
    });
  });
}

const startedAt = new Date();
const results = [];
for (const practice of selected) {
  console.log(`\n=== ${practice.practice} (scripts/${practice.script}) ===`);
  results.push(await run(practice));
}

const commit = git("rev-parse", "--short", "HEAD") || "unknown";
const branch = git("rev-parse", "--abbrev-ref", "HEAD") || "unknown";
const record = renderRecord({
  startedAt,
  finishedAt: new Date(),
  rc: flag("rc") ?? "",
  branch,
  commit,
  bff: process.env.E2E_BFF ?? "http://127.0.0.1:4010",
  results,
});
const dir = fileURLToPath(new URL("../../docs/testing/practice-runs/", import.meta.url));
mkdirSync(dir, { recursive: true });
const file = `${dir}${startedAt.toISOString().slice(0, 10)}-${commit}${flag("rc") ? `-${flag("rc").replace(/[^A-Za-z0-9.-]/g, "_")}` : ""}.md`;
writeFileSync(file, record);
console.log(`\n${record}\nWritten to ${file}`);
process.exit(results.some((r) => r.result === "failed") ? 1 : 0);
