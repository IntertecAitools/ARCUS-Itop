#!/usr/bin/env node
/**
 * Event ingestion load test (ARC-17 / PRF-08): an alert storm against
 * POST /api/events/ingest while agents work, to show
 *   1. how many events a second the BFF accepts (and when it pushes back
 *      with 429), per tier;
 *   2. how many a second the worker turns into incidents, and how far
 *      time-based correlation folds them (events per incident);
 *   3. that agents' screens do not slow down while it happens: an agent
 *      probe times a list read every second, before, during and after.
 *
 *   # Stand-in stack started here (engine cores per tier):
 *   node scripts/load/events-load.mjs --tier small --rate 200 --duration 2m --faults 50 \
 *     --out ../docs/performance-data/<date>-events-small
 *   # An existing BFF (staging) with EVENTS_TOKEN set:
 *   EVENTS_TOKEN=... LOAD_PASSWORD=... node scripts/load/events-load.mjs --bff http://staging:4000 --rate 200 …
 *
 * --rate     events a second offered, in batches of --batch (default 50)
 * --faults   distinct faults (correlation keys) the storm is made of
 * --baseline seconds of agent probing before and after the storm (default 30)
 *
 * NEVER against production: it creates incidents.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { startStack } from './stack.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const durMs = (s) => Number(/^(\d+)/.exec(s)[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[/[smh]$/.exec(s)?.[0] ?? 's'];

const TIER_CORES = { small: 4, medium: 8, large: 16 };
const TIER = arg('tier', 'small');
const CORES = Number(arg('cores', TIER_CORES[TIER] ?? 4));
const RATE = Number(arg('rate', '200'));
const BATCH = Number(arg('batch', '50'));
const DURATION = durMs(arg('duration', '2m'));
const FAULTS = Number(arg('faults', '50'));
const BASELINE = durMs(arg('baseline', '30s'));
const OUT = arg('out', `events-${TIER}`);
const EXTERNAL = arg('bff', '');
const TOKEN = process.env.EVENTS_TOKEN ?? 'stand-in-events-token-0123456789';
const BACKGROUND_CAP = arg('background-cap', '2');
const QUEUE_MAX = arg('queue-max', '50000');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)]) : NaN;
};

async function signIn(bff) {
  const r = await fetch(`${bff}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: 'perf.agent001', password: process.env.LOAD_PASSWORD ?? 'stand-in' }),
  });
  if (!r.ok) throw new Error(`sign-in: HTTP ${r.status}`);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const stack = EXTERNAL
    ? { bff: EXTERNAL.replace(/\/+$/, ''), stop: async () => {} }
    : await startStack({
        cores: CORES,
        serviceMs: 70,
        bffPort: 4840,
        enginePort: 8229,
        quiet: true,
        env: {
          EVENTS_TOKEN: TOKEN,
          EVENTS_INTERVAL_MS: '500',
          EVENTS_BATCH: arg('worker-batch', '500'),
          EVENTS_WORKER_CONCURRENCY: BACKGROUND_CAP,
          EVENTS_QUEUE_MAX: QUEUE_MAX,
          ITOP_MAX_CONCURRENCY: String(CORES * 2),
          ITOP_BACKGROUND_MAX_CONCURRENCY: BACKGROUND_CAP,
        },
      });
  console.log(`Events load, tier ${TIER}: ${EXTERNAL ? stack.bff : `stand-in engine ${CORES} cores × 70 ms, background lane cap ${BACKGROUND_CAP}`}; ${RATE} events/s for ${DURATION / 1000} s over ${FAULTS} faults.`);
  const cookie = await signIn(stack.bff);

  // ---- the agent probe: one list read a second, all the way through ----
  const probe = [];
  let probing = true;
  const startedAt = Date.now();
  const stormFrom = startedAt + BASELINE;
  const stormTo = stormFrom + DURATION;
  const probeLoop = (async () => {
    while (probing) {
      const t0 = performance.now();
      const at = Date.now();
      let status = 0;
      try {
        const r = await fetch(`${stack.bff}/api/objects/UserRequest?limit=25`, { headers: { cookie }, signal: AbortSignal.timeout(30_000) });
        await r.arrayBuffer();
        status = r.status;
      } catch {
        status = 0;
      }
      probe.push({ at, ms: performance.now() - t0, status, phase: at < stormFrom ? 'before' : at < stormTo ? 'during' : 'after' });
      await sleep(1000);
    }
  })();

  // ---- the lanes / queue sampler ----
  const queue = [];
  const sampleLoop = (async () => {
    while (probing) {
      try {
        const l = await (await fetch(`${stack.bff}/health/lanes`)).json();
        queue.push({ t: (Date.now() - startedAt) / 1000, depth: l.events?.depth ?? NaN, created: l.events?.totals?.created ?? 0, appended: l.events?.totals?.appended ?? 0, incidents: l.events?.totals?.incidents ?? 0, entries: l.events?.totals?.entries ?? 0, accepted: l.events?.totals?.accepted ?? 0, refused: l.events?.totals?.refused ?? 0, interactiveQueued: l.lanes?.interactive?.queued ?? 0, backgroundActive: l.lanes?.background?.active ?? 0 });
      } catch {
        /* skip */
      }
      await sleep(2000);
    }
  })();

  await sleep(BASELINE);

  // ---- the storm ----
  const ingest = { sent: 0, accepted: 0, refused: 0, errors: 0, ms: [] };
  const batchesPerSecond = RATE / BATCH;
  const inflight = new Set();
  let seq = 0;
  while (Date.now() < stormTo) {
    const tick = Date.now();
    for (let b = 0; b < batchesPerSecond; b++) {
      const events = Array.from({ length: BATCH }, () => {
        const f = seq++ % FAULTS;
        return { source: 'loadgen', resource: `host-${f}`, title: `Check ${f} failing (${seq % 100} %)`, severity: f % 10 === 0 ? 'critical' : 'warning', message: `synthetic event ${seq}` };
      });
      ingest.sent += events.length;
      const t0 = performance.now();
      const p = fetch(`${stack.bff}/api/events/ingest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ events }),
        signal: AbortSignal.timeout(30_000),
      })
        .then(async (r) => {
          await r.arrayBuffer();
          ingest.ms.push(performance.now() - t0);
          if (r.status === 202) ingest.accepted += events.length;
          else if (r.status === 429) ingest.refused += events.length;
          else ingest.errors += events.length;
        })
        .catch(() => (ingest.errors += events.length))
        .finally(() => inflight.delete(p));
      inflight.add(p);
    }
    await sleep(Math.max(0, 1000 - (Date.now() - tick)));
  }
  await Promise.all(inflight);
  const stormSeconds = DURATION / 1000;

  // ---- drain: wait until the queue is empty (or 5 more minutes), then probe "after" ----
  const drainUntil = Date.now() + 300_000;
  let drainedAt = NaN;
  while (Date.now() < drainUntil) {
    const last = queue.at(-1);
    if (last && last.depth === 0 && Date.now() > stormTo + 2_000) {
      drainedAt = Date.now();
      break;
    }
    await sleep(1000);
  }
  await sleep(BASELINE);
  probing = false;
  await Promise.all([probeLoop, sampleLoop]);
  const final = queue.at(-1) ?? {};
  await stack.stop();

  // ---- report ----
  const phase = (p) => probe.filter((x) => x.phase === p);
  const probeRow = (p) => {
    const xs = phase(p);
    return { phase: p, n: xs.length, p50: pct(xs.map((x) => x.ms), 50), p95: pct(xs.map((x) => x.ms), 95), errors: xs.filter((x) => x.status !== 200).length };
  };
  const rows = ['before', 'during', 'after'].map(probeRow);
  const processed = (final.created ?? 0) + (final.appended ?? 0);
  const drainSeconds = Number.isNaN(drainedAt) ? NaN : (drainedAt - stormFrom) / 1000;
  const result = {
    tier: TIER,
    engine: EXTERNAL ? 'existing stack' : `stand-in ${CORES} cores x 70 ms`,
    offeredPerSecond: RATE,
    acceptedPerSecond: Number((ingest.accepted / stormSeconds).toFixed(1)),
    refused429: ingest.refused,
    ingestErrors: ingest.errors,
    ingestP50: pct(ingest.ms, 50),
    ingestP95: pct(ingest.ms, 95),
    processedEvents: processed,
    incidentsCreated: final.incidents ?? 0,
    caseLogEntries: final.entries ?? 0,
    processedPerSecond: Number.isNaN(drainSeconds) ? null : Number((processed / drainSeconds).toFixed(1)),
    drainSeconds: Number.isNaN(drainSeconds) ? null : Math.round(drainSeconds),
    peakQueueDepth: Math.max(0, ...queue.map((q) => q.depth || 0)),
    agentProbe: rows,
  };
  const lines = [
    `# Event ingestion, tier ${TIER}`,
    '',
    EXTERNAL ? `Existing stack ${stack.bff}.` : `**Stand-in engine** (fake-itop.mjs, ${CORES} cores × 70 ms) and one real BFF process with an in-memory queue, on the shared test laptop. Not real-engine numbers.`,
    '',
    `Storm: ${RATE} events/s offered for ${stormSeconds} s in batches of ${BATCH}, ${FAULTS} distinct faults; worker every 500 ms, ${arg('worker-batch', '500')} a batch, background lane cap ${BACKGROUND_CAP}.`,
    '',
    '| | Result |',
    '| --- | --- |',
    `| Accepted | **${result.acceptedPerSecond} events/s** (${ingest.accepted} of ${ingest.sent}); ingest p50 ${result.ingestP50} ms, p95 ${result.ingestP95} ms |`,
    `| Refused (429, back-pressure) | ${ingest.refused} |`,
    `| Errors | ${ingest.errors} |`,
    `| Processed by the worker | ${processed} events into **${result.incidentsCreated} incidents** and ${result.caseLogEntries} case-log entries: ${result.incidentsCreated + result.caseLogEntries ? (processed / (result.incidentsCreated + result.caseLogEntries)).toFixed(1) : '–'} events per engine write |`,
    `| Drain rate | ${result.processedPerSecond ?? 'not drained in time'} events/s; queue empty ${result.drainSeconds ?? '–'} s after the storm began; peak depth ${result.peakQueueDepth} |`,
    '',
    '## Agent list read (one a second) before, during and after',
    '',
    '| Phase | Reads | p50 | p95 | Errors |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...rows.map((r) => `| ${r.phase} | ${r.n} | ${r.p50} ms | ${r.p95} ms | ${r.errors} |`),
    '',
  ];
  writeFileSync(join(OUT, 'events.md'), lines.join('\n'));
  writeFileSync(join(OUT, 'events.json'), JSON.stringify({ ...result, queue, probe }, null, 1));
  console.log('\n' + lines.join('\n'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
