#!/usr/bin/env node
/**
 * Autoscaling test (PRF-09) for the Helm chart (deploy/helm/arcus, PR #96):
 * the BFF scales out under load and back in without dropping sessions.
 *
 * NOT YET RUN: there was no cluster to run it on (docs/performance-autoscaling.md).
 *
 * Phases:
 *   1. base   --base-agents for --base (default 3 min): replicas at min.
 *   2. peak   --peak-agents for --peak (default 10 min): the HPA must add BFF
 *             pods, and p95 must come back under target once they are up.
 *   3. cool   back to --base-agents for --cool (default 15 min, longer than
 *             the HPA's 5-minute scale-down window): pods must go back to min.
 * Throughout, a cohort of --cohort sessions signed in at the start calls
 * /api/auth/me and one list read every 10 s. A 401 is a dropped session
 * (sessions must live in the shared store, SESSION_STORE=mysql); a 5xx or a
 * reset connection while a pod terminates is a dropped request.
 *
 *   LOAD_PASSWORD=... node scripts/load/autoscale-test.mjs https://arcus.staging.example \
 *     --namespace arcus --deployment arcus-bff --hpa arcus-bff \
 *     --base-agents 20 --peak-agents 300 --out ../docs/performance-data/<date>-autoscale
 *
 * Needs kubectl with read access to the namespace. Changes nothing in the
 * cluster: the HPA does the scaling. NEVER against production.
 *
 * Pass when: replicas rose above min within 5 min of the peak starting;
 * read p95 in the last 3 min of the peak within target (500 ms); replicas
 * back to min by the end of cool; 0 dropped sessions; cohort errors < 0.1 %.
 */

import { execFile, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const durMs = (s) => Number(/^(\d+)/.exec(s)[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[/[smh]$/.exec(s)?.[0] ?? 's'];

const BASE_URL = (argv.find((a) => /^https?:\/\//.test(a)) ?? '').replace(/\/+$/, '');
const NS = arg('namespace', 'arcus');
const DEPLOY = arg('deployment', 'arcus-bff');
const HPA = arg('hpa', DEPLOY);
const BASE_AGENTS = Number(arg('base-agents', '20'));
const PEAK_AGENTS = Number(arg('peak-agents', '300'));
const COHORT = Number(arg('cohort', '30'));
const T_BASE = durMs(arg('base', '3m'));
const T_PEAK = durMs(arg('peak', '10m'));
const T_COOL = durMs(arg('cool', '15m'));
const OUT = arg('out', 'autoscale-out');
const PASSWORD = process.env.LOAD_PASSWORD;

if (!BASE_URL || !PASSWORD) {
  console.error('Usage: LOAD_PASSWORD=... autoscale-test.mjs <https://bff-or-ingress> --namespace ns --deployment name');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)]) : NaN;
};

async function kube(args) {
  try {
    const { stdout } = await run('kubectl', ['-n', NS, ...args], { timeout: 20_000 });
    return stdout.trim();
  } catch {
    return '';
  }
}

async function signIn(login) {
  const r = await fetch(`${BASE_URL}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login, password: PASSWORD }) });
  if (!r.ok) throw new Error(`sign-in ${login}: HTTP ${r.status}`);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

function loadPhase(agents, ms, dir) {
  const child = spawn(process.execPath, [join(HERE, 'load-test.mjs'), BASE_URL, '--agents', String(agents), '--portal', String(Math.round(agents * 0.4)), '--duration', `${Math.round(ms / 1000)}s`, '--ramp', '60s', '--warmup', '0s', '--interval', '30s', '--out', dir], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: process.env,
  });
  return new Promise((r) => child.on('exit', r));
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const minReplicas = Number(await kube(['get', 'hpa', HPA, '-o', 'jsonpath={.spec.minReplicas}'])) || NaN;
  console.log(`Autoscaling test against ${BASE_URL}; deployment ${NS}/${DEPLOY}, HPA min ${minReplicas}.`);
  const t0 = Date.now();
  const timeline = [];
  const cohortCalls = [];
  let running = true;

  // Replicas and pods every 10 s.
  const watch = (async () => {
    while (running) {
      const ready = Number(await kube(['get', 'deploy', DEPLOY, '-o', 'jsonpath={.status.readyReplicas}'])) || 0;
      const desired = Number(await kube(['get', 'hpa', HPA, '-o', 'jsonpath={.status.desiredReplicas}'])) || 0;
      const cpu = await kube(['get', 'hpa', HPA, '-o', 'jsonpath={.status.currentMetrics[0].resource.current.averageUtilization}']);
      timeline.push({ t: Math.round((Date.now() - t0) / 1000), ready, desired, cpu: Number(cpu) || null });
      await sleep(10_000);
    }
  })();

  // The cohort: signed in once, kept all the way through.
  const cookies = [];
  for (let i = 0; i < COHORT; i++) cookies.push(await signIn(`perf.agent${String(280 + (i % 20)).padStart(3, '0')}`));
  const cohort = (async () => {
    while (running) {
      await Promise.all(
        cookies.map(async (cookie, i) => {
          for (const path of ['/api/auth/me', '/api/objects/UserRequest?limit=10']) {
            const s = performance.now();
            let status = 0;
            try {
              const r = await fetch(`${BASE_URL}${path}`, { headers: { cookie }, signal: AbortSignal.timeout(30_000) });
              await r.arrayBuffer();
              status = r.status;
            } catch {
              status = 0;
            }
            cohortCalls.push({ t: Math.round((Date.now() - t0) / 1000), who: i, path, status, ms: performance.now() - s });
          }
        }),
      );
      await sleep(10_000);
    }
  })();

  const phases = [
    { name: 'base', agents: BASE_AGENTS, ms: T_BASE },
    { name: 'peak', agents: PEAK_AGENTS, ms: T_PEAK },
    { name: 'cool', agents: BASE_AGENTS, ms: T_COOL },
  ];
  const marks = {};
  for (const p of phases) {
    marks[p.name] = Math.round((Date.now() - t0) / 1000);
    console.log(`\n== ${p.name}: ${p.agents} agents for ${p.ms / 60_000} min ==`);
    await loadPhase(p.agents, p.ms, join(OUT, p.name));
  }
  marks.end = Math.round((Date.now() - t0) / 1000);
  running = false;
  await Promise.all([watch, cohort]);

  const peakStart = marks.peak;
  const firstOut = timeline.find((x) => x.t >= peakStart && x.ready > minReplicas);
  const maxReady = Math.max(...timeline.map((x) => x.ready));
  const endReady = timeline.at(-1)?.ready;
  const dropped = cohortCalls.filter((c) => c.status === 401).length;
  const failed = cohortCalls.filter((c) => c.status === 0 || c.status >= 500).length;
  const lastPeakReads = cohortCalls.filter((c) => c.path !== '/api/auth/me' && c.t >= marks.cool - 180 && c.t < marks.cool && c.status === 200).map((c) => c.ms);
  const checks = [
    ['Scaled out within 5 min of the peak', firstOut ? firstOut.t - peakStart <= 300 : false, firstOut ? `${firstOut.t - peakStart} s` : 'never'],
    ['Read p95, last 3 min of the peak, ≤ 500 ms', pct(lastPeakReads, 95) <= 500, `${pct(lastPeakReads, 95)} ms`],
    ['Back to min replicas by the end', endReady === minReplicas, `${endReady} (min ${minReplicas}, max seen ${maxReady})`],
    ['Dropped sessions (401 in the cohort)', dropped === 0, String(dropped)],
    ['Cohort errors (5xx, resets) < 0.1 %', failed / Math.max(1, cohortCalls.length) < 0.001, `${failed} of ${cohortCalls.length}`],
  ];
  const lines = [
    '# Autoscaling test',
    '',
    `${BASE_URL}, ${NS}/${DEPLOY}; base ${BASE_AGENTS} agents, peak ${PEAK_AGENTS}, cohort ${COHORT} sessions.`,
    '',
    '| Check | Result | Value |',
    '| --- | --- | --- |',
    ...checks.map(([n, ok, v]) => `| ${n} | ${ok ? 'PASS' : '**FAIL**'} | ${v} |`),
    '',
    `Phase starts (s): ${JSON.stringify(marks)}.`,
    '',
  ];
  writeFileSync(join(OUT, 'autoscale.md'), lines.join('\n'));
  writeFileSync(join(OUT, 'autoscale.json'), JSON.stringify({ marks, timeline, checks, cohortCalls }, null, 1));
  console.log('\n' + lines.join('\n'));
  process.exit(checks.every((c) => c[1]) ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
