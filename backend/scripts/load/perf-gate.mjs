#!/usr/bin/env node
/**
 * Performance regression gate (PRF-10): compares a load-test summary.json
 * with the stored baseline and fails (exit 1) when a call class's p95 is
 * more than --tolerance (default 20 %) worse.
 *
 *   node scripts/load/perf-gate.mjs <summary.json> [--baseline ../docs/performance-data/baseline/ci-gate.json]
 *        [--tolerance 0.20] [--min-delta-ms 50] [--min-calls 30] [--max-error-rate 0.001]
 *        [--report gate.md] [--update]
 *
 * - A class fails when p95 > baseline p95 × (1 + tolerance) AND the increase
 *   is at least --min-delta-ms: a 12 ms call that becomes 15 ms is +25 % and
 *   noise, not a regression.
 * - Classes with fewer than --min-calls calls in either run are reported, not
 *   judged (too few for a p95).
 * - The error rate must stay under --max-error-rate (the 0.1 % target).
 * - A class in the baseline that is missing from the run fails: the gate must
 *   not pass because a screen stopped being exercised.
 * - --update writes the run as the new baseline (after an accepted change,
 *   or from the first CI run on a new runner type), and exits 0.
 *
 * The baseline is only comparable with runs on the same kind of machine and
 * the same stand-in settings; the CI job (.github/workflows/ci.yml,
 * "Performance gate") pins both. See docs/performance-regression-gate.md.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const SUMMARY = argv.find((a) => !a.startsWith('--') && a.endsWith('.json') && argv[argv.indexOf(a) - 1] !== '--baseline');
const BASELINE = resolve(arg('baseline', resolve(HERE, '../../../docs/performance-data/baseline/ci-gate.json')));
const TOLERANCE = Number(arg('tolerance', '0.20'));
const MIN_DELTA = Number(arg('min-delta-ms', '50'));
const MIN_CALLS = Number(arg('min-calls', '30'));
const MAX_ERROR_RATE = Number(arg('max-error-rate', '0.001'));
const REPORT = arg('report', '');


/** The comparable part of a load-test summary: per class p50/p95/p99 and calls, plus errors. */
export function reduce(summary) {
  const classes = {};
  for (const v of summary.verdicts ?? []) classes[v.key] = { n: v.n, p50: Math.round(v.p50), p95: Math.round(v.p95), p99: Math.round(v.p99) };
  return { total: summary.total, errors: summary.errors, agents: summary.agents, portal: summary.portal, classes };
}

/** Pure: the verdict of `run` against `base`. */
export function compare(base, run, o = { tolerance: TOLERANCE, minDelta: MIN_DELTA, minCalls: MIN_CALLS, maxErrorRate: MAX_ERROR_RATE }) {
  const rows = [];
  for (const [key, b] of Object.entries(base.classes)) {
    const r = run.classes[key];
    if (!r) {
      rows.push({ key, base: b.p95, run: null, change: null, verdict: 'FAIL', why: 'not exercised in this run' });
      continue;
    }
    const change = b.p95 > 0 ? r.p95 / b.p95 - 1 : 0;
    if (r.n < o.minCalls || b.n < o.minCalls) {
      rows.push({ key, base: b.p95, run: r.p95, change, verdict: 'info', why: `fewer than ${o.minCalls} calls` });
      continue;
    }
    const worse = change > o.tolerance && r.p95 - b.p95 >= o.minDelta;
    rows.push({ key, base: b.p95, run: r.p95, change, verdict: worse ? 'FAIL' : 'pass', why: worse ? `p95 +${(change * 100).toFixed(0)} % (limit +${(o.tolerance * 100).toFixed(0)} %)` : '' });
  }
  for (const key of Object.keys(run.classes)) if (!base.classes[key]) rows.push({ key, base: null, run: run.classes[key].p95, change: null, verdict: 'info', why: 'new: not in the baseline' });
  const errorRate = run.total ? run.errors / run.total : 0;
  const errorsOk = errorRate <= o.maxErrorRate;
  const pass = errorsOk && rows.every((r) => r.verdict !== 'FAIL');
  return { pass, rows, errorRate, errorsOk };
}

function main() {
  if (!SUMMARY) {
    console.error('Usage: perf-gate.mjs <summary.json> [--baseline file] [--tolerance 0.2] [--update]');
    process.exit(2);
  }
  const run = reduce(JSON.parse(readFileSync(SUMMARY, 'utf8')));
  if (flag('update')) {
    mkdirSync(dirname(BASELINE), { recursive: true });
    writeFileSync(BASELINE, JSON.stringify({ recorded: new Date().toISOString(), source: process.env.GITHUB_SHA ? `CI ${process.env.GITHUB_SHA}` : 'local', ...run }, null, 1) + '\n');
    console.log(`Baseline written: ${BASELINE}`);
    return;
  }
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const result = compare(base, run);
  const ms = (x) => (x === null || x === undefined ? '–' : `${x} ms`);
  const lines = [
    `## Performance gate: ${result.pass ? 'PASS' : 'FAIL'}`,
    '',
    `Baseline ${base.recorded ?? '?'} (${base.source ?? '?'}); limit: p95 more than ${(TOLERANCE * 100).toFixed(0)} % and ${MIN_DELTA} ms worse.`,
    '',
    '| Class | Baseline p95 | This run p95 | Change | Verdict |',
    '| --- | ---: | ---: | ---: | --- |',
    ...result.rows.map((r) => `| ${r.key} | ${ms(r.base)} | ${ms(r.run)} | ${r.change === null ? '–' : `${r.change >= 0 ? '+' : ''}${(r.change * 100).toFixed(0)} %`} | ${r.verdict}${r.why ? ` (${r.why})` : ''} |`),
    '',
    `Errors: ${run.errors} of ${run.total} (${(result.errorRate * 100).toFixed(2)} %, limit ${(MAX_ERROR_RATE * 100).toFixed(1)} %): ${result.errorsOk ? 'pass' : 'FAIL'}.`,
    '',
  ];
  const text = lines.join('\n');
  console.log(text);
  if (REPORT) writeFileSync(REPORT, text);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: 'a' });
  process.exit(result.pass ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
