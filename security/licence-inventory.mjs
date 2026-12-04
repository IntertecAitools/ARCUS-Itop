#!/usr/bin/env node
// CMP-09: open-source licence inventory of everything Arcus ships.
//
// Reads only files already in the repository (no network, no installs):
//   - backend/package-lock.json, frontend/package-lock.json   (npm; "dev" = build-time only)
//   - iTop/package-lock.json                                  (the ITSM engine's bundled JS libraries)
//   - iTop/**/composer.lock                                   (the ITSM engine's PHP libraries)
//   - the base images named in the Dockerfiles and the production compose file
//
// Writes, under docs/policies/cmp-09/ (or the folder given as the first argument):
//   licence-inventory.csv   one row per component
//   licence-summary.json    counts per licence and per risk class, plus the flagged rows
//
// Usage: node security/licence-inventory.mjs [outDir]

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, "docs/policies/cmp-09");

/** Risk class of an SPDX expression. "OR" picks the most permissive choice; "AND" the least. */
function classify(expr) {
  const e = String(expr ?? "").trim();
  if (!e || /^(UNKNOWN|UNLICENSED|SEE LICENSE|NOASSERTION)/i.test(e)) return "unknown";
  const rank = { permissive: 0, "weak-copyleft": 1, "strong-copyleft": 2, "network-copyleft": 3, unknown: 4 };
  const one = (id) => {
    const s = id.replace(/[()]/g, "").trim();
    if (/^AGPL/i.test(s)) return "network-copyleft";
    if (/^(GPL|EUPL|OSL|SSPL)/i.test(s)) return "strong-copyleft";
    if (/^(LGPL|MPL|EPL|CDDL|CPL|CC-BY-SA)/i.test(s)) return "weak-copyleft";
    if (/^(MIT|ISC|BSD|Apache|0BSD|Unlicense|CC0|CC-BY-[0-9]|Zlib|Python|PSF|BlueOak|WTFPL|Artistic|PHP|X11|Hippocratic|MIT-0|BSL-1\.0|Ruby|OFL)/i.test(s))
      return "permissive";
    return "unknown";
  };
  const orParts = e.split(/\s+OR\s+/i);
  const best = orParts
    .map((part) => part.split(/\s+AND\s+/i).map(one).reduce((a, b) => (rank[a] >= rank[b] ? a : b)))
    .reduce((a, b) => (rank[a] <= rank[b] ? a : b));
  return best;
}

// Packages whose metadata does not state a usable licence, read by hand from
// their LICENSE file. Re-check when the version changes.
const OVERRIDES = {
  // LICENSE.md: builder samples MIT; CKEditor 5 itself is GPL-2.0-or-later or
  // a commercial licence from CKSource. Treated as GPL until Legal confirms.
  "ckeditor5-itop-build": "GPL-2.0-or-later (CKEditor 5; verify)",
};

const rows = [];
const add = (r) => rows.push({ ...r, risk: classify(r.licence) });

function npmLock(file, source, shippedNote) {
  const lock = JSON.parse(readFileSync(join(ROOT, file), "utf8"));
  for (const [path, p] of Object.entries(lock.packages ?? {})) {
    if (!path) continue;
    const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    // Some lock files (the engine's) carry no licence field: read the package
    // itself when it is checked in next to the lock file.
    let licence = p.license;
    const pkg = join(ROOT, dirname(file), path, "package.json");
    if (!licence && existsSync(pkg)) {
      const meta = JSON.parse(readFileSync(pkg, "utf8"));
      licence = typeof meta.license === "string" ? meta.license : meta.license?.type ?? meta.licenses?.map((l) => l.type ?? l).join(" OR ");
    }
    licence = OVERRIDES[name] ?? licence;
    // In the lock file but not in the checked-in tree: not shipped.
    const absent = !p.license && !existsSync(dirname(pkg));
    add({
      source,
      ecosystem: "npm",
      name,
      version: p.version ?? "",
      licence: licence ?? "UNKNOWN",
      shipped: p.dev ? "no (build/test only)" : absent ? "no (in the lock file only, not in the tree)" : shippedNote,
    });
  }
}

function composerLocks(dir) {
  const found = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      if (entry === "node_modules" || entry === "vendor" || entry === ".git") continue;
      const full = join(d, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (entry === "composer.lock") found.push(full);
    }
  };
  walk(join(ROOT, dir));
  for (const file of found) {
    const lock = JSON.parse(readFileSync(file, "utf8"));
    const rel = relative(ROOT, file).replace(/\\/g, "/");
    for (const [list, shipped] of [
      ["packages", "yes (in the engine image)"],
      ["packages-dev", "no (build/test only)"],
    ]) {
      for (const p of lock[list] ?? []) {
        add({
          source: rel,
          ecosystem: "composer",
          name: p.name,
          version: p.version ?? "",
          licence: (p.license ?? []).join(" OR ") || "UNKNOWN",
          shipped,
        });
      }
    }
  }
}

// The images we build FROM, and the database image the compose file runs.
// Licences of the image's own main software; each image also contains OS
// packages (Alpine/Debian) under their own licences, listed by the image SBOM
// (security/scan-image.sh), not here.
function images() {
  const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
  const known = {
    node: ["MIT (Node.js); Alpine packages mixed, incl. GPL-2.0 busybox/musl MIT", "permissive"],
    nginx: ["BSD-2-Clause (nginx); Alpine packages mixed", "permissive"],
    php: ["PHP-3.01 (PHP), Apache-2.0 (httpd); Debian packages mixed, incl. GPL", "permissive"],
    mysql: ["GPL-2.0-only (MySQL Community Server, with the Universal FOSS Exception)", "strong-copyleft"],
  };
  const seen = new Set();
  const pick = (ref, where) => {
    if (seen.has(ref)) return;
    seen.add(ref);
    const base = ref.replace(/^.*\//, "").split(":")[0];
    const [licence, risk] = known[base] ?? ["UNKNOWN", "unknown"];
    rows.push({ source: where, ecosystem: "docker", name: ref.split(":")[0], version: ref.split(":")[1] ?? "", licence, shipped: base === "mysql" ? "yes (run by the compose file, not rebuilt)" : "yes (base image)", risk });
  };
  for (const f of ["backend/Dockerfile", "frontend/Dockerfile", "docker/itop-prod/Dockerfile"]) {
    for (const m of read(f).matchAll(/^ARG \w+_IMAGE=(\S+)/gm)) pick(m[1], f);
  }
  for (const m of read("docker/docker-compose.prod.yml").matchAll(/MYSQL_IMAGE:-([^}]+)\}/g)) pick(m[1], "docker/docker-compose.prod.yml");
}

npmLock("backend/package-lock.json", "backend", "yes (in the BFF image)");
npmLock("frontend/package-lock.json", "frontend", "yes (bundled into the web app, if imported)");
npmLock("iTop/package-lock.json", "iTop (engine JS)", "yes (in the engine image)");
composerLocks("iTop");
images();
// The engine itself, and our own extensions to it.
rows.push({ source: "iTop/", ecosystem: "vendored", name: "ITSM engine (Combodo iTop)", version: "3.4.0", licence: "AGPL-3.0-or-later", shipped: "yes (engine image)", risk: "network-copyleft" });
rows.push({ source: "itop-extensions/arcus-*", ecosystem: "own", name: "arcus engine extensions (4)", version: "", licence: "(ours; installed into the AGPL engine, see CMP-09)", shipped: "yes (engine image)", risk: "network-copyleft" });
for (const ext of ["approval-base", "combodo-approval-extended", "combodo-coverage-windows-computation", "combodo-sla-computation", "itop-approval-portal"]) {
  rows.push({ source: `itop-extensions/${ext}`, ecosystem: "vendored", name: `${ext} (Combodo engine extension)`, version: "", licence: "AGPL-3.0", shipped: "yes (engine image)", risk: "network-copyleft" });
}

// De-duplicate identical (ecosystem, name, version, licence, shipped) rows from several lock files.
const key = (r) => [r.ecosystem, r.name, r.version, r.licence, r.shipped, r.source.split("/")[0]].join("|");
const unique = [...new Map(rows.map((r) => [key(r), r])).values()].sort(
  (a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name),
);

mkdirSync(OUT, { recursive: true });
const cols = ["source", "ecosystem", "name", "version", "licence", "risk", "shipped"];
const csv = [cols.join(","), ...unique.map((r) => cols.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
writeFileSync(join(OUT, "licence-inventory.csv"), csv + "\n");

const count = (list, f) => Object.fromEntries(Object.entries(list.reduce((m, r) => ((m[f(r)] = (m[f(r)] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]));
const shipped = unique.filter((r) => r.shipped.startsWith("yes"));
const summary = {
  generated: new Date().toISOString().slice(0, 10),
  components: unique.length,
  shipped: shipped.length,
  byRiskShipped: count(shipped, (r) => r.risk),
  byLicenceShipped: count(shipped, (r) => r.licence),
  flaggedShipped: shipped.filter((r) => r.risk !== "permissive").map(({ source, name, version, licence, risk }) => ({ source, name, version, licence, risk })),
};
writeFileSync(join(OUT, "licence-summary.json"), JSON.stringify(summary, null, 2) + "\n");

console.log(`components: ${summary.components}, shipped: ${summary.shipped}`);
console.log("shipped by risk:", summary.byRiskShipped);
console.log(`flagged (shipped, not permissive): ${summary.flaggedShipped.length}`);
for (const f of summary.flaggedShipped) console.log(`  [${f.risk}] ${f.source} ${f.name}@${f.version} ${f.licence}`);
console.log(`written: ${relative(ROOT, OUT)}/licence-inventory.csv, licence-summary.json`);
