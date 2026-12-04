#!/usr/bin/env node
/**
 * The CI performance run (PRF-10): starts the stand-in stack, runs a short,
 * fixed load (same seed, users, think time and engine every time), then the
 * gate against the stored baseline. Exit code 1 blocks the merge / release.
 *
 *   node scripts/load/ci-perf.mjs [--out perf-out] [--update]
 *
 * Fixed settings (change them only together with a new baseline):
 *   engine 4 cores × 40 ms, 20 agents + 8 portal users, think 5 s,
 *   ramp 30 s + warm-up 30 s + 3 min measured, seed 7.
 *
 * What it catches: the BFF doing more engine calls per screen, more work per
 * call, slower code on a hot path, new errors. What it cannot: the real
 * engine or MySQL getting slower (no real engine in CI).
 */

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startStack } from './stack.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const OUT = resolve(argv[argv.indexOf('--out') + 1] && argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'perf-out');
const UPDATE = argv.includes('--update');

const node = (args, env = {}) =>
  new Promise((res) => {
    const c = spawn(process.execPath, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    c.on('exit', (code) => res(code ?? 1));
  });

mkdirSync(OUT, { recursive: true });
const stack = await startStack({ cores: 4, serviceMs: 40, bffPort: 4830, enginePort: 8219, quiet: true });
let code = 1;
try {
  const load = await node(
    [join(HERE, 'load-test.mjs'), stack.bff, '--agents', '20', '--portal', '8', '--duration', '4m', '--ramp', '30s', '--warmup', '30s', '--think', '5s', '--interval', '30s', '--seed', '7', '--out', OUT, '--pid', String(stack.bffPid)],
    { LOAD_PASSWORD: 'stand-in' },
  );
  if (load !== 0) {
    console.error(`The load run failed (exit ${load}).`);
  } else {
    code = await node([join(HERE, 'perf-gate.mjs'), join(OUT, 'summary.json'), '--report', join(OUT, 'gate.md'), ...(UPDATE ? ['--update'] : [])]);
  }
} finally {
  await stack.stop();
}
process.exit(code);
