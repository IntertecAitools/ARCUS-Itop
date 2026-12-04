# Event ingestion, tier small

**Stand-in engine** (fake-itop.mjs, 4 cores × 70 ms) and one real BFF process with an in-memory queue, on the shared test laptop. Not real-engine numbers.

Storm: 200 events/s offered for 120 s in batches of 50, 50 distinct faults; worker every 500 ms, 500 a batch, background lane cap 2.

| | Result |
| --- | --- |
| Accepted | **183.3 events/s** (22000 of 22000); ingest p50 28 ms, p95 506 ms |
| Refused (429, back-pressure) | 0 |
| Errors | 0 |
| Processed by the worker | 18200 events into **50 incidents** and 1800 case-log entries: 9.8 events per engine write |
| Drain rate | not drained in time events/s; queue empty – s after the storm began; peak depth 17300 |

## Agent list read (one a second) before, during and after

| Phase | Reads | p50 | p95 | Errors |
| --- | ---: | ---: | ---: | ---: |
| before | 26 | 89 ms | 443 ms | 0 |
| during | 88 | 99 ms | 863 ms | 0 |
| after | 269 | 93 ms | 547 ms | 0 |
