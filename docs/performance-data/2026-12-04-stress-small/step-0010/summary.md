# Load test: 10 agents + 4 portal users

BFF http://127.0.0.1:4820; started 2026-12-04T07:44:55.074Z; ramp 30 s, warm-up 30 s, measured 2.0 min; think time 10 s mean; writes on.

Calls measured: 303 (2.47/s). Errors (5xx, timeouts, refused): 0 (0.00 %, target < 0.1 %: PASS). Sign-in failures: 0.

## Against the targets (docs/performance-targets.md)

| Class | Calls | p50 | p95 | p99 | Target p95 / p99 | Errors | Result |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| write | 22 | 211 ms | 753 ms | 940 ms | 1.00 s / 2.00 s | 0 | PASS |
| read | 223 | 170 ms | 1.10 s | 1.24 s | 500 ms / 1.00 s | 0 | **FAIL** |
| search | 32 | 81 ms | 120 ms | 860 ms | 800 ms / 1.50 s | 0 | PASS |
| session | 13 | 21 ms | 221 ms | 221 ms | 50 ms / 100 ms | 0 | **FAIL** |
| dashboard | 13 | 1.02 s | 2.10 s | 2.10 s | 1.50 s / 2.50 s | 0 | **FAIL** |

## Per call

| Call | Class | Calls | p50 | p95 | p99 | Max | Errors | 4xx |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard 7d | dashboard | 13 | 1.02 s | 2.10 s | 2.10 s | 2.10 s | 0 | 0 |
| record detail | read | 29 | 87 ms | 347 ms | 402 ms | 402 ms | 0 | 0 |
| record history | read | 29 | 181 ms | 712 ms | 1.13 s | 1.13 s | 0 | 0 |
| incidents: assigned to me | read | 23 | 182 ms | 1.14 s | 1.26 s | 1.26 s | 0 | 0 |
| portal: my open requests | read | 23 | 176 ms | 1.12 s | 1.17 s | 1.17 s | 0 | 0 |
| poll: nav counts | read | 20 | 97 ms | 576 ms | 689 ms | 689 ms | 0 | 0 |
| poll: bell count | read | 20 | 95 ms | 586 ms | 691 ms | 691 ms | 0 | 0 |
| list UserRequest | read | 18 | 80 ms | 987 ms | 987 ms | 987 ms | 0 | 0 |
| portal: catalogue | read | 14 | 94 ms | 124 ms | 124 ms | 124 ms | 0 | 0 |
| bell count | read | 13 | 833 ms | 1.24 s | 1.24 s | 1.24 s | 0 | 0 |
| nav counts | read | 13 | 832 ms | 1.24 s | 1.24 s | 1.24 s | 0 | 0 |
| list Incident open | read | 11 | 192 ms | 780 ms | 780 ms | 780 ms | 0 | 0 |
| portal: request detail | read | 10 | 96 ms | 629 ms | 629 ms | 629 ms | 0 | 0 |
| search Incident | search | 16 | 81 ms | 109 ms | 109 ms | 109 ms | 0 | 0 |
| advanced search UserRequest | search | 12 | 81 ms | 860 ms | 860 ms | 860 ms | 0 | 0 |
| picker caller | search | 4 | 82 ms | 91 ms | 91 ms | 91 ms | 0 | 0 |
| auth/me | session | 13 | 21 ms | 221 ms | 221 ms | 221 ms | 0 | 0 |
| incident: add log entry | write | 8 | 194 ms | 753 ms | 753 ms | 753 ms | 0 | 0 |
| incident: update | write | 6 | 211 ms | 301 ms | 301 ms | 301 ms | 0 | 0 |
| incident: create | write | 3 | 201 ms | 252 ms | 252 ms | 252 ms | 0 | 0 |
| portal: create request | write | 3 | 185 ms | 940 ms | 940 ms | 940 ms | 0 | 0 |
| portal: comment | write | 2 | 260 ms | 346 ms | 346 ms | 346 ms | 0 | 0 |
