# Stress test, tier small

**Stand-in engine** (fake-itop.mjs, 4 cores × 70 ms a call, ≤ 57 engine calls/s) and one real BFF process, on the test laptop. Not real-engine numbers.

Steps of 3m (ramp 30s, warm-up 30s), think time 10s, portal users 40 % of agents.

| Agents | Portal | Calls/s | Errors % | Read p50 | Read p95 | Write p95 | Dash 7d p95 | Engine busy | Engine queue p95 (peak) | BFF /health p95 | BFF RSS MB | Missed targets | Bottleneck | Result |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| 10 | 4 | 2.47 | 0 | 170 | 1102 | 753 | 2101 | 21 % | 0 | 255 | 271 | read, session, dashboard | bff event loop | held |
| 20 | 8 | 3.76 | 0 | 516 | 7109 | 10309 | 13404 | 30 % | 4 | 1421 | 290 | read, write, session, dashboard, search | bff process starved (event loop; on a shared host, the host CPU) | **broke**: read p95 7.1 s |

- First step that missed a target: 10 agents (read, session, dashboard); bottleneck: **bff event loop**.
- Breaking point: **20 agents** (read p95 7.1 s); bottleneck: **bff process starved (event loop; on a shared host, the host CPU)**.
