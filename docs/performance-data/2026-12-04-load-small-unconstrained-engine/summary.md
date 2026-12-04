# Load test: 50 agents + 20 portal users

BFF http://127.0.0.1:4810; started 2026-12-04T03:49:09.157Z; ramp 60 s, warm-up 60 s, measured 4.0 min; think time 10 s mean; writes on.

Calls measured: 2501 (10.39/s). Errors (5xx, timeouts, refused): 3 (0.12 %, target < 0.1 %: FAIL). Sign-in failures: 0.

## Against the targets (docs/performance-targets.md)

| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| session | 93 | 59 ms | 1.79 s | 4.02 s | 50 ms / 100 ms | 0 | **FAIL** |
| read | 1883 | 264 ms | 3.92 s | 7.04 s | 500 ms / 1.00 s | 0 | **FAIL** |
| dashboard | 92 | 1.13 s | 7.08 s | 9.31 s | 1.50 s / 2.50 s | 0 | **FAIL** |
| search | 197 | 116 ms | 2.89 s | 6.68 s | 800 ms / 1.50 s | 0 | **FAIL** |
| write | 221 | 336 ms | 4.05 s | 7.58 s | 1.00 s / 2.00 s | 0 | **FAIL** |
| bulk | 3 | 124 ms | 420 ms | 420 ms | 10.0 s / 20.0 s | 3 | PASS |
| dashboard 90d | 12 | 1.09 s | 9.78 s | 9.78 s | 3.00 s / 5.00 s | 0 | **FAIL** |

## Per call

| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| export UserRequest 14d (csv) | bulk | 3 | 124 ms | 420 ms | 420 ms | 420 ms | 3 | 0 |
| dashboard 7d | dashboard | 92 | 1.13 s | 7.08 s | 9.31 s | 9.31 s | 0 | 0 |
| dashboard 90d | dashboard | 12 | 1.09 s | 9.78 s | 9.78 s | 9.78 s | 0 | 0 |
| record detail | read | 229 | 129 ms | 1.91 s | 5.97 s | 7.08 s | 0 | 0 |
| record history | read | 229 | 246 ms | 2.50 s | 9.07 s | 9.38 s | 0 | 0 |
| poll: bell count | read | 200 | 173 ms | 4.47 s | 6.80 s | 7.09 s | 0 | 0 |
| poll: nav counts | read | 200 | 181 ms | 4.44 s | 6.81 s | 7.09 s | 0 | 0 |
| portal: my open requests | read | 191 | 273 ms | 2.05 s | 7.98 s | 8.59 s | 0 | 0 |
| incidents: assigned to me | read | 176 | 330 ms | 5.17 s | 7.78 s | 7.99 s | 0 | 0 |
| list UserRequest | read | 162 | 167 ms | 2.97 s | 6.77 s | 6.94 s | 0 | 0 |
| portal: request detail | read | 116 | 175 ms | 2.58 s | 4.20 s | 5.38 s | 0 | 0 |
| list Incident open | read | 98 | 320 ms | 6.12 s | 9.56 s | 9.56 s | 0 | 0 |
| portal: catalogue | read | 96 | 158 ms | 4.13 s | 6.98 s | 6.98 s | 0 | 0 |
| nav counts | read | 93 | 695 ms | 4.41 s | 5.89 s | 5.89 s | 0 | 0 |
| bell count | read | 93 | 690 ms | 4.39 s | 5.88 s | 5.88 s | 0 | 0 |
| search Incident | search | 113 | 102 ms | 1.79 s | 6.35 s | 6.68 s | 0 | 0 |
| picker caller | search | 46 | 135 ms | 5.15 s | 7.23 s | 7.23 s | 0 | 0 |
| advanced search UserRequest | search | 38 | 125 ms | 2.27 s | 2.89 s | 2.89 s | 0 | 0 |
| auth/me | session | 93 | 59 ms | 1.79 s | 4.02 s | 4.02 s | 0 | 0 |
| incident: add log entry | write | 96 | 343 ms | 5.15 s | 8.00 s | 8.00 s | 0 | 0 |
| incident: create | write | 36 | 356 ms | 7.52 s | 7.58 s | 7.58 s | 0 | 0 |
| portal: create request | write | 31 | 358 ms | 2.66 s | 7.37 s | 7.37 s | 0 | 0 |
| incident: update | write | 30 | 203 ms | 2.48 s | 4.05 s | 4.05 s | 0 | 0 |
| portal: comment | write | 28 | 295 ms | 4.48 s | 8.90 s | 8.90 s | 0 | 0 |
