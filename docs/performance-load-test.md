# Load, soak and large-history tests (PRF-02, PRF-03, PRF-05)

How to run them, what the 2026-12-03 runs found, and what is still to run.
The targets they check are in [performance-targets.md](performance-targets.md);
the single-user measurements at 50,000 tickets are in
[performance.md](performance.md); database findings in
[performance-db-tuning.md](performance-db-tuning.md).

> **Never against production or a shared environment** without the owner's
> explicit yes, every time. The load test writes tickets. The runner refuses
> addresses that look like ours unless `LOAD_I_HAVE_PERMISSION=yes` is set.

## Status on 2026-12-04

On 2026-12-03 Docker Desktop on the test laptop stopped answering (C: had
~200 MB free and Docker's disk image lives on C:); on 2026-12-04 it was not
running at all, and the laptop had ~1.7 GB of free memory, too little to
install and seed a perf engine (14 min install, hours of seeding). So the
real stack (engine + MySQL in Docker) did not run, and:

| Task | What ran | What is left |
| --- | --- | --- |
| PRF-02 load test | Scripts for all three tiers. **Small tier run for 15 min** against the real BFF with a stand-in engine (a queue model of the engine's CPU, below). Fan-out of every screen measured; capacity per tier worked out from it | The same Small run against the real engine with the 50,000-ticket data; Medium and Large on a staging server sized per tier, not on the laptop |
| PRF-03 soak | Script and procedure. **1-hour soak** against the real BFF with the stand-in engine: BFF memory and error trend | 24 h against staging, real engine |
| PRF-05 large history | Generator (`backend/scripts/perf-history.mjs`) **run to 400,000 tickets / 20,000 CIs** on engine-shaped tables in a scratch MySQL; index findings | Run on a real perf engine to 2,000,000 / 100,000 and time the screens (`perf-measure.mjs`) |

### Follow-up items (2026-12-04, later)

| Task | Where |
| --- | --- |
| PRF-04 stress test, breaking point per tier | [performance-stress.md](performance-stress.md) |
| PRF-06 reporting on its own pool / read replica | [performance-reporting.md](performance-reporting.md) |
| ARC-17 / PRF-08 event intake through a durable queue | [performance-events.md](performance-events.md) |
| PRF-09 autoscaling test (not run: no cluster) | [performance-autoscaling.md](performance-autoscaling.md) |
| PRF-10 regression gate in CI | [performance-regression-gate.md](performance-regression-gate.md) |

## 1. The tools

| File | What it does |
| --- | --- |
| `backend/scripts/load/load-test.mjs` | The load and soak runner. Node 22+, no dependencies. Virtual users sign in (each its own session) and loop through the mix with think time; prints and writes the results, PASS / FAIL per class against the targets |
| `backend/scripts/load/mix.mjs` | The mix (below), the tiers, the targets in machine form |
| `backend/scripts/load/fake-itop.mjs` | A stand-in for the engine's REST endpoint, modelled as a queue of N cores × a service time, with `/stats` (calls served so far) for measuring fan-out. For testing the BFF on its own; says nothing about the real engine. It has no export script, so exports fail against it |
| `backend/scripts/perf-seed.mjs` | (existing) Seeds 50,000 tickets etc. through the engine's API, with the `perf.*` accounts the load test signs in as |
| `backend/scripts/perf-history.mjs` | Grows that data to millions of tickets by cloning rows inside MySQL |
| `backend/scripts/perf-measure.mjs` | (existing) Times each screen one call at a time |
| `ops/perf/db-review.sql` | Database review before / after a run |

k6 was considered; the runner is plain Node instead so it runs anywhere the
BFF does, with nothing to install or download, and reuses the BFF's own
sign-in. Its output (p50/p95/p99 per call, errors, a time series) is what k6
would give.

## 2. The mix

Per **agent**, after signing in: the home screen, then a screen every
10 s on average (exponential think time, 1–50 s), chosen by weight; plus the
badge polling the open app does every 60 s (nav counts, bell count).

| Screen | Weight | BFF calls | Engine calls (measured) |
| --- | ---: | --- | ---: |
| Home (dashboard 7 d, nav counts, bell, session) | 8 | 4 in parallel | **23** |
| My queue (incidents assigned to me) | 15 | 1 | 2 |
| Team list (user requests, pages 1–5) | 14 | 1 | 1 |
| Open incidents | 8 | 1 | 2 |
| Open a ticket (detail + history) | 20 | 2 | 3 |
| Search (free text) | 10 | 1 | 1 |
| Advanced search | 3 | 1 | 1 |
| Picker type-ahead | 4 | 1 | 1 |
| Add a case-log entry | 8 | 1 | 4 |
| Change urgency | 3 | 1 | 4 |
| Create an incident | 3 | 1 | 4 |
| Dashboard 90 d | 1 | 1 | 19 |
| Export 14 days (CSV) | 0.5 | 1 | ~5 |
| *Polling, every 60 s* | | 2 | 4 |

About one action in six is a write. Sign-in costs 5 engine calls.

Per **portal user**: my open requests 40, catalogue 20, a request's detail 25,
new request 8, comment 7 (2–3 engine calls each).

Tiers (`--tier`): Small 50 agents + 20 portal users, Medium 250 + 60, Large
1,000 + 200. Accounts: `perf.agent001…` and `perf.user002…` from perf-seed
(300 and 200 of them); past that, virtual users share accounts, each with its
own session.

### What the mix costs the engine

Weighted by the mix, an agent action costs **4.1 engine calls**, and the
home screen alone is 46 % of them (23 calls for 8 % of actions). With ~6
actions a minute plus polling, one active agent makes **~0.5 engine calls a
second**:

| Tier | Engine calls/s | Engine CPU at ~0.1 s a call |
| --- | ---: | ---: |
| Small (50) | ~24 | ~2.4 cores |
| Medium (250) | ~120 | ~12 cores |
| Large (1,000) | ~480 | ~48 cores |

This is the sizing rule the tiers in performance-targets.md follow, and why
the Large tier needs several engine servers. Cutting the home screen's fan-out
(a short cache of the dashboard overview per tenant, or fewer, larger
queries) is the single biggest saving available.

## 3. Running it

### The stack

A BFF with `MFA_REQUIRED=off` (the virtual users cannot type codes) and
`AUTH_REQUIRED=true`, on an engine seeded by perf-seed (performance.md,
section 8, steps 0–4). Give the BFF its own port (here 4810).

### Load test (PRF-02)

```bash
cd backend
LOAD_PASSWORD=<perf.* password> node scripts/load/load-test.mjs http://127.0.0.1:4810 \
  --tier small --duration 15m --ramp 2m --warmup 2m --interval 1m \
  --pid <BFF pid> --docker arcus-perf-itop-1,arcus-perf-db-1 \
  --out ../docs/performance-data/<date>-load-small
```

- `--pid` samples the BFF's memory, `--docker` the containers' CPU and memory,
  every `--interval`.
- `--no-writes` for a read-only run (e.g. against a copy of real data).
- `--agents`, `--portal`, `--think` override the tier.
- Before: `CALL sys.ps_truncate_all_tables(FALSE);` on MySQL; after: run
  `ops/perf/db-review.sql`.

The first bottleneck is the first of these to go wrong as load rises: the
engine's CPU (look at the `itop` container's CPU % in `timeseries.csv`), the
BFF's event loop (BFF CPU near 100 % of one core while the engine idles),
MySQL (db CPU, slow log), or errors (5xx, timeouts).

### Soak (PRF-03)

The same runner, for longer, with a coarser interval:

```bash
LOAD_PASSWORD=... node scripts/load/load-test.mjs http://<staging BFF> \
  --tier small --duration 24h --ramp 5m --warmup 10m --interval 5m \
  --pid <BFF pid> --docker <bff>,<itop>,<db> --out ../docs/performance-data/<date>-soak
```

Run it in the background (`nohup … &` or a `screen` session), with the
staging stack's normal cron and backups on. Ctrl-C stops early and still
writes the report. Pass / fail is read from `timeseries.csv` against the soak
targets: the last hour's BFF memory and p95 within 15 % / 20 % of the second
hour's, no hour over 0.5 % errors, no container restart
(`docker inspect -f '{{.RestartCount}}'`), and the slow log not growing.

The writes it makes add up (about 3,000 tickets and 8,000 case-log entries a
day at the Small tier): run it on a staging copy, not on data anyone uses.

### Large history (PRF-05)

On a perf engine seeded by perf-seed (never `itop_prod`):

```bash
cd backend
node scripts/perf-history.mjs --tickets 2000000 --cis 100000 --years 2 \
  | docker exec -i arcus-perf-db-1 mysql -uroot -p<root> itop_perf
```

- Copies of the seeded tickets, CI links and history, with new ids, dates
  spread back over `--years`, closed when older than 30 days, refs `R-H…`.
  CIs get names `…-H<k>`. Column lists come from the live schema.
- Re-running with bigger numbers adds copies; with the same numbers, nothing.
- It stops unless the database name contains "perf".
- Disk: ~4–5 GB per million tickets with history and indexes; the buffer pool
  should be sized to match for the timings to mean anything.
- Then `perf-measure.mjs` (performance.md, step 5) and `db-review.sql`, and
  compare with the 50,000-ticket numbers.

## 4. Results, 2026-12-03 and 2026-12-04

### Set-up

| | |
| --- | --- |
| Machine | The laptop of performance.md (i5-10210U, 4 cores / 8 threads, 15.8 GB), **shared**: other sessions' test runners and dev servers kept it at **80–100 % CPU** during the runs, with 1–3 GB of free memory |
| BFF | This branch, `NODE_ENV=production`, `node --import tsx src/index.ts`, memory sessions, `MFA_REQUIRED=off`, port 4810 |
| Engine | `fake-itop.mjs`: 4 "cores" × 70 ms a call (≈ 57 calls/s at most), the engine of a 4-vCPU Small server; answers cached so the stand-in itself is never the limit |
| Load | `load-test.mjs --tier small`: 50 agents + 20 portal users, think time 10 s, writes on |

Raw data: `docs/performance-data/2026-12-04-*/` (summary.md, summary.json,
timeseries.csv) and `2026-12-03-fanout.csv`.

### Small tier, 15 minutes (PRF-02)

`2026-12-04-load-small-model`: 2 min ramp, 2 min warm-up, 11 min measured.

| | Result |
| --- | --- |
| Throughput | **10.2 BFF calls/s** steady (the model predicts ~10 for 70 users), **~27 engine calls/s** |
| Errors | **0** apart from the CSV export (12 of 12), which calls an engine script the stand-in does not have: a gap in the stand-in, not in the BFF |
| BFF memory | 260–360 MB, flat after the ramp |
| Medians | Reads 375 ms, search 209 ms, writes 405 ms, dashboard 7 d 1.49 s, session 69 ms |
| p95 | Reads 2.64 s, search 2.59 s, writes 3.59 s, dashboard 7 d 4.28 s: **over the targets** (500 ms / 800 ms / 1 s / 1.5 s) |

| Class | Calls | p50 | p95 | p99 | Target p95 | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| read | 5,059 | 375 ms | 2.64 s | 4.97 s | 500 ms | FAIL |
| search | 532 | 209 ms | 2.59 s | 5.02 s | 800 ms | FAIL |
| write | 626 | 405 ms | 3.59 s | 6.59 s | 1 s | FAIL |
| session | 245 | 69 ms | 996 ms | 2.15 s | 50 ms | FAIL |
| dashboard 7 d | 243 | 1.49 s | 4.28 s | 7.58 s | 1.5 s | FAIL |
| dashboard 90 d | 29 | 1.42 s | 2.77 s | 4.01 s | 3 s | PASS |

### Where the tail comes from

Two causes, separated by a second run with an engine that never queues
(`2026-12-04-load-small-unconstrained-engine`, 200 "cores"):

1. **Bursts at the engine (real, from the BFF's fan-out).** With 4 cores the
   stand-in averaged ~47 % busy, yet queued **30–75 calls** at its peaks: a
   home screen puts ~20 calls on it at once, and two or three agents landing
   on it together fill every core for a second. This is the **first
   bottleneck** the design itself has, and it would show on a real engine of
   the same size.
2. **The laptop starving the BFF (an artifact of this machine).** With the
   unconstrained engine the tail did not shrink: p95 1–4 s, and `/health`
   (no work at all) answered in 10 ms at the median but **1.03 s at p95 and
   2.4 s at p99**. The BFF used only 25–75 % of one core while the machine
   sat at 80–100 % CPU, so the process was waiting for a CPU, not working.
   These p95 numbers are not the BFF's own; they need a quiet server.

What the runs do measure about the BFF:

- **CPU per call: ~40 ms** (0.4 of a core at 10 calls/s) with the stand-in's
  data. One Node process therefore tops out around **25 BFF calls/s**: enough
  for Small (10/s), two to three processes for Medium (~50/s), and 8–10 for
  Large (~200/s), behind the load balancer of the Large tier. To be checked on
  a quiet server; the stand-in's rows are fuller than real ones, so this is
  an upper bound.
- **Memory: 260–360 MB** with 70 sessions, flat.
- **No errors, no timeouts, no rate-limit refusals** in 6,700 calls.

### What to do about it

| # | Action | Effect | Who / when |
| --- | --- | --- | --- |
| 1 | Cache the dashboard overview per tenant and range for 30–60 s, or split its 19 engine calls into fewer | Removes ~45 % of all engine calls and the bursts behind the tail | Product backlog: the biggest single win |
| 2 | Set `ITOP_MAX_CONCURRENCY` to 2 × the engine's vCPUs | Bursts queue in the BFF in order, cancelled requests drop out, the engine keeps running at full speed | Operator, after a real-engine run confirms the value |
| 3 | Size the engine by the table in section 2 (~0.5 engine calls/s per active agent) | | Per tier |
| 4 | Run the BFF as 2+ processes from Medium up | Event-loop headroom | Deployment (the Large tier already has 2 app servers) |
| 5 | Re-run Small against the real engine on a quiet machine | Real p95 against the targets | Next performance pass |

### Soak, 1 hour (PRF-03)

Small tier (50 agents + 20 portal users), 60 minutes against the real BFF
and the stand-in engine (4 cores × 70 ms), 2026-12-04 04:00–05:00 UTC.
Data: `docs/performance-data/2026-12-04-soak-1h-model/`.

| Minute | Calls/s | p50 | p95 | p99 | Errors | BFF memory |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 8.88 | 1.10 s | 3.86 s | 5.28 s | 2 | 320 MB |
| 10 | 10.12 | 322 ms | 2.13 s | 3.48 s | 6 | 322 MB |
| 15 | 10.58 | 296 ms | 2.21 s | 3.42 s | 6 | 301 MB |
| 20 | 10.71 | 175 ms | 843 ms | 1.48 s | 9 | 305 MB |
| 25 | 10.47 | 187 ms | 1.68 s | 4.33 s | 8 | 270 MB |
| 30 | 10.36 | 192 ms | 1.35 s | 2.40 s | 3 | 244 MB |
| 35 | 9.99 | 480 ms | 2.64 s | 4.19 s | 12 | 242 MB |
| 40 | 10.52 | 260 ms | 3.78 s | 7.84 s | 5 | 250 MB |
| 45 | 10.33 | 175 ms | 1.08 s | 2.05 s | 9 | 249 MB |
| 50 | 10.38 | 189 ms | 1.05 s | 2.05 s | 7 | 248 MB |
| 55 | 10.76 | 180 ms | 1.45 s | 5.10 s | 9 | 250 MB |
| 60 | 10.48 | 177 ms | 1.18 s | 2.07 s | 8 | 251 MB |

- **33,229 calls** (10.45/s), 0 sign-in failures, 0 rate-limit refusals.
- **Errors:** all 81 are the CSV export, which the stand-in cannot
  serve (no export script). Without them: **0 errors** in 33,148 calls.
- **Memory: no leak.** BFF RSS went from 320 MB to 242–251 MB after
  the first half hour and stayed there; it ended 22 % below where it
  started (target: within +15 %). **PASS.**
- **Latency: no drift.** 5-minute p95 swings between 0.84 s and 3.78 s
  with the laptop's other load, but the second half (p95 1.05–3.78 s,
  median 1.3 s) is no worse than the first (0.84–3.86 s, median 2.1 s).
  **PASS** on drift (target: last hour within +20 % of the first);
  the absolute p95 fails the read targets for the reasons in the
  Small-tier results above (engine bursts, a CPU-starved laptop).
- Over the whole hour, p50 reads 193 ms, dashboard 7 d p50 894 ms and
  p95 3.37 s; dashboard 90 d p95 2.55 s (PASS).
- Left: the 24-hour soak on staging against the real engine, where
  MySQL, the engine's PHP processes and the session store can show
  growth the stand-in cannot.

### Large history (PRF-05)

`perf-history.mjs` was run on a scratch MySQL 8.0.46 (data on D:) with
tables shaped like the engine's, from a template of 20,000 tickets
(40,000 history rows, 10,000 CI links) and 2,000 CIs:

| | |
| --- | --- |
| Result | **400,000 tickets, 20,000 CIs, 200,000 CI links, 800,000 history rows** |
| Time | 3 min 55 s for 19 ticket copies and 9 CI copies: **~1,700 tickets a second** with their links and history (each copy one transaction, 8–16 s) |
| Checks | Every copy's rows present in every table of its hierarchy (no orphans); refs `R-H<id>`; dates moved back evenly over 2 years; copies older than 30 days closed, recent ones as the template; CI links and history pointing at the new ids; a second run with the same numbers added nothing |
| Projection | 2,000,000 tickets with the engine's wider rows (case logs): roughly 30–60 minutes and ~8–10 GB of disk |

Findings at 400,000 tickets, with the queries the BFF's screens make (details in
[performance-db-tuning.md](performance-db-tuning.md), section 8):

- **Date windows read every ticket of the class**: the engine does not index
  `start_date`. A 7-day count took 2.7–3.4 s, against 5 ms with an index.
  This would be the first thing to break with history, long before 2 million
  tickets: the 7-day dashboard is on every agent's home screen.
- **Open queues read the whole class table**: the per-class `status` is not
  indexed. 0.8 s → 0.22 s with an index.
- Hand-made indexes are removed by the engine's setup at the next upgrade, so
  they are declared in `itop-extensions/arcus-perf-indexes/` (not installed
  yet).
- Lists in the engine's default order, record detail and history (by
  `objkey`, indexed) are unaffected by volume.

Left for the real run: the screens' times at 2,000,000 tickets with and
without the index extension, and the dashboard at that volume (its window
scans grow with the window's size, not with the history, if the index is in).
