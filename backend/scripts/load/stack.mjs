/**
 * Starts the stand-in stack the stress test, the event load test and the CI
 * performance gate run against: fake-itop.mjs (the engine as a queue of
 * cores) and the real BFF in front of it, on their own ports.
 *
 * NUMBERS FROM THIS STACK ARE STAND-IN NUMBERS. They tell what the BFF costs
 * and how the design queues, not how fast the real engine or MySQL are
 * (docs/performance-load-test.md, "Set-up").
 */

import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = join(HERE, '..', '..');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, ms = 90_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`${url} did not come up within ${ms / 1000} s`);
}

/**
 * @param {{ bffPort?: number, enginePort?: number, cores?: number, serviceMs?: number,
 *           env?: Record<string,string>, quiet?: boolean }} o
 */
export async function startStack(o = {}) {
  const bffPort = o.bffPort ?? 4820;
  const enginePort = o.enginePort ?? 8209;
  const children = [];
  const pipe = (child, name) => {
    if (o.quiet) return;
    child.stdout.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[${name}] ${d}`));
  };
  const engine = spawn(process.execPath, [join(HERE, 'fake-itop.mjs'), '--port', String(enginePort), '--cores', String(o.cores ?? 4), '--service-ms', String(o.serviceMs ?? 70)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(engine);
  pipe(engine, 'engine');
  const bff = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: BACKEND,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(bffPort),
      LOG_LEVEL: 'warn',
      ITOP_BASE_URL: `http://127.0.0.1:${enginePort}`,
      ITOP_USER: 'perf-service',
      ITOP_PASSWORD: 'stand-in',
      AUTH_REQUIRED: 'true',
      MFA_REQUIRED: 'off',
      SESSION_STORE: 'memory',
      LICENSING: 'off',
      ...o.env,
    },
  });
  children.push(bff);
  pipe(bff, 'bff');
  const stop = async () => {
    for (const c of children) c.kill();
    await sleep(300);
  };
  try {
    await waitFor(`http://127.0.0.1:${enginePort}/stats`);
    await waitFor(`http://127.0.0.1:${bffPort}/health`);
  } catch (error) {
    await stop();
    throw error;
  }
  return { bff: `http://127.0.0.1:${bffPort}`, engine: `http://127.0.0.1:${enginePort}`, bffPid: bff.pid, stop };
}
