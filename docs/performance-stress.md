# Stress test: breaking point and first bottleneck per tier (PRF-04)

**Status on 2026-12-04:** the stress runner is built and was run for the Small
tier against the **stand-in engine** on the shared test laptop. The laptop,
not the product, broke first: other work held it at 100 % CPU, and the BFF
process was starved (its no-op `/health` took 1.4 s at p95) while the stand-in
engine sat 30 % busy. So the run proves the runner and gives the laptop's
limit. The per-tier breaking points below are **modelled** from the measured
fan-out and CPU per call (PR #92), and are to be confirmed on a quiet server
with the real engine. No real-engine number is in this document: Docker
Desktop did not answer on the laptop all day.

## The tool

`backend/scripts/load/stress-test.mjs` (`npm run perf:stress`). It raises the
load step by step with the load test's own mix (`mix.mjs`), and samples while
each step runs:

| Signal | Source | Meaning when it goes bad |
| --- | --- | --- |
| Engine busy %, engine queue | stand-in `/stats`, or `--docker <engine container>` CPU | Engine CPU is the limit (busy ≥ 90 %), or the screens' fan-out queues at the engine in bursts (queue > cores) |
| BFF `/health` p95 | the BFF | `/health` does no work: slow means the BFF's event loop is saturated or the process is starved of CPU |
| BFF lane queues | `/health/lanes` | Calls waiting in the BFF behind a cap (`ITOP_*_MAX_CONCURRENCY`) |
| Errors, p95 per class | the load runner | |

A step **breaks** when errors pass 1 %, read p95 passes 5 s, or calls/s per
user fall below 70 % of the first step's. The bottleneck named is the most
decisive signal of the step: a starved BFF first (it spoils every other
number), then a saturated engine, then engine bursts, then a busy event loop.

```bash
cd backend
# Stand-in stack started by the script; engine cores per tier (4 / 8 / 16):
node scripts/load/stress-test.mjs --tier small  --steps 10,20,30,40,50,70,100,150 --step-duration 3m --out ../docs/performance-data/<date>-stress-small
node scripts/load/stress-test.mjs --tier medium --steps 50,100,150,200,250,300,400 --out …
node scripts/load/stress-test.mjs --tier large  --steps 200,400,600,800,1000,1200 --out …
# A real stack (staging), engine container sampled with docker stats:
LOAD_PASSWORD=… node scripts/load/stress-test.mjs --bff http://<staging>:4000 --docker arcus-itop-1 --steps … --out …
```

Output per run: `stress.md`, `stress.json`, and each step's load-test report
(`step-NNNN/summary.md`, `timeseries.csv`).

## Run, 2026-12-04, Small tier, stand-in engine

`docs/performance-data/2026-12-04-stress-small/`. Stand-in engine 4 cores ×
70 ms a call (≤ 57 engine calls/s), one BFF process, memory sessions, think
time 10 s, portal users 40 % of agents, 3-minute steps (1 min ramp + warm-up,
2 min measured). Host: the laptop of performance.md, **at 100 % CPU from other
sessions' work throughout**.

| Agents | Portal | Calls/s | Errors | Read p50 | Read p95 | Write p95 | Dashboard 7 d p95 | Engine busy | Engine queue p95 | BFF `/health` p95 | Result |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 10 | 4 | 2.5 | 0 % | 170 ms | 1.10 s | 753 ms | 2.10 s | 21 % | 0 | 255 ms | held (targets missed) |
| 20 | 8 | 3.8 | 0 % | 516 ms | 7.11 s | 10.3 s | 13.4 s | 30 % | 4 | 1.42 s | **broke**: read p95 7.1 s |

Reading it: at 20 agents the engine had 70 % of its capacity free and queued
at most 4 calls, yet reads took 7 s at p95. The time was spent waiting for the
BFF process to get a CPU. **First bottleneck on this host: the host CPU
(BFF starved).** An earlier attempt the same afternoon (steps 25/50) broke at
50 agents the same way (BFF `/health` p95 6 s, engine 66 % busy). PR #92's
Small run on the same laptop, on a quieter hour, held 50 agents with no errors
(p95 2.6 s). The machine's load, not the code, decides these numbers.

Medium and Large were not run: on a host that starves one BFF at 20 agents,
they would only measure the host again.

## Breaking points per tier, modelled

From the measured mix (performance-load-test.md, section 2): one active agent
makes **~0.5 engine calls/s** and **~0.15 BFF calls/s**; the real engine
spends **~0.1 s of CPU per call** (performance.md); the BFF spends **~40 ms of
CPU per call**, so one Node process tops out near **25 BFF calls/s**.

| Tier (server) | Engine capacity | Engine saturates at | BFF capacity | First bottleneck | Breaking point (modelled) |
| --- | --- | ---: | --- | --- | --- |
| Small (4 vCPU, one VM) | ~40 calls/s if the engine had all 4 vCPU; ~30 with the BFF and MySQL beside it | **~60–80 agents** | 1 process ≈ 170 users | **Engine CPU**, with fan-out bursts at the home screen showing first as p95 over target from ~40–50 agents | ~70 agents (errors and timeouts past this) |
| Medium (8 vCPU, or app + DB on 2 × 4) | ~60–80 calls/s | **~120–160 agents** (tier asks 250) | 1 process ≈ 170 users; 2 processes ≈ 340 | **Engine CPU**: the tier as sized does not reach 250 active agents | ~150 agents; 250 needs ~12 engine cores or the dashboard cache |
| Large (2 × 8 vCPU app, 8 vCPU DB) | ~160 calls/s on 16 app vCPUs | **~300 agents** (tier asks 1,000) | needs ~6–8 BFF processes for 1,000 | **Engine CPU** (engine fleet), then MySQL | ~300 agents; 1,000 needs an engine fleet of ~48 cores (performance-load-test.md) or the dashboard cache |

The single change that moves every tier's breaking point most: caching the
dashboard overview per tenant and range for 30–60 s (it is 46 % of engine
calls), then `ITOP_MAX_CONCURRENCY` ≈ 2 × engine vCPUs so bursts queue in the
BFF in order. With the cache, the model gives ~0.27 engine calls/s per agent,
nearly doubling each breaking point.

## Still to run

| Run | Where | What it settles |
| --- | --- | --- |
| Small stress, real engine with the 50,000-ticket data | A quiet 4 vCPU / 8 GB VM (not the shared laptop) | The Small breaking point and its bottleneck for real |
| Medium and Large stress | Staging servers sized per tier | Same per tier; MySQL's share at Large |
| After the dashboard cache lands | Same | How far the cache moves each breaking point |
