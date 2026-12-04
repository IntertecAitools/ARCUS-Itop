# Load test: 20 agents + 8 portal users

BFF http://127.0.0.1:4820; started 2026-12-04T07:47:58.121Z; ramp 30 s, warm-up 30 s, measured 2.1 min; think time 10 s mean; writes on.

Calls measured: 482 (3.76/s). Errors (5xx, timeouts, refused): 0 (0.00 %, target < 0.1 %: PASS). Sign-in failures: 0.

## Against the targets (docs/performance-targets.md)

| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| read | 365 | 516 ms | 7.11 s | 12.4 s | 500 ms / 1.00 s | 0 | **FAIL** |
| write | 42 | 924 ms | 10.3 s | 13.7 s | 1.00 s / 2.00 s | 0 | **FAIL** |
| session | 16 | 108 ms | 6.91 s | 6.91 s | 50 ms / 100 ms | 0 | **FAIL** |
| dashboard | 16 | 2.56 s | 13.4 s | 13.4 s | 1.50 s / 2.50 s | 0 | **FAIL** |
| search | 41 | 103 ms | 3.76 s | 11.9 s | 800 ms / 1.50 s | 0 | **FAIL** |
| dashboard 90d | 2 | 1.37 s | 1.72 s | 1.72 s | 3.00 s / 5.00 s | 0 | PASS |

## Per call

| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard 7d | dashboard | 16 | 2.56 s | 13.4 s | 13.4 s | 13.4 s | 0 | 0 |
| dashboard 90d | dashboard | 2 | 1.37 s | 1.72 s | 1.72 s | 1.72 s | 0 | 0 |
| record detail | read | 43 | 222 ms | 8.28 s | 11.6 s | 11.6 s | 0 | 0 |
| record history | read | 43 | 563 ms | 11.0 s | 14.2 s | 14.2 s | 0 | 0 |
| incidents: assigned to me | read | 40 | 299 ms | 3.59 s | 8.88 s | 8.88 s | 0 | 0 |
| poll: bell count | read | 40 | 457 ms | 3.59 s | 6.73 s | 6.73 s | 0 | 0 |
| poll: nav counts | read | 40 | 451 ms | 3.59 s | 6.69 s | 6.69 s | 0 | 0 |
| list UserRequest | read | 35 | 283 ms | 3.49 s | 8.76 s | 8.76 s | 0 | 0 |
| portal: my open requests | read | 34 | 325 ms | 11.0 s | 14.1 s | 14.1 s | 0 | 0 |
| list Incident open | read | 23 | 352 ms | 4.68 s | 10.4 s | 10.4 s | 0 | 0 |
| portal: request detail | read | 22 | 206 ms | 3.40 s | 12.4 s | 12.4 s | 0 | 0 |
| bell count | read | 16 | 1.92 s | 12.4 s | 12.4 s | 12.4 s | 0 | 0 |
| nav counts | read | 16 | 1.92 s | 12.4 s | 12.4 s | 12.4 s | 0 | 0 |
| portal: catalogue | read | 13 | 191 ms | 8.67 s | 8.67 s | 8.67 s | 0 | 0 |
| search Incident | search | 21 | 94 ms | 3.76 s | 11.9 s | 11.9 s | 0 | 0 |
| advanced search UserRequest | search | 11 | 114 ms | 3.35 s | 3.35 s | 3.35 s | 0 | 0 |
| picker caller | search | 9 | 453 ms | 8.40 s | 8.40 s | 8.40 s | 0 | 0 |
| auth/me | session | 16 | 108 ms | 6.91 s | 6.91 s | 6.91 s | 0 | 0 |
| incident: add log entry | write | 17 | 1.24 s | 13.7 s | 13.7 s | 13.7 s | 0 | 0 |
| incident: update | write | 8 | 345 ms | 10.3 s | 10.3 s | 10.3 s | 0 | 0 |
| portal: comment | write | 7 | 333 ms | 2.67 s | 2.67 s | 2.67 s | 0 | 0 |
| incident: create | write | 5 | 979 ms | 2.33 s | 2.33 s | 2.33 s | 0 | 0 |
| portal: create request | write | 5 | 252 ms | 3.42 s | 3.42 s | 3.42 s | 0 | 0 |
