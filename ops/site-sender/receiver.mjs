#!/usr/bin/env node
// OPS-09: the operations centre's intake for site reports (the other end of
// site-sender.mjs). Checks each report's signature against the site's key and
// its timestamp (at most 5 minutes old, never reused), keeps every report as
// one JSON line per site and day, and turns a site's problems into events on
// our own service desk's event intake (/api/events/ingest, ARC-17), where
// they become incidents for the operations team. A site that stops reporting
// is raised too ("silent site", after 15 minutes).
//
// Settings:
//   SITE_KEYS_FILE    JSON { "<site id>": "<key>", ... } (one key per site, issued at onboarding)
//   REPORTS_DIR       where reports are kept (default ./site-reports)
//   EVENTS_URL        our desk's event intake, e.g. https://desk.example/api/events/ingest (optional)
//   EVENTS_TOKEN      its token
//   PORT              default 8099
//
//   node receiver.mjs
import { createHmac, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_SKEW_S = 300;
export const SILENT_AFTER_MS = 15 * 60_000;

/** Is the report signed by `key`, and fresh? */
export function verify(body, headers, key, nowS = Math.floor(Date.now() / 1000)) {
  const ts = Number(headers["x-arcus-site-timestamp"]);
  const given = String(headers["x-arcus-site-signature"] ?? "").replace(/^sha256=/, "");
  if (!Number.isInteger(ts) || Math.abs(nowS - ts) > MAX_SKEW_S) return { ok: false, reason: "stale or missing timestamp" };
  const want = createHmac("sha256", key).update(`${ts}.${body}`).digest("hex");
  const a = Buffer.from(given, "hex");
  const b = Buffer.from(want, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad signature" };
  return { ok: true, ts };
}

/** The events a report raises on the desk: one per problem, keyed so repeats group. */
export function eventsFor(report) {
  return (report.problems ?? []).map((p) => ({
    source: "site-monitor",
    resource: report.site,
    severity: p.level === "critical" ? "critical" : "warning",
    title: `${report.site}: ${p.message}`.slice(0, 255),
    key: `site:${report.site}:${p.message.replace(/[\d.]+/g, "#")}`,
    occurredAt: report.sentAt,
  }));
}

export function createReceiver(options) {
  const keys = options.keys;
  const seen = new Map(); // site -> last timestamp (replays refused)
  const lastHeard = new Map(); // site -> ms
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? (() => Date.now());
  mkdirSync(options.reportsDir, { recursive: true });

  const raise = async (events) => {
    if (!options.eventsUrl || events.length === 0) return;
    await doFetch(options.eventsUrl, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.eventsToken}` },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  };

  const handle = async (body, headers) => {
    let report;
    try {
      report = JSON.parse(body);
    } catch {
      return { status: 400, message: "not JSON" };
    }
    const key = typeof report.site === "string" ? keys[report.site] : undefined;
    if (!key) return { status: 401, message: "unknown site" };
    const check = verify(body, headers, key, Math.floor(now() / 1000));
    if (!check.ok) return { status: 401, message: check.reason };
    if ((seen.get(report.site) ?? -1) >= check.ts) return { status: 409, message: "replayed" };
    seen.set(report.site, check.ts);
    lastHeard.set(report.site, now());
    const day = new Date(now()).toISOString().slice(0, 10);
    appendFileSync(join(options.reportsDir, `${report.site.replace(/[^\w.-]/g, "_")}-${day}.jsonl`), JSON.stringify({ receivedAt: new Date(now()).toISOString(), ...report }) + "\n");
    await raise(eventsFor(report));
    return { status: 202, message: "accepted" };
  };

  /** Sites not heard from for 15 minutes (or ever, after start): raised as critical. */
  const silent = async () => {
    const t = now();
    const quiet = Object.keys(keys).filter((s) => t - (lastHeard.get(s) ?? options.startedAt ?? t) > SILENT_AFTER_MS);
    await raise(quiet.map((s) => ({ source: "site-monitor", resource: s, severity: "critical", title: `${s}: no report for 15 minutes`, key: `site:${s}:silent` })));
    return quiet;
  };

  const server = createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 256 * 1024) req.destroy();
    });
    req.on("end", () => {
      handle(body, req.headers).then((r) => res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify({ message: r.message })));
    });
  });
  return { server, handle, silent };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const keys = JSON.parse(readFileSync(process.env.SITE_KEYS_FILE ?? "site-keys.json", "utf8"));
  const r = createReceiver({
    keys,
    reportsDir: process.env.REPORTS_DIR ?? "site-reports",
    eventsUrl: process.env.EVENTS_URL,
    eventsToken: process.env.EVENTS_TOKEN,
    startedAt: Date.now(),
  });
  const port = Number(process.env.PORT ?? 8099);
  r.server.listen(port, () => console.log(`site report intake on :${port} for ${Object.keys(keys).length} sites`));
  setInterval(() => void r.silent().then((q) => q.length && console.log(`silent: ${q.join(", ")}`)), 60_000).unref();
}
