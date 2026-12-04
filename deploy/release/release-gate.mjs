#!/usr/bin/env node
// PAT-12: a release reaches production only after it has run on the
// customer sandboxes for at least `minSandboxDays` (14). The register
// (register.json, kept in the repository so every change is reviewed) says
// when each release went to the sandboxes and to production.
//
//   node deploy/release/release-gate.mjs check   --tag <app tag> [--today YYYY-MM-DD]
//   node deploy/release/release-gate.mjs sandbox --tag <app tag> [--today YYYY-MM-DD]
//   node deploy/release/release-gate.mjs production --tag <app tag> [--emergency "<reason>"] [--today YYYY-MM-DD]
//   node deploy/release/release-gate.mjs status
//
// `check` exits 1 when the release may not go to production yet. An
// emergency (a security fix under PAT-03's targets) may skip the wait: it is
// recorded with its reason by `production --emergency`, and `check` passes
// for it. docs/operations/release-process.md is the procedure.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REGISTER = join(dirname(fileURLToPath(import.meta.url)), "register.json");
const DAY = 86_400_000;

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

function isDay(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function validateRegister(reg) {
  const errors = [];
  if (!reg || typeof reg !== "object") return ["The register is not a JSON object."];
  if (!Number.isInteger(reg.minSandboxDays) || reg.minSandboxDays < 14) errors.push("minSandboxDays must be a whole number, at least 14.");
  if (!Array.isArray(reg.releases)) return [...errors, "releases must be a list."];
  const seen = new Set();
  for (const r of reg.releases) {
    if (!r.tag) errors.push("A release has no tag.");
    if (seen.has(r.tag)) errors.push(`${r.tag} is listed twice.`);
    seen.add(r.tag);
    if (r.sandbox != null && !isDay(r.sandbox)) errors.push(`${r.tag}: sandbox is not a YYYY-MM-DD date.`);
    if (r.production != null && !isDay(r.production)) errors.push(`${r.tag}: production is not a YYYY-MM-DD date.`);
    if (r.production && !r.emergency) {
      if (!r.sandbox) errors.push(`${r.tag}: in production without a sandbox date or an emergency reason.`);
      else if (daysBetween(r.sandbox, r.production) < reg.minSandboxDays) errors.push(`${r.tag}: reached production ${daysBetween(r.sandbox, r.production)} days after the sandboxes, without an emergency reason.`);
    }
  }
  return errors;
}

/** May `tag` go to production on `today`? */
export function checkRelease(reg, tag, today) {
  const r = reg.releases.find((x) => x.tag === tag);
  if (!r) return { ok: false, message: `${tag} is not in the register: deploy it to the sandboxes first (release-gate.mjs sandbox --tag ${tag}).` };
  if (r.emergency) return { ok: true, message: `${tag} is an emergency release: ${r.emergency}` };
  if (!r.sandbox) return { ok: false, message: `${tag} has not been on the sandboxes.` };
  const days = daysBetween(r.sandbox, today);
  if (days < reg.minSandboxDays) {
    const from = new Date(Date.parse(`${r.sandbox}T00:00:00Z`) + reg.minSandboxDays * DAY).toISOString().slice(0, 10);
    return { ok: false, message: `${tag} has been on the sandboxes for ${days} days; production from ${from} (${reg.minSandboxDays} days).` };
  }
  return { ok: true, message: `${tag} has been on the sandboxes for ${days} days (at least ${reg.minSandboxDays}).` };
}

export function recordSandbox(reg, tag, today) {
  if (reg.releases.some((x) => x.tag === tag)) throw new Error(`${tag} is already in the register.`);
  return { ...reg, releases: [...reg.releases, { tag, sandbox: today, production: null }] };
}

export function recordProduction(reg, tag, today, emergency) {
  const r = reg.releases.find((x) => x.tag === tag);
  const reason = emergency?.trim();
  if (!r && !reason) throw new Error(`${tag} is not in the register.`);
  if (!reason) {
    const c = checkRelease(reg, tag, today);
    if (!c.ok) throw new Error(c.message);
  }
  const entry = { ...(r ?? { tag, sandbox: null }), production: today, ...(reason ? { emergency: reason } : {}) };
  return { ...reg, releases: r ? reg.releases.map((x) => (x.tag === tag ? entry : x)) : [...reg.releases, entry] };
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

export function main(argv, { read = () => JSON.parse(readFileSync(REGISTER, "utf8")), write = (r) => writeFileSync(REGISTER, `${JSON.stringify(r, null, 2)}\n`), log = console.log } = {}) {
  const [cmd] = argv;
  const today = arg(argv, "today") ?? new Date().toISOString().slice(0, 10);
  const tag = arg(argv, "tag");
  const reg = read();
  const errors = validateRegister(reg);
  if (errors.length) {
    for (const e of errors) log(`register: ${e}`);
    return 1;
  }
  if (cmd === "status") {
    for (const r of reg.releases) log(`${r.tag}  sandbox ${r.sandbox ?? "-"}  production ${r.production ?? "-"}${r.emergency ? `  EMERGENCY: ${r.emergency}` : ""}`);
    return 0;
  }
  if (!tag) {
    log("--tag is needed.");
    return 2;
  }
  try {
    if (cmd === "check") {
      const c = checkRelease(reg, tag, today);
      log(c.message);
      return c.ok ? 0 : 1;
    }
    if (cmd === "sandbox") write(recordSandbox(reg, tag, today));
    else if (cmd === "production") write(recordProduction(reg, tag, today, arg(argv, "emergency")));
    else {
      log(`Unknown command ${cmd}: check, sandbox, production or status.`);
      return 2;
    }
    log(`Recorded ${tag}: ${cmd} on ${today}. Commit register.json.`);
    return 0;
  } catch (err) {
    log(err.message);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
