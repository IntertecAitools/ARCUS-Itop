#!/usr/bin/env node
// PAT-10: the component version register. Reads the version of each
// platform component from where the repository pins it (Dockerfiles, the
// compose file, the Helm chart, package.json, security/versions.env), joins
// the vendor's end-of-life date from security/component-eol.json, and writes
// the register as Markdown and CSV:
//
//   node security/component-register.mjs                 # docs/operations/component-register.{md,csv}
//   node security/component-register.mjs --out DIR/name   # elsewhere (the monthly rebuild keeps a copy)
//   node security/component-register.mjs --check          # exit 1: a gated component is past end-of-life,
//                                                         #   or its pinned version left the line we track
//   node security/component-register.mjs --online         # also compare our dates with endoflife.date
//
// Status: supported; ending (end-of-life within 180 days: plan the upgrade);
// end-of-life; review (the pinned version is not the line in the EOL file);
// no date (the vendor publishes none: see the note).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const match = (text, re) => re.exec(text)?.[1];

/** Where each component's version is pinned, and how to read it. */
export const SOURCES = {
  nodejs: { file: "backend/Dockerfile", read: (t) => match(t, /ARG NODE_IMAGE=node:([\d.]+)-/) },
  alpine: { file: "backend/Dockerfile", read: (t) => match(t, /ARG NODE_IMAGE=node:[\d.]+-alpine([\d.]+)/) },
  nginx: { file: "frontend/Dockerfile", read: (t) => match(t, /ARG NGINX_IMAGE=nginx:([\d.]+)-/) },
  php: { file: "docker/itop-prod/Dockerfile", read: (t) => match(t, /ARG PHP_IMAGE=php:([\d.]+)-/) },
  mysql: { file: "docker/docker-compose.prod.yml", read: (t) => match(t, /MYSQL_IMAGE:-mysql:([\d.]+)/) },
  itop: { file: "iTop/core/config.class.inc.php", read: (t) => match(t, /define\('ITOP_VERSION', '([\d.]+)/) },
  ubuntu: { file: "deploy/aws/terraform/server.tf", read: (t) => match(t, /ubuntu\/server\/([\d.]+)\//) },
  kubernetes: { file: "docs/deployment/platform-matrix.md", read: (t) => match(t, /\| ([\d.]+) \(previous\)/) },
  fastify: { file: "backend/package.json", read: (t) => match(JSON.parse(t).dependencies?.fastify ?? "", /([\d.]+)/) },
  react: { file: "frontend/package.json", read: (t) => match(JSON.parse(t).dependencies?.react ?? "", /([\d.]+)/) },
  helm: { file: ".github/workflows/ci.yml", read: (t) => match(t, /setup-helm@v\d+\s+with:\s+version: v([\d.]+)/) },
  trivy: { file: "security/versions.env", read: (t) => match(t, /^TRIVY_VERSION=([\d.]+)/m) },
  cosign: { file: "security/versions.env", read: (t) => match(t, /^COSIGN_VERSION=([\d.]+)/m) },
};

const DAY = 86_400_000;
const inLine = (version, line) => version === line || version.startsWith(`${line}.`);

/** One register row per component in the EOL file. */
export function buildRegister(eolFile, today, readFile = read) {
  return eolFile.components.map((c) => {
    const src = SOURCES[c.id];
    let version = null;
    try {
      version = src ? (src.read(readFile(src.file)) ?? null) : null;
    } catch {
      version = null;
    }
    let status;
    let daysLeft = null;
    if (!version || !inLine(version, c.line)) status = "review";
    else if (!c.eol) status = "no date";
    else {
      daysLeft = Math.floor((Date.parse(`${c.eol}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
      status = daysLeft < 0 ? "end-of-life" : daysLeft <= 180 ? "ending" : "supported";
    }
    return {
      id: c.id,
      component: c.name,
      vendor: c.vendor,
      version: version ?? "not found",
      line: c.line,
      eol: c.eol ? `${c.eol}${c.approximate ? " (approx.)" : ""}` : "none published",
      daysLeft,
      status,
      gate: c.gate === true,
      pinnedIn: src?.file ?? "",
      note: c.note ?? "",
      source: c.source,
    };
  });
}

/** What --check refuses: gated components past end-of-life or off their tracked line. */
export const problems = (rows) => rows.filter((r) => r.gate && (r.status === "end-of-life" || r.status === "review"));

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function toCsv(rows) {
  const cols = ["component", "vendor", "version", "line", "eol", "daysLeft", "status", "gate", "pinnedIn", "note", "source"];
  return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c] ?? "")).join(","))].join("\n") + "\n";
}

export function toMarkdown(rows, meta) {
  const icon = { supported: "✅", ending: "⚠️", "end-of-life": "❌", review: "🔎", "no date": "—" };
  return [
    "# Component version register (PAT-10)",
    "",
    `Generated ${meta.today} by \`node security/component-register.mjs\` from the versions pinned in the repository and the vendor dates in \`security/component-eol.json\` (reviewed ${meta.reviewed}). Do not edit by hand: change the pin or the EOL file and run it again. The monthly image rebuild keeps a dated copy with its record; \`--check\` runs in CI.`,
    "",
    "Status: **supported**; **ending** = end-of-life within 180 days, plan the upgrade (SUP-12 §5, PAT-02); **end-of-life**; **review** = the pinned version left the tracked line, update the EOL file; **no date** = the vendor publishes none (see the note). *Gate*: a gated component past end-of-life fails CI.",
    "",
    "| Component | Vendor | Version | Line | Vendor end-of-life | Days left | Status | Gate | Pinned in | Note |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.component} | ${r.vendor} | ${r.version} | ${r.line} | [${r.eol}](${r.source}) | ${r.daysLeft ?? ""} | ${icon[r.status] ?? ""} ${r.status} | ${r.gate ? "yes" : ""} | \`${r.pinnedIn}\` | ${r.note} |`,
    ),
    "",
  ].join("\n");
}

/** endoflife.date's date for our line, where it has one. */
async function onlineEol(product, line, doFetch = fetch) {
  const res = await doFetch(`https://endoflife.date/api/${product}/${line}.json`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return undefined;
  const body = await res.json();
  return typeof body.eol === "string" ? body.eol : body.eol === false ? "none" : undefined;
}

async function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const today = arg("--today") ?? new Date().toISOString().slice(0, 10);
  const eolFile = JSON.parse(read("security/component-eol.json"));
  const rows = buildRegister(eolFile, today);
  const out = resolve(ROOT, arg("--out") ?? "docs/operations/component-register");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.md`, toMarkdown(rows, { today, reviewed: eolFile.reviewed }));
  writeFileSync(`${out}.csv`, toCsv(rows));
  for (const r of rows) console.log(`${r.status.padEnd(12)} ${r.id.padEnd(11)} ${r.version.padEnd(10)} eol ${r.eol}`);
  console.log(`Written ${out}.md and ${out}.csv`);

  if (argv.includes("--online")) {
    for (const c of eolFile.components.filter((x) => x.endoflife)) {
      try {
        const theirs = await onlineEol(c.endoflife, c.line);
        if (theirs && theirs !== "none" && theirs !== c.eol) console.log(`::warning::${c.id} ${c.line}: endoflife.date says ${theirs}, our file says ${c.eol}. Check the vendor's page and update security/component-eol.json.`);
      } catch (err) {
        console.log(`${c.id}: endoflife.date not reached (${err.message})`);
      }
    }
  }
  if (argv.includes("--check")) {
    const bad = problems(rows);
    for (const r of rows.filter((x) => x.status === "ending" || (!x.gate && x.status === "end-of-life"))) {
      console.log(`::warning::${r.component} ${r.version}: ${r.status} (${r.eol}).`);
    }
    for (const r of bad) console.log(`::error::${r.component} ${r.version}: ${r.status} (tracked line ${r.line}, end-of-life ${r.eol}).`);
    if (bad.length) process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
