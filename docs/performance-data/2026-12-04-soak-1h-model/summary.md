# Load test: 50 agents + 20 portal users

BFF http://127.0.0.1:4810; started 2026-12-04T04:00:05.889Z; ramp 120 s, warm-up 300 s, measured 53.0 min; think time 10 s mean; writes on.

Calls measured: 33229 (10.45/s). Errors (5xx, timeouts, refused): 81 (0.24 %, target < 0.1 %: FAIL). Sign-in failures: 0.

## Against the targets (docs/performance-targets.md)

| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| read | 24764 | 193 ms | 1.60 s | 3.80 s | 500 ms / 1.00 s | 0 | **FAIL** |
| session | 1238 | 15 ms | 561 ms | 1.53 s | 50 ms / 100 ms | 0 | **FAIL** |
| search | 2623 | 97 ms | 1.09 s | 2.87 s | 800 ms / 1.50 s | 0 | **FAIL** |
| bulk | 81 | 5 ms | 323 ms | 4.65 s | 10.0 s / 20.0 s | 81 | PASS |
| dashboard | 1238 | 894 ms | 3.37 s | 6.93 s | 1.50 s / 2.50 s | 0 | **FAIL** |
| write | 3129 | 254 ms | 1.94 s | 4.54 s | 1.00 s / 2.00 s | 0 | **FAIL** |
| dashboard 90d | 156 | 823 ms | 2.55 s | 4.40 s | 3.00 s / 5.00 s | 0 | PASS |

## Per call

| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| export UserRequest 14d (csv) | bulk | 81 | 5 ms | 323 ms | 4.65 s | 4.65 s | 81 | 0 |
| dashboard 7d | dashboard | 1238 | 894 ms | 3.37 s | 6.93 s | 9.96 s | 0 | 0 |
| dashboard 90d | dashboard | 156 | 823 ms | 2.55 s | 4.40 s | 5.94 s | 0 | 0 |
| record detail | read | 3120 | 97 ms | 1.23 s | 2.94 s | 5.81 s | 0 | 0 |
| record history | read | 3120 | 211 ms | 1.85 s | 4.43 s | 9.33 s | 0 | 0 |
| poll: nav counts | read | 2650 | 141 ms | 1.35 s | 2.99 s | 7.06 s | 0 | 0 |
| poll: bell count | read | 2650 | 157 ms | 1.36 s | 2.99 s | 7.20 s | 0 | 0 |
| portal: my open requests | read | 2414 | 211 ms | 1.92 s | 5.27 s | 9.10 s | 0 | 0 |
| incidents: assigned to me | read | 2280 | 217 ms | 1.78 s | 4.33 s | 9.42 s | 0 | 0 |
| list UserRequest | read | 2171 | 97 ms | 1.17 s | 2.97 s | 6.32 s | 0 | 0 |
| portal: request detail | read | 1480 | 98 ms | 1.08 s | 2.99 s | 6.46 s | 0 | 0 |
| nav counts | read | 1238 | 548 ms | 2.27 s | 4.55 s | 6.67 s | 0 | 0 |
| bell count | read | 1238 | 555 ms | 2.28 s | 4.63 s | 6.67 s | 0 | 0 |
| list Incident open | read | 1222 | 212 ms | 1.79 s | 4.41 s | 8.41 s | 0 | 0 |
| portal: catalogue | read | 1181 | 113 ms | 1.18 s | 2.67 s | 5.85 s | 0 | 0 |
| search Incident | search | 1535 | 97 ms | 1.06 s | 2.75 s | 6.94 s | 0 | 0 |
| picker caller | search | 621 | 97 ms | 1.11 s | 2.64 s | 6.39 s | 0 | 0 |
| advanced search UserRequest | search | 467 | 99 ms | 1.10 s | 3.60 s | 5.51 s | 0 | 0 |
| auth/me | session | 1238 | 15 ms | 561 ms | 1.53 s | 3.18 s | 0 | 0 |
| incident: add log entry | write | 1220 | 242 ms | 1.94 s | 4.77 s | 9.68 s | 0 | 0 |
| portal: create request | write | 525 | 217 ms | 1.97 s | 5.08 s | 10.5 s | 0 | 0 |
| incident: update | write | 489 | 243 ms | 1.71 s | 3.38 s | 7.92 s | 0 | 0 |
| incident: create | write | 460 | 248 ms | 1.68 s | 3.21 s | 6.35 s | 0 | 0 |
| portal: comment | write | 435 | 312 ms | 2.37 s | 4.72 s | 7.71 s | 0 | 0 |
