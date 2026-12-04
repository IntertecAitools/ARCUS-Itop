#!/usr/bin/env node
/**
 * Stress test (PRF-04): raises the load step by step until the stack breaks,
 * and says which part gave out first.
 *
 * Each step is a short load-test.mjs run (same mix, same think time) with
 * more virtual users than the last. While it runs, this script samples:
 *   - the engine's busy cores and queue (fake-itop /stats, stand-in only;
 *     with --docker, the engine container's CPU instead),
 *   - the BFF's /health time, a proxy for its event loop: /health does no
 *     work, so when it is slow the process is starved or saturated,
 *   - the BFF's lanes (/health/lanes): calls queued in the BFF.
 *
 * A step BREAKS when errors pass 1 %, or read p95 passes 5 s, or throughput
 * per user falls below 70 % of the first step's (the stack stopped keeping up).
 * The first bottleneck is named from the samples of the first step that
 * missed a target: engine (cores ≥ 90 % busy or a queue longer than its
 * cores), bff (health p95 ≥ 250 ms while the engine has room), or none.
 *
 *   # Stand-in stack, started here, per tier (engine cores per tier):
 *   node scripts/load/stress-test.mjs --tier small  --steps 25,50,100,150,200,300 --out ../docs/performance-data/<date>-stress-small
 *   # An existing stack (staging), engine sampled by docker stats:
 *   LOAD_PASSWORD=... node scripts/load/stress-test.mjs --bff http://staging:4000 --docker arcus-itop-1 --steps 50,100,200,400 --out …
 *
 * NEVER against production or a shared environment without the owner's yes.
 */

import { execFile, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { startStack } from './stack.mjs';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};

/** Engine cores per tier: the vCPUs the engine gets on the tier's server (performance-targets.md). */
const TIER_CORES = { small: 4, medium: 8, large: 16 };
const TIER = arg('tier', 'small');
const STEPS = arg('steps', '25,50,100,150,200,300').split(',').map(Number);
const STEP_DURATION = arg('step-duration', '2m');
const RAMP = arg('ramp', '30s');
const WARMUP = arg('warmup', '30s');
const THINK = arg('think', '10s');
const PORTAL_RATIO = Number(arg('portal-ratio', '0.4'));
const OUT = arg('out', `stress-${TIER}`);
const DOCKER = arg('docker', '');
const SERVICE_MS = Number(arg('service-ms', '70'));
const CORES = Number(arg('cores', TIER_CORES[TIER] ?? 4));
const EXTERNAL = arg('bff', '');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)] : NaN;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

async function sampler(stack, stopAt) {
  const s = { engineBusy: [], engineQueue: [], health: [], laneQueued: [], dockerCpu: [] };
  while (Date.now() < stopAt) {
    const t0 = performance.now();
    try {
      await fetch(`${stack.bff}/health`, { signal: AbortSignal.timeout(10_000) });
      s.health.push(performance.now() - t0);
    } catch {
      s.health.push(10_000);
    }
    if (stack.engine) {
      try {
        const st = await (await fetch(`${stack.engine}/stats`)).json();
        s.engineBusy.push(st.busy / CORES);
        s.engineQueue.push(st.queued);
      } catch {
        /* skip */
      }
    }
    try {
      const l = await (await fetch(`${stack.bff}/health/lanes`)).json();
      s.laneQueued.push(Object.values(l.lanes ?? {}).reduce((n, x) => n + (x.queued ?? 0), 0));
    } catch {
      /* older BFF */
    }
    if (DOCKER) {
      try {
        const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{.CPUPerc}}', DOCKER], { timeout: 20_000 });
        s.dockerCpu.push(Number.parseFloat(stdout));
      } catch {
        /* skip */
      }
    }
    await sleep(2_000);
  }
  return s;
}

function loadStep(stack, agents, dir) {
  const portal = Math.round(agents * PORTAL_RATIO);
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [join(HERE, 'load-test.mjs'), stack.bff, '--agents', String(agents), '--portal', String(portal), '--duration', STEP_DURATION, '--ramp', RAMP, '--warmup', WARMUP, '--think', THINK, '--interval', '30s', '--out', dir, ...(stack.bffPid ? ['--pid', String(stack.bffPid)] : [])],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LOAD_PASSWORD: process.env.LOAD_PASSWORD ?? 'stand-in' } },
    );
    child.stdout.on('data', (d) => process.stdout.write(`  ${d}`.replace(/\n(?!$)/g, '\n  ')));
    child.stderr.on('data', (d) => process.stderr.write(`  ${d}`));
    child.on('exit', () => resolve(portal));
  });
}

const durMs = (s) => Number(/^(\d+)/.exec(s)[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[/[smh]$/.exec(s)?.[0] ?? 's'];

async function main() {
  mkdirSync(OUT, { recursive: true });
  const stack = EXTERNAL ? { bff: EXTERNAL.replace(/\/+$/, ''), engine: '', stop: async () => {} } : await startStack({ cores: CORES, serviceMs: SERVICE_MS, quiet: true });
  console.log(`Stress, tier ${TIER}: ${EXTERNAL ? `existing stack ${stack.bff}` : `stand-in engine ${CORES} cores × ${SERVICE_MS} ms (≤ ${Math.round((CORES * 1000) / SERVICE_MS)} engine calls/s), one BFF process`}; steps ${STEPS.join(', ')} agents.`);
  const results = [];
  let firstPerUser;
  try {
    for (const agents of STEPS) {
      const dir = join(OUT, `step-${String(agents).padStart(4, '0')}`);
      const stopAt = Date.now() + durMs(STEP_DURATION);
      const measureFrom = Date.now() + durMs(RAMP) + durMs(WARMUP);
      console.log(`\n== ${agents} agents ==`);
      const samplesP = (async () => {
        await sleep(Math.max(0, measureFrom - Date.now()));
        return sampler(stack, stopAt);
      })();
      const portal = await loadStep(stack, agents, dir);
      const samples = await samplesP;
      let summary;
      try {
        summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
      } catch {
        console.log('  no summary: the load runner failed');
        break;
      }
      const v = Object.fromEntries(summary.verdicts.map((x) => [x.key, x]));
      const rps = summary.total / (summary.measuredMs / 1000);
      const perUser = rps / (agents + portal);
      firstPerUser ??= perUser;
      const errRate = summary.total ? summary.errors / summary.total : 0;
      const engineBusy = mean(samples.engineBusy);
      const engineQueueP95 = pct(samples.engineQueue, 95);
      const healthP95 = pct(samples.health, 95);
      const missed = summary.verdicts.filter((x) => x.pass === false).map((x) => x.key);
      // Most decisive first: a starved BFF process (its no-op /health is slow)
      // spoils every other number; then a saturated engine; then bursts.
      const bottleneck =
        healthP95 >= 1000
          ? 'bff process starved (event loop; on a shared host, the host CPU)'
          : engineBusy >= 0.9 || mean(samples.dockerCpu) >= 90 * CORES
            ? 'engine CPU saturated'
            : engineQueueP95 > CORES
              ? 'engine bursts (fan-out queues at the engine)'
              : healthP95 >= 250
                ? 'bff event loop'
                : 'none';
      const reasons = [];
      if (errRate > 0.01) reasons.push(`errors ${(errRate * 100).toFixed(1)} %`);
      if ((v.read?.p95 ?? 0) > 5_000) reasons.push(`read p95 ${(v.read.p95 / 1000).toFixed(1)} s`);
      if (perUser < firstPerUser * 0.7) reasons.push(`throughput per user ${(perUser / firstPerUser * 100).toFixed(0)} % of the first step`);
      const row = {
        agents,
        portal,
        rps: Number(rps.toFixed(2)),
        errors: summary.errors,
        errorRate: Number((errRate * 100).toFixed(2)),
        readP50: Math.round(v.read?.p50 ?? NaN),
        readP95: Math.round(v.read?.p95 ?? NaN),
        writeP95: Math.round(v.write?.p95 ?? NaN),
        dashboardP95: Math.round(v.dashboard?.p95 ?? NaN),
        engineBusyPct: Math.round(engineBusy * 100),
        engineQueueP95,
        bffHealthP95: Math.round(healthP95),
        bffQueuedP95: pct(samples.laneQueued, 95),
        bffRssMb: summary.series?.at(-1)?.bff_rss_mb ?? '',
        missed,
        bottleneck,
        broke: reasons.length > 0,
        reasons,
      };
      results.push(row);
      console.log(`  -> ${rps.toFixed(1)} calls/s, read p95 ${row.readP95} ms, errors ${row.errorRate} %, engine ${row.engineBusyPct} % busy (queue p95 ${engineQueueP95}), BFF /health p95 ${row.bffHealthP95} ms: ${row.broke ? `BROKE (${reasons.join('; ')})` : 'held'}`);
      if (row.broke) break;
    }
  } finally {
    await stack.stop();
  }
  const firstMiss = results.find((r) => r.missed.length);
  const broke = results.find((r) => r.broke);
  const lines = [
    `# Stress test, tier ${TIER}`,
    '',
    EXTERNAL
      ? `Existing stack ${stack.bff}.`
      : `**Stand-in engine** (fake-itop.mjs, ${CORES} cores × ${SERVICE_MS} ms a call, ≤ ${Math.round((CORES * 1000) / SERVICE_MS)} engine calls/s) and one real BFF process, on the test laptop. Not real-engine numbers.`,
    '',
    `Steps of ${STEP_DURATION} (ramp ${RAMP}, warm-up ${WARMUP}), think time ${THINK}, portal users ${PORTAL_RATIO * 100} % of agents.`,
    '',
    '| Agents | Portal | Calls/s | Errors % | Read p50 | Read p95 | Write p95 | Dash 7d p95 | Engine busy | Engine queue p95 (peak) | BFF /health p95 | BFF RSS MB | Missed targets | Bottleneck | Result |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| ${r.agents} | ${r.portal} | ${r.rps} | ${r.errorRate} | ${r.readP50} | ${r.readP95} | ${r.writeP95} | ${r.dashboardP95} | ${Number.isNaN(r.engineBusyPct) ? '–' : `${r.engineBusyPct} %`} | ${r.engineQueueP95 ?? '–'} | ${r.bffHealthP95} | ${r.bffRssMb} | ${r.missed.join(', ') || '–'} | ${r.bottleneck} | ${r.broke ? `**broke**: ${r.reasons.join('; ')}` : 'held'} |`,
    ),
    '',
    `- First step that missed a target: ${firstMiss ? `${firstMiss.agents} agents (${firstMiss.missed.join(', ')}); bottleneck: **${firstMiss.bottleneck}**` : 'none'}.`,
    `- Breaking point: ${broke ? `**${broke.agents} agents** (${broke.reasons.join('; ')}); bottleneck: **${broke.bottleneck}**` : `not reached by ${STEPS.at(-1)} agents`}.`,
    '',
  ];
  writeFileSync(join(OUT, 'stress.md'), lines.join('\n'));
  writeFileSync(join(OUT, 'stress.json'), JSON.stringify({ tier: TIER, cores: CORES, serviceMs: SERVICE_MS, external: EXTERNAL || null, steps: results }, null, 1));
  console.log('\n' + lines.join('\n'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
