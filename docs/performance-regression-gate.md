# Performance regression gate (PRF-10)

Every pull request and every push to main runs a short, fixed load test in CI
and **fails the build when any API call class's p95 is more than 20 % worse
than the stored baseline**. Releases are built from main, and main is only
reached through a green PR, so a regression blocks the release.

## What runs

CI job **Performance gate** (`.github/workflows/ci.yml`, `perf-gate`):

```bash
cd backend
npm run perf:gate -- --out perf-out     # scripts/load/ci-perf.mjs
```

1. Starts the stand-in stack (`scripts/load/stack.mjs`): `fake-itop.mjs` as the
   engine (4 cores × 40 ms a call) and the real BFF from the PR's code
   (`NODE_ENV=production`, memory sessions, MFA off).
2. Runs `load-test.mjs` with fixed settings: 20 agents + 8 portal users,
   think time 5 s, seed 7, ramp 30 s, warm-up 30 s, 3 minutes measured. The
   mix is the one in `mix.mjs` (reads, search, writes, dashboards, sign-in).
3. `perf-gate.mjs` compares the run's `summary.json` with
   `docs/performance-data/baseline/ci-gate.json` and writes the table to the
   job summary. The run is uploaded as the `perf-gate` artifact.

## The rule

| | Fails when |
| --- | --- |
| Each call class (session, read, search, write, dashboard, dashboard 90d, signin, bulk) | p95 > baseline p95 × 1.2 **and** at least 50 ms worse |
| A class in the baseline that is missing from the run | always (a screen stopped being exercised) |
| Error rate | > 0.1 % of calls (the target in performance-targets.md) |
| A class with fewer than 30 calls in either run | never judged, only shown (too few for a p95) |

The 50 ms floor keeps a 20 ms call that becomes 30 ms (+50 %, noise) from
failing the build. Change the limits with `--tolerance`, `--min-delta-ms`,
`--min-calls`, `--max-error-rate`.

## What it catches, what it cannot

Catches: the BFF making more engine calls per screen (the engine is a fixed
queue, so extra calls show as queueing), more CPU per call, a slow hot path,
new errors or timeouts.

Cannot: the real engine or MySQL getting slower, slow queries on large data.
Those are the load test against the real stack and the large-history run
(performance-load-test.md), before each release.

## The baseline

`docs/performance-data/baseline/ci-gate.json`: per class n, p50, p95, p99,
plus totals.

- **The baseline in this PR was recorded on the shared test laptop**, which is
  slower than a CI runner (it sat at 100 % CPU from other work). CI runs will
  mostly be faster, so the gate will not cry wolf, but it is also looser
  than it should be. **After this PR's first CI run, take `summary.json` from
  the `perf-gate` artifact and make it the baseline** (below), so CI compares
  with CI.
- Updating it after an accepted change (a feature that legitimately costs
  more):

  ```bash
  cd backend
  node scripts/load/perf-gate.mjs perf-out/summary.json --update   # or: npm run perf:gate -- --update
  git add ../docs/performance-data/baseline/ci-gate.json
  ```

  Say why in the PR. A baseline change is reviewed like code.
- GitHub's hosted runners vary by ±10–15 % run to run. If the gate flaps,
  re-run the job once; if it fails twice, it is real.

## Tests

`backend/test/perf-gate.test.ts`: within 20 % passes; +30 % and +120 ms fails;
+100 % but only +20 ms passes; a missing class fails; 0.5 % errors fail; a class
with 10 calls is not judged.
