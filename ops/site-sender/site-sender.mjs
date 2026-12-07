#!/usr/bin/env node
// OPS-09: the deployed-site sender. Runs at a customer's installation every
// 5 minutes (cron, or the chart's CronJob) and sends the installation's
// health, backup and capacity signals to Intertec's operations centre, signed
// with the site's shared key. No personal data and no ticket content: only
// the figures listed below. `--print` shows exactly what would be sent.
//
// Signals:
//   health     the application server (/health), the engine behind it
//              (/health/upstream), the last 5 minutes' errors and p95 (/health/slo)
//   backup     age in hours of the newest complete backup (BACKUP_DIR), if mounted
//   capacity   disk use per path (CAPACITY_PATHS), memory, load per CPU
// Overall status: critical (application or engine down, no complete backup
// for 26 h, a disk 90 % full), warning (a disk 80 % full, memory 90 % used,
// 1 % or more of the last 5 minutes' requests failed), else ok (THRESHOLDS).
//
// Settings (environment, or /etc/arcus-site-sender.env with key=value lines):
//   SITE_ID              the installation's name at Intertec (required)
//   SITE_SENDER_URL      the operations centre's intake (https://, required unless --print)
//   SITE_SENDER_KEY      the shared HMAC key Intertec issued for this site (required unless --print)
//   ARCUS_URL            the application server's own address, default http://localhost:4000
//                        (its health routes are not published on the internet)
//   BACKUP_DIR           backup folders (20*Z with the three files), optional
//   CAPACITY_PATHS       comma-separated paths to measure, default /
//   SPOOL_DIR            where unsent reports wait (default /var/spool/arcus-site-sender)
//   SITE_SENDER_ENABLED  off: do nothing (the customer can stop it at any time)
//
//   node site-sender.mjs           collect and send (and resend spooled reports)
//   node site-sender.mjs --print   collect and print; send nothing
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { cpus, freemem, loadavg, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const THRESHOLDS = { backupHours: 26, diskWarn: 80, diskCritical: 90, memoryWarn: 90, sloErrorWarn: 1 };
const SPOOL_MAX = 288; // a day of 5-minute reports

export function loadSettings(env = process.env, file = "/etc/arcus-site-sender.env") {
  const fromFile = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith("#")) fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
  const get = (k, d = "") => env[k] ?? fromFile[k] ?? d;
  return {
    siteId: get("SITE_ID"),
    url: get("SITE_SENDER_URL"),
    key: get("SITE_SENDER_KEY"),
    // The BFF's own port inside the server (not published on the internet).
    arcusUrl: get("ARCUS_URL", "http://localhost:4000").replace(/\/+$/, ""),
    backupDir: get("BACKUP_DIR"),
    capacityPaths: get("CAPACITY_PATHS", "/").split(",").map((s) => s.trim()).filter(Boolean),
    spoolDir: get("SPOOL_DIR", "/var/spool/arcus-site-sender"),
    enabled: get("SITE_SENDER_ENABLED", "on") !== "off",
  };
}

async function probe(url, doFetch) {
  const started = Date.now();
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ms: Date.now() - started, body };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - started, body: {} };
  }
}

/** Newest complete backup folder (20261103T020000Z with all three files), age in hours. */
export function backupAgeHours(dir, now = Date.now()) {
  if (!dir || !existsSync(dir)) return null;
  const names = readdirSync(dir).filter((n) => /^20\d{6}T\d{6}Z$/.test(n)).sort().reverse();
  for (const n of names) {
    const files = ["itop.sql.gz", "arcus_bff.sql.gz", "itop-files.tar.gz"].map((f) => join(dir, n, f));
    if (files.every((f) => existsSync(f) && statSync(f).size > 0)) {
      const t = Date.UTC(+n.slice(0, 4), +n.slice(4, 6) - 1, +n.slice(6, 8), +n.slice(9, 11), +n.slice(11, 13), +n.slice(13, 15));
      return Math.round(((now - t) / 3_600_000) * 10) / 10;
    }
  }
  return Infinity;
}

export function diskUse(path) {
  try {
    const s = statfsSync(path);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { path, usedPercent: total ? Math.round(((total - free) / total) * 1000) / 10 : 0, freeGb: Math.round((free / 1024 ** 3) * 10) / 10 };
  } catch {
    return { path, usedPercent: null, freeGb: null };
  }
}

/** Collects every signal and the overall status. */
export async function collect(settings, deps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now();
  const [app, engine, slo] = await Promise.all([
    probe(`${settings.arcusUrl}/health`, doFetch),
    probe(`${settings.arcusUrl}/health/upstream`, doFetch),
    probe(`${settings.arcusUrl}/health/slo?minutes=5`, doFetch),
  ]);
  const backup = deps.backupAgeHours !== undefined ? deps.backupAgeHours : backupAgeHours(settings.backupDir, now);
  const disks = (deps.disks ?? settings.capacityPaths.map(diskUse));
  const mem = deps.memory ?? { usedPercent: Math.round((1 - freemem() / totalmem()) * 1000) / 10 };
  const load = deps.load ?? Math.round((loadavg()[0] / Math.max(1, cpus().length)) * 100) / 100;

  const num = (v) => (typeof v === "number" ? v : null);
  const requests = num(slo.body?.requests);
  const errors5xx = num(slo.body?.errors5xx);
  const p95 = num(slo.body?.p95Ms);

  const problems = [];
  const crit = (m) => problems.push({ level: "critical", message: m });
  const warn = (m) => problems.push({ level: "warning", message: m });
  if (!app.ok) crit(`Application server not answering (${app.status || "no answer"}).`);
  if (app.ok && !engine.ok) crit(`Engine not reachable from the application server (${engine.body?.status ?? engine.status}).`);
  if (backup === Infinity) crit("No complete backup found.");
  else if (backup !== null && backup > THRESHOLDS.backupHours) crit(`Newest complete backup is ${backup} h old.`);
  for (const d of disks) {
    if (d.usedPercent === null) continue;
    if (d.usedPercent >= THRESHOLDS.diskCritical) crit(`Disk ${d.path} ${d.usedPercent} % full.`);
    else if (d.usedPercent >= THRESHOLDS.diskWarn) warn(`Disk ${d.path} ${d.usedPercent} % full.`);
  }
  if (mem.usedPercent >= THRESHOLDS.memoryWarn) warn(`Memory ${mem.usedPercent} % used.`);
  if (requests && errors5xx !== null && (errors5xx / requests) * 100 >= THRESHOLDS.sloErrorWarn) warn(`${errors5xx} of ${requests} requests failed in the last 5 minutes.`);

  return {
    schema: 1,
    site: settings.siteId,
    sentAt: new Date(now).toISOString(),
    status: problems.some((p) => p.level === "critical") ? "critical" : problems.length ? "warning" : "ok",
    problems,
    signals: {
      health: {
        app: { ok: app.ok, status: app.status, ms: app.ms, uptimeSeconds: app.body?.uptimeSeconds ?? null },
        engine: { ok: engine.ok, status: engine.body?.status ?? engine.status, ms: engine.body?.latencyMs ?? engine.ms },
        slo: { requests, errors5xx, p95Ms: p95 },
      },
      backup: { ageHours: backup === Infinity ? null : backup, found: backup !== Infinity && backup !== null, checked: backup !== null },
      capacity: { disks, memoryUsedPercent: mem.usedPercent, loadPerCpu: load },
    },
  };
}

/** The headers that prove a report came from the site and is fresh. */
export function sign(body, key, timestamp = Math.floor(Date.now() / 1000)) {
  const mac = createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex");
  return { "x-arcus-site-timestamp": String(timestamp), "x-arcus-site-signature": `sha256=${mac}` };
}

async function post(settings, body, doFetch) {
  const res = await doFetch(settings.url, {
    method: "POST",
    headers: { "content-type": "application/json", ...sign(body, settings.key) },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`operations centre answered ${res.status}`);
}

/** Sends the report and anything spooled; spools what could not be sent. */
export async function send(settings, report, deps = {}) {
  const doFetch = deps.fetch ?? fetch;
  mkdirSync(settings.spoolDir, { recursive: true });
  const spooled = readdirSync(settings.spoolDir).filter((f) => f.endsWith(".json")).sort();
  let sent = 0;
  for (const f of spooled) {
    const p = join(settings.spoolDir, f);
    try {
      await post(settings, readFileSync(p, "utf8"), doFetch);
      rmSync(p);
      sent += 1;
    } catch {
      break; // still away: keep the rest in order
    }
  }
  const body = JSON.stringify(report);
  try {
    await post(settings, body, doFetch);
    return { sent: sent + 1, spooled: readdirSync(settings.spoolDir).length };
  } catch (err) {
    writeFileSync(join(settings.spoolDir, `${report.sentAt.replace(/[:.]/g, "-")}.json`), body);
    const all = readdirSync(settings.spoolDir).filter((f) => f.endsWith(".json")).sort();
    for (const old of all.slice(0, Math.max(0, all.length - SPOOL_MAX))) rmSync(join(settings.spoolDir, old));
    return { sent, spooled: Math.min(all.length, SPOOL_MAX), error: err.message };
  }
}

async function main(argv) {
  const settings = loadSettings();
  if (!settings.enabled) return console.log("site sender is off (SITE_SENDER_ENABLED=off)");
  if (!settings.siteId) throw new Error("SITE_ID is required.");
  const report = await collect(settings);
  if (argv.includes("--print")) return console.log(JSON.stringify(report, null, 2));
  if (!/^https:\/\//.test(settings.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(settings.url)) throw new Error("SITE_SENDER_URL must be an https:// address.");
  if (!settings.key) throw new Error("SITE_SENDER_KEY is required.");
  const out = await send(settings, report);
  console.log(`${report.status}: sent ${out.sent}, waiting ${out.spooled}${out.error ? ` (${out.error})` : ""}`);
  if (out.error) process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
