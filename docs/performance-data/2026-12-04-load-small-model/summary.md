# Load test: 50 agents + 20 portal users

BFF http://127.0.0.1:4810; started 2026-12-04T03:32:53.843Z; ramp 120 s, warm-up 120 s, measured 11.0 min; think time 10 s mean; writes on.

Calls measured: 6746 (10.18/s). Errors (5xx, timeouts, refused): 12 (0.18 %, target < 0.1 %: FAIL). Sign-in failures: 0.

## Against the targets (docs/performance-targets.md)

| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| read | 5059 | 375 ms | 2.64 s | 4.97 s | 500 ms / 1.00 s | 0 | **FAIL** |
| search | 532 | 209 ms | 2.59 s | 5.02 s | 800 ms / 1.50 s | 0 | **FAIL** |
| write | 626 | 405 ms | 3.59 s | 6.59 s | 1.00 s / 2.00 s | 0 | **FAIL** |
| session | 245 | 69 ms | 996 ms | 2.15 s | 50 ms / 100 ms | 0 | **FAIL** |
| dashboard | 243 | 1.49 s | 4.28 s | 7.58 s | 1.50 s / 2.50 s | 0 | **FAIL** |
| dashboard 90d | 29 | 1.42 s | 2.77 s | 4.01 s | 3.00 s / 5.00 s | 0 | PASS |
| bulk | 12 | 152 ms | 2.55 s | 2.55 s | 10.0 s / 20.0 s | 12 | PASS |

## Per call

| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| export UserRequest 14d (csv) | bulk | 12 | 152 ms | 2.55 s | 2.55 s | 2.55 s | 12 | 0 |
| dashboard 7d | dashboard | 243 | 1.49 s | 4.28 s | 7.58 s | 7.86 s | 0 | 0 |
| dashboard 90d | dashboard | 29 | 1.42 s | 2.77 s | 4.01 s | 4.01 s | 0 | 0 |
| record detail | read | 624 | 172 ms | 2.27 s | 3.34 s | 5.83 s | 0 | 0 |
| record history | read | 623 | 315 ms | 3.16 s | 5.80 s | 7.64 s | 0 | 0 |
| poll: nav counts | read | 549 | 267 ms | 2.40 s | 4.38 s | 5.79 s | 0 | 0 |
| poll: bell count | read | 549 | 275 ms | 2.42 s | 4.38 s | 5.80 s | 0 | 0 |
| portal: my open requests | read | 509 | 380 ms | 3.10 s | 5.13 s | 8.01 s | 0 | 0 |
| incidents: assigned to me | read | 499 | 440 ms | 3.44 s | 6.32 s | 7.74 s | 0 | 0 |
| list UserRequest | read | 450 | 167 ms | 2.10 s | 4.14 s | 6.39 s | 0 | 0 |
| portal: request detail | read | 316 | 204 ms | 2.27 s | 3.32 s | 5.80 s | 0 | 0 |
| nav counts | read | 244 | 939 ms | 2.91 s | 5.28 s | 6.52 s | 0 | 0 |
| bell count | read | 244 | 943 ms | 2.92 s | 5.28 s | 6.52 s | 0 | 0 |
| portal: catalogue | read | 243 | 204 ms | 2.19 s | 3.30 s | 5.64 s | 0 | 0 |
| list Incident open | read | 209 | 321 ms | 3.03 s | 4.28 s | 7.86 s | 0 | 0 |
| search Incident | search | 314 | 266 ms | 2.58 s | 5.20 s | 5.49 s | 0 | 0 |
| picker caller | search | 141 | 161 ms | 2.74 s | 3.95 s | 4.98 s | 0 | 0 |
| advanced search UserRequest | search | 77 | 203 ms | 2.59 s | 5.75 s | 5.75 s | 0 | 0 |
| auth/me | session | 245 | 69 ms | 996 ms | 2.15 s | 3.18 s | 0 | 0 |
| incident: add log entry | write | 244 | 450 ms | 3.46 s | 5.61 s | 6.83 s | 0 | 0 |
| portal: create request | write | 105 | 386 ms | 3.28 s | 6.66 s | 7.58 s | 0 | 0 |
| incident: update | write | 104 | 330 ms | 2.74 s | 4.09 s | 4.89 s | 0 | 0 |
| incident: create | write | 95 | 318 ms | 3.47 s | 7.57 s | 7.57 s | 0 | 0 |
| portal: comment | write | 78 | 560 ms | 5.23 s | 7.84 s | 7.84 s | 0 | 0 |
