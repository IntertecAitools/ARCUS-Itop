#!/usr/bin/env node
// HA-07 / ARC-13: the expand/contract rule for database changes
// (docs/contributing/database-changes.md). A rolling upgrade runs the old and the
// new release side by side against one database, so a release may only ADD
// (tables, nullable or defaulted columns, indexes, iTop fields). Removing or
// renaming is the "contract" step, allowed only in a later release once no running
// version uses the thing, and it must say so with a marker within 3 lines above:
//     -- contract-step: bff_drafts.legacy_body unused since 1.3.0 (expand in #123)
//     <!-- contract-step: field x unused since 1.3.0 -->
//
//   node scripts/check-expand-contract.mjs [--base origin/main] [--diff file.diff]
//
// Looks at ADDED lines only, in the BFF's SQL (backend/src) and the engine's data
// model (itop-extensions, docker/*.xml). Exit 1 lists each unmarked contract change.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const RULES = [
  { files: /^backend\/src\/.*\.ts$/, test: /\.test\.ts$/, re: /\bDROP\s+(COLUMN|TABLE|INDEX|PRIMARY\s+KEY)\b/i, what: "drops a column, table or index" },
  { files: /^backend\/src\/.*\.ts$/, test: /\.test\.ts$/, re: /\bRENAME\s+(COLUMN|TABLE|TO|INDEX)\b/i, what: "renames (old code still uses the old name)" },
  { files: /^backend\/src\/.*\.ts$/, test: /\.test\.ts$/, re: /\b(CHANGE|MODIFY)\s+COLUMN\b/i, what: "changes a column's type or name in place" },
  {
    files: /^backend\/src\/.*\.ts$/,
    test: /\.test\.ts$/,
    re: /\bADD\s+(COLUMN\s+)?\w+\s+[^,;`"]*\bNOT\s+NULL\b(?![^,;`"]*\bDEFAULT\b)/i,
    what: "adds a NOT NULL column without a DEFAULT (old code's inserts fail)",
  },
  { files: /^(itop-extensions\/.*|docker\/.*)\.xml$/, re: /_delta="delete"/, what: "deletes an engine data-model element" },
  { files: /^(itop-extensions\/.*|docker\/.*)\.xml$/, re: /<field\b[^>]*_delta="redefine"/, what: "redefines an engine field (type change)" },
];

/** Unified diff (-U3 or more) -> [{file, line, text, context}] for added lines. */
export function addedLines(diff) {
  const out = [];
  let file = null;
  let recent = [];
  let lineNo = 0;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith("+++ ")) {
      file = raw.slice(4).replace(/^b\//, "");
      recent = [];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk) {
      lineNo = Number(hunk[1]);
      recent = [];
      continue;
    }
    if (!file || raw.startsWith("--- ") || raw.startsWith("diff ") || raw.startsWith("index ")) continue;
    if (raw.startsWith("-")) continue;
    const text = raw.slice(1);
    if (raw.startsWith("+")) out.push({ file, line: lineNo, text, context: recent.slice(-3) });
    recent.push(text);
    lineNo += 1;
  }
  return out;
}

export function violations(diff) {
  const found = [];
  for (const a of addedLines(diff)) {
    for (const rule of RULES) {
      if (!rule.files.test(a.file) || (rule.test && rule.test.test(a.file))) continue;
      if (!rule.re.test(a.text)) continue;
      if ([...a.context, a.text].some((l) => /contract-step:/.test(l))) continue;
      found.push({ ...a, what: rule.what });
    }
  }
  return found;
}

if (import.meta.url === `file://${process.argv[1].replaceAll("\\", "/")}` || process.argv[1]?.endsWith("check-expand-contract.mjs")) {
  const argv = process.argv.slice(2);
  const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
  const diff = opt("--diff")
    ? readFileSync(opt("--diff"), "utf8")
    : execFileSync("git", ["diff", "-U3", `${opt("--base", "origin/main")}...HEAD`, "--", "backend/src", "itop-extensions", "docker"], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      });
  const v = violations(diff);
  for (const x of v) console.log(`${x.file}:${x.line}: ${x.what}\n    ${x.text.trim()}`);
  console.log(
    v.length
      ? `\n${v.length} contract change(s) without a "contract-step:" marker. See docs/contributing/database-changes.md.`
      : "expand/contract: no unmarked destructive database changes",
  );
  process.exit(v.length ? 1 : 0);
}
