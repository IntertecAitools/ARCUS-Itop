#!/usr/bin/env node
/**
 * Load and soak test for the BFF (PRF-02, PRF-03). No dependencies: Node 22+.
 *
 * Simulates N agents and M portal users, each signed in with its own session,
 * doing the weighted mix in mix.mjs with think time between screens, plus the
 * badge polling the open app does. Prints a per-call table and PASS / FAIL per
 * class against docs/performance-targets.md, and writes into --out:
 *   summary.md         the tables
 *   summary.json       the same, for scripts
 *   timeseries.csv     one row per --interval: load, p95, errors, memory, CPU
 *   samples.csv        every call (only with --samples, it gets large)
 *
 *   LOAD_PASSWORD=... node scripts/load/load-test.mjs http://127.0.0.1:4810 \
 *     --tier small --duration 15m [--ramp 2m] [--warmup 2m] [--think 10] \
 *     [--interval 1m] [--out ../docs/performance-data/load-small] \
 *     [--docker c1,c2] [--pid <bff pid>] [--no-writes] [--max-accounts 300]
 *
 * Soak (PRF-03): the same with --duration 24h --interval 5m; watch
 * timeseries.csv. Ctrl-C stops early and still writes the report.
 *
 * Accounts: agents sign in as LOAD_AGENT_PREFIX + 001.. (default perf.agent,
 * the accounts perf-seed.mjs makes), portal users as LOAD_PORTAL_PREFIX + 001..
 * (perf.user). With more VUs than --max-accounts, accounts are shared, each VU
 * with its own session. The BFF must run with MFA_REQUIRED=off.
 *
 * NEVER point this at production or a shared environment without the owner's
 * explicit yes: it writes tickets.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { AGENT_ACTIONS, AGENT_POLL, CALL_TARGETS, PORTAL_ACTIONS, TARGETS, TIERS, pickAction } from './mix.mjs';

const run = promisify(execFile);

// ---------- arguments ----------
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);
const duration = (s) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(String(s));
  if (!m) throw new Error(`Not a duration: ${s} (use 30s, 15m, 24h)`);
  return Number(m[1]) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[m[2] ?? 's'];
};

const BASE = (argv.find((a) => /^https?:\/\//.test(a)) ?? 'http://127.0.0.1:4810').replace(/\/+$/, '');
const tier = TIERS[arg('tier', 'small')];
if (!tier) throw new Error(`--tier must be one of ${Object.keys(TIERS).join(', ')}`);
const AGENTS = Number(arg('agents', tier.agents));
const PORTAL = Number(arg('portal', tier.portal));
const DURATION = duration(arg('duration', '15m'));
const RAMP = duration(arg('ramp', '2m'));
const WARMUP = duration(arg('warmup', '2m'));
const THINK = duration(arg('think', '10s'));
const INTERVAL = duration(arg('interval', '1m'));
const TIMEOUT = duration(arg('timeout', '60s'));
const OUT = arg('out', '');
const DOCKER = arg('docker', '').split(',').filter(Boolean);
const PID = arg('pid', '');
const WRITES = !flag('no-writes');
const SAMPLES = flag('samples');
const MAX_ACCOUNTS = Number(arg('max-accounts', '300'));
const MAX_PORTAL_ACCOUNTS = Number(arg('max-portal-accounts', '200'));
const SEED = Number(arg('seed', '7'));
const PASSWORD = process.env.LOAD_PASSWORD ?? process.env.PERF_PASSWORD;
const AGENT_PREFIX = process.env.LOAD_AGENT_PREFIX ?? 'perf.agent';
const PORTAL_PREFIX = process.env.LOAD_PORTAL_PREFIX ?? 'perf.user';
if (!PASSWORD) {
  console.error('Set LOAD_PASSWORD (the password of the perf.* accounts).');
  process.exit(2);
}
if (/arcus|intertec|iraops|cloudfront|azure|amazonaws/i.test(new URL(BASE).hostname) && !process.env.LOAD_I_HAVE_PERMISSION) {
  console.error(`${BASE} looks like a shared or production address. Load tests run locally or on staging only;`);
  console.error('set LOAD_I_HAVE_PERMISSION=yes only with the owner\'s explicit agreement.');
  process.exit(2);
}

// ---------- helpers ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });
const pad = (n, w = 3) => String(n).padStart(w, '0');
const pct = (sorted, p) => (sorted.length ? sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] : NaN);
const fmt = (ms) => (Number.isNaN(ms) ? '–' : ms >= 10_000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
const stats = (xs) => {
  const s = Float64Array.from(xs).sort();
  return { n: s.length, p50: pct(s, 50), p95: pct(s, 95), p99: pct(s, 99), max: s.length ? s[s.length - 1] : NaN };
};

// ---------- measurement ----------
const started = Date.now();
const measureFrom = started + RAMP + WARMUP;
/** name -> { cls, ms: number[], errors, rejected, statuses } over the measured window. */
const perCall = new Map();
/** Per --interval bucket, every call regardless of warm-up. */
let bucket = { ms: [], errors: 0, rejected: 0, calls: 0 };
let samplesFile = '';

function record(name, cls, status, ms, bytes, at) {
  const error = status === 0 || status >= 500;
  const rejected = !error && status >= 400;
  bucket.calls += 1;
  bucket.ms.push(ms);
  if (error) bucket.errors += 1;
  if (rejected) bucket.rejected += 1;
  if (samplesFile) appendFileSync(samplesFile, `${new Date(at).toISOString()},${JSON.stringify(name)},${cls},${status},${Math.round(ms)},${bytes}\n`);
  if (at < measureFrom) return;
  let c = perCall.get(name);
  if (!c) perCall.set(name, (c = { cls, ms: [], errors: 0, rejected: 0, statuses: {} }));
  c.ms.push(ms);
  c.statuses[status] = (c.statuses[status] ?? 0) + 1;
  if (error) c.errors += 1;
  if (rejected) c.rejected += 1;
}

async function http(cookie, method, path, body, signal) {
  const at = Date.now();
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), 'x-load-test': '1' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]),
    });
    const buf = await res.arrayBuffer();
    return { status: res.status, ms: performance.now() - t0, bytes: buf.byteLength, at, buf, res };
  } catch (error) {
    if (signal?.aborted) return { status: -1, ms: 0, bytes: 0, at };
    return { status: 0, ms: performance.now() - t0, bytes: 0, at, error };
  }
}

const json = (r) => {
  try {
    return r.buf ? JSON.parse(new TextDecoder().decode(r.buf)) : null;
  } catch {
    return null;
  }
};

// ---------- shared pools of ids seen in answers ----------
const pools = { UserRequest: [], Incident: [], openIncident: [], portal: new Map() };
const remember = (list, id, cap = 500) => {
  if (!id || list.includes(id)) return;
  list.push(id);
  if (list.length > cap) list.shift();
};
function collect(kind, body, vu) {
  const items = body?.items;
  if (!Array.isArray(items)) return;
  for (const it of items) {
    if (kind === 'portal') {
      const mine = pools.portal.get(vu) ?? [];
      remember(mine, it.id, 50);
      pools.portal.set(vu, mine);
    } else if (kind === 'Incident') {
      remember(pools.Incident, it.id);
      if (['assigned', 'pending', 'new', 'open', 'in_progress'].includes(it.status ?? it.fields?.status)) remember(pools.openIncident, it.id, 200);
    } else {
      remember(pools.UserRequest, it.id);
    }
  }
}
const ctxFor = (vu) => ({
  anyTicket: (rnd) => {
    const cls = rnd() < 0.6 && pools.UserRequest.length ? 'UserRequest' : 'Incident';
    const list = pools[cls].length ? pools[cls] : pools.UserRequest;
    return list.length ? { cls: list === pools.Incident ? 'Incident' : 'UserRequest', id: list[Math.floor(rnd() * list.length)] } : null;
  },
  openIncident: (rnd) => (pools.openIncident.length ? pools.openIncident[Math.floor(rnd() * pools.openIncident.length)] : null),
  portalRequest: (rnd) => {
    const mine = pools.portal.get(vu) ?? [];
    return mine.length ? mine[Math.floor(rnd() * mine.length)] : null;
  },
});

// ---------- virtual users ----------
const stop = new AbortController();
let active = 0;
let signInFailures = 0;

async function signIn(login, signal) {
  const r = await http(null, 'POST', '/api/auth/login', { login, password: PASSWORD }, signal);
  if (r.status === -1) return null;
  record('sign-in', 'signin', r.status, r.ms, r.bytes, r.at);
  if (r.status !== 200) {
    signInFailures += 1;
    if (signInFailures <= 5) console.error(`sign-in as ${login}: HTTP ${r.status} ${new TextDecoder().decode(r.buf ?? new ArrayBuffer(0)).slice(0, 200)}`);
    return null;
  }
  if (json(r)?.mfa) {
    console.error('The BFF asks for an authenticator code: run it with MFA_REQUIRED=off for load tests.');
    process.exit(2);
  }
  return r.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

async function screen(cookie, calls, vu, actionDef, signal) {
  const results = await Promise.all(
    calls.map(async ([name, cls, method, path, body]) => {
      const r = await http(cookie, method, path, body, signal);
      if (r.status === -1) return null;
      record(name, cls, r.status, r.ms, r.bytes, r.at);
      return r;
    }),
  );
  if (actionDef?.collect && results[0]?.status === 200) collect(actionDef.collect, json(results[0]), vu);
  if (actionDef?.created && results[0]?.status === 201) {
    const id = json(results[0])?.id;
    if (id) remember(pools.openIncident, id, 200);
  }
  return results;
}

async function virtualUser(vu, kind, login, startDelay) {
  const rnd = rng(SEED * 100_003 + vu);
  await sleep(startDelay, stop.signal);
  if (stop.signal.aborted) return;
  const cookie = await signIn(login, stop.signal);
  if (!cookie) return;
  active += 1;
  const actions = kind === 'agent' ? AGENT_ACTIONS : PORTAL_ACTIONS;
  const ctx = ctxFor(vu);
  // A portal user starts on their own requests; an agent on the home screen.
  await screen(cookie, actions[0].calls(rnd, ctx), vu, actions[0], stop.signal);
  let nextPoll = Date.now() + rnd() * AGENT_POLL.everyMs;
  while (!stop.signal.aborted) {
    // Think time: exponential around the mean, at least 1 s, at most 5× the mean.
    const think = Math.min(THINK * 5, Math.max(1000, -Math.log(1 - rnd()) * THINK));
    const wakeAt = Date.now() + think;
    while (kind === 'agent' && nextPoll < wakeAt && !stop.signal.aborted) {
      await sleep(Math.max(0, nextPoll - Date.now()), stop.signal);
      if (!stop.signal.aborted) await screen(cookie, AGENT_POLL.calls, vu, null, stop.signal);
      nextPoll += AGENT_POLL.everyMs;
    }
    await sleep(Math.max(0, wakeAt - Date.now()), stop.signal);
    if (stop.signal.aborted) break;
    const action = pickAction(actions, rnd, WRITES);
    const calls = action.calls(rnd, ctx);
    if (calls.length) await screen(cookie, calls, vu, action, stop.signal);
  }
  active -= 1;
}

// ---------- resource sampling ----------
async function sampleDocker() {
  if (!DOCKER.length) return {};
  try {
    const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}', ...DOCKER], { timeout: 30_000 });
    const out = {};
    for (const line of stdout.trim().split(/\r?\n/)) {
      const [name, cpu, mem] = line.split('|');
      const m = /([\d.]+)\s*([KMG]i?B)/.exec(mem ?? '');
      const mb = m ? Number(m[1]) * { KiB: 1 / 1024, KB: 1 / 1000, MiB: 1, MB: 1, GiB: 1024, GB: 1000 }[m[2]] : NaN;
      out[name] = { cpu: Number.parseFloat(cpu), memMb: Math.round(mb) };
    }
    return out;
  } catch {
    return {};
  }
}
async function samplePid() {
  if (!PID) return NaN;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('tasklist', ['/FI', `PID eq ${PID}`, '/FO', 'CSV', '/NH'], { timeout: 15_000 });
      const kb = /"([\d,.\s]+) K"/.exec(stdout)?.[1]?.replace(/[^\d]/g, '');
      return kb ? Math.round(Number(kb) / 1024) : NaN;
    }
    const status = readFileSync(`/proc/${PID}/status`, 'utf8');
    return Math.round(Number(/VmRSS:\s+(\d+)/.exec(status)?.[1]) / 1024);
  } catch {
    return NaN;
  }
}

const series = [];
let seriesHeader = '';
async function tick() {
  const b = bucket;
  bucket = { ms: [], errors: 0, rejected: 0, calls: 0 };
  const s = stats(b.ms);
  const [docker, rss] = await Promise.all([sampleDocker(), samplePid()]);
  const row = {
    t: new Date().toISOString(),
    minute: ((Date.now() - started) / 60_000).toFixed(1),
    active,
    calls: b.calls,
    rps: (b.calls / (INTERVAL / 1000)).toFixed(2),
    errors: b.errors,
    rejected: b.rejected,
    p50: Math.round(s.p50) || '',
    p95: Math.round(s.p95) || '',
    p99: Math.round(s.p99) || '',
    bff_rss_mb: Number.isNaN(rss) ? '' : rss,
  };
  for (const name of DOCKER) {
    row[`${name}_cpu`] = docker[name]?.cpu ?? '';
    row[`${name}_mem_mb`] = docker[name]?.memMb ?? '';
  }
  series.push(row);
  const line = Object.values(row).join(',');
  if (OUT) {
    if (!seriesHeader) {
      seriesHeader = Object.keys(row).join(',');
      writeFileSync(join(OUT, 'timeseries.csv'), seriesHeader + '\n');
    }
    appendFileSync(join(OUT, 'timeseries.csv'), line + '\n');
  }
  const dock = DOCKER.map((n) => `${n} ${row[`${n}_cpu`]}% ${row[`${n}_mem_mb`]}MB`).join(' · ');
  console.log(`[${row.minute} min] VUs ${active} · ${row.rps}/s · p95 ${fmt(s.p95)} · errors ${b.errors} · 4xx ${b.rejected}${row.bff_rss_mb ? ` · BFF ${row.bff_rss_mb} MB` : ''}${dock ? ` · ${dock}` : ''}`);
  // The report so far, so a run that is killed still leaves its numbers.
  if (OUT && Date.now() > measureFrom && !stop.signal.aborted) report({ quiet: true });
}

// ---------- report ----------
function report({ quiet = false } = {}) {
  const measuredMs = Math.max(1, Date.now() - Math.max(measureFrom, started));
  const rows = [...perCall.entries()]
    .map(([name, c]) => ({ name, cls: c.cls, ...stats(c.ms), errors: c.errors, rejected: c.rejected, statuses: c.statuses }))
    .sort((a, b) => a.cls.localeCompare(b.cls) || b.n - a.n);
  const classes = {};
  for (const [name, c] of perCall) {
    const key = CALL_TARGETS[name] ? name : c.cls;
    (classes[key] ??= { ms: [], errors: 0, n: 0 }).ms.push(...c.ms);
    classes[key].errors += c.errors;
    classes[key].n += c.ms.length;
  }
  const total = rows.reduce((s, r) => s + r.n, 0);
  const errors = rows.reduce((s, r) => s + r.errors, 0);
  const verdicts = Object.entries(classes).map(([key, c]) => {
    const s = stats(c.ms);
    const target = CALL_TARGETS[key] ?? TARGETS[key];
    const pass = target ? s.p95 <= target.p95 && s.p99 <= target.p99 : null;
    return { key, ...s, errors: c.errors, target, pass };
  });
  const errorRate = total ? errors / total : 0;
  const lines = [];
  lines.push(`# Load test: ${AGENTS} agents + ${PORTAL} portal users`);
  lines.push('');
  lines.push(`BFF ${BASE}; started ${new Date(started).toISOString()}; ramp ${RAMP / 1000} s, warm-up ${WARMUP / 1000} s, measured ${(measuredMs / 60_000).toFixed(1)} min; think time ${THINK / 1000} s mean; writes ${WRITES ? 'on' : 'off'}.`);
  lines.push('');
  lines.push(`Calls measured: ${total} (${(total / (measuredMs / 1000)).toFixed(2)}/s). Errors (5xx, timeouts, refused): ${errors} (${(errorRate * 100).toFixed(2)} %, target < 0.1 %: ${errorRate < 0.001 ? 'PASS' : 'FAIL'}). Sign-in failures: ${signInFailures}.`);
  lines.push('');
  lines.push('## Against the targets (docs/performance-targets.md)');
  lines.push('');
  lines.push('| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |');
  lines.push('| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |');
  for (const v of verdicts) {
    lines.push(`| ${v.key} | ${v.n} | ${fmt(v.p50)} | ${fmt(v.p95)} | ${fmt(v.p99)} | ${v.target ? `${fmt(v.target.p95)} / ${fmt(v.target.p99)}` : '–'} | ${v.errors} | ${v.pass === null ? '–' : v.pass ? 'PASS' : '**FAIL**'} |`);
  }
  lines.push('');
  lines.push('## Per call');
  lines.push('');
  lines.push('| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of rows) lines.push(`| ${r.name} | ${r.cls} | ${r.n} | ${fmt(r.p50)} | ${fmt(r.p95)} | ${fmt(r.p99)} | ${fmt(r.max)} | ${r.errors} | ${r.rejected} |`);
  const text = lines.join('\n') + '\n';
  if (!quiet) console.log('\n' + text);
  if (OUT) {
    writeFileSync(join(OUT, 'summary.md'), text);
    writeFileSync(
      join(OUT, 'summary.json'),
      JSON.stringify({ base: BASE, agents: AGENTS, portal: PORTAL, started: new Date(started).toISOString(), measuredMs, total, errors, signInFailures, verdicts, rows, series }, null, 1),
    );
  }
}

// ---------- main ----------
async function main() {
  if (OUT) mkdirSync(OUT, { recursive: true });
  if (OUT && SAMPLES) {
    samplesFile = join(OUT, 'samples.csv');
    writeFileSync(samplesFile, 'at,call,class,status,ms,bytes\n');
  }
  const health = await http(null, 'GET', '/health');
  if (health.status !== 200) throw new Error(`${BASE}/health answered ${health.status || health.error?.message}`);
  console.log(`Load test: ${AGENTS} agents + ${PORTAL} portal users against ${BASE} for ${DURATION / 60_000} min (ramp ${RAMP / 1000} s, warm-up ${WARMUP / 1000} s).`);

  const vus = [];
  const totalVus = AGENTS + PORTAL;
  for (let i = 0; i < AGENTS; i++) {
    vus.push(virtualUser(i, 'agent', `${AGENT_PREFIX}${pad((i % MAX_ACCOUNTS) + 1)}`, (RAMP * i) / Math.max(1, totalVus)));
  }
  for (let j = 0; j < PORTAL; j++) {
    const i = AGENTS + j;
    vus.push(virtualUser(i, 'portal', `${PORTAL_PREFIX}${pad((j % Math.max(1, MAX_PORTAL_ACCOUNTS - 1)) + 2)}`, (RAMP * i) / Math.max(1, totalVus)));
  }
  const ticker = setInterval(() => void tick(), INTERVAL);
  const end = setTimeout(() => stop.abort(), DURATION);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      console.log('\nStopping…');
      stop.abort();
    });
  }
  await Promise.all(vus);
  clearTimeout(end);
  clearInterval(ticker);
  await tick();
  report();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
