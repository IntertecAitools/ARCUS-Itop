#!/usr/bin/env node
// PAT-06: the backend's unit tests with coverage (Node's built-in coverage,
// through tsx's source maps). Fails when line, branch or function coverage of
// src/ falls below coverage-thresholds.json. Writes:
//   coverage/lcov.info     for tools and the release artifact
//   coverage/summary.txt   the per-file table and the totals
// Raise the thresholds as coverage grows; never lower them to get a change through.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const t = JSON.parse(readFileSync(join(ROOT, "coverage-thresholds.json"), "utf8"));
mkdirSync(join(ROOT, "coverage"), { recursive: true });

const args = [
  "--import",
  "tsx",
  "--test",
  "--experimental-test-coverage",
  "--test-coverage-include=src/**/*.ts",
  `--test-coverage-lines=${t.lines}`,
  `--test-coverage-branches=${t.branches}`,
  `--test-coverage-functions=${t.functions}`,
  "--test-reporter=spec",
  "--test-reporter-destination=stdout",
  "--test-reporter=lcov",
  "--test-reporter-destination=coverage/lcov.info",
  "test/**/*.test.ts",
];

const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
let out = "";
child.stdout.on("data", (b) => {
  process.stdout.write(b);
  out += b.toString();
});
child.on("close", (code) => {
  // The coverage report is the part of the spec output from "start of coverage report".
  const i = out.indexOf("start of coverage report");
  writeFileSync(join(ROOT, "coverage", "summary.txt"), i >= 0 ? out.slice(i) : "no coverage report\n");
  const total = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(out);
  if (total) console.log(`\nCoverage of src/: lines ${total[1]} %, branches ${total[2]} %, functions ${total[3]} % (thresholds ${t.lines} / ${t.branches} / ${t.functions}).`);
  process.exit(code ?? 1);
});
