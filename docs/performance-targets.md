# Performance targets (PRF-01)

The numbers every release is held to, internally. They are what the load test
(`backend/scripts/load/`, [PRF-02](performance-load-test.md)) and the soak test
(PRF-03) check, and what an operator watches in production.

They are **internal targets**, not a customer SLA. A contract may quote a
looser figure; it should never quote a tighter one.

## How the numbers are meant

- **Measured where the user waits.** API times are from the client's request to
  the last byte of the BFF's answer, as the load runner times them. Page times
  are from navigation start to the screen showing its data (largest contentful
  paint plus the screen's first data call).
- **p95 over a test window** of at least 10 minutes at the tier's load, after a
  2-minute warm-up. p50 and p99 are reported too.
- **Per size tier.** Each target holds at the tier's agent count on the server
  sized for that tier (table "Size tiers").
- **The fixed cost of the engine is included.** Every BFF call that reaches the
  ITSM engine pays its boot and password check (~0.15 s on a free core, see
  [performance.md](performance.md) section 6). The targets are set with that
  in them.

## Size tiers

| Tier | Agents (named) | Agents active at once | Portal users | Tickets a year | Server (single VM) |
| --- | ---: | ---: | ---: | ---: | --- |
| Small | 50 | 50 | 2,000 | 50,000 | 4 vCPU, 8 GB, SSD |
| Medium | 250 | 250 | 10,000 | 250,000 | 8 vCPU, 16 GB, SSD (or app + DB on two 4 vCPU VMs) |
| Large | 1,000 | 1,000 | 50,000 | 1,000,000 | App: 2 × 8 vCPU behind the load balancer, DB: 8 vCPU / 32 GB, managed MySQL |

BOQ line items per tier, with the evidence for each number and the open
conflict on the Large layout: [performance-boq-crossref.md](performance-boq-crossref.md) (PRF-11).

"Active at once" is the worst case the load test models: every agent signed in
and working with think time between actions (see the mix in
[performance-load-test.md](performance-load-test.md)).

## Targets

### Page load (browser)

| Screen | p95 | Hard limit (p99) |
| --- | ---: | ---: |
| First load, cold cache (sign-in page) | < 2.5 s | 4 s |
| Any screen after sign-in, warm cache | **< 2 s** | 3 s |
| Agent home / dashboard, 7-day range | < 2 s | 3 s |
| Dashboard, 90-day range | < 3.5 s | 5 s |
| Ticket list, ticket detail | < 1.5 s | 2.5 s |
| Portal home, "my requests" | < 1.5 s | 2.5 s |

JavaScript budget: the first screen's JS under 400 KB compressed; no screen
waits on more than 4 sequential API calls.

### API (BFF)

| Call class | Examples | p95 | p99 |
| --- | --- | ---: | ---: |
| Session and menu (no engine call) | `/api/auth/me`, `/api/meta/navigation` | < 50 ms | 100 ms |
| **Reads** | lists, record detail, history, nav counts, bell, portal lists, pickers | **< 500 ms** | 1 s |
| **Search** | list `q=` free text, advanced search, picker type-ahead | **< 800 ms** | 1.5 s |
| Writes | create ticket, add case-log entry, assign, change status | < 1 s | 2 s |
| Sign-in (password) | `/api/auth/login` | < 1.5 s | 3 s |
| Dashboard aggregates | `/api/dashboard/overview?range=7d` | < 1.5 s | 2.5 s |
| | `/api/dashboard/overview?range=90d` | < 3 s | 5 s |
| Bulk | export 10,000 rows | < 10 s | 20 s |
| | import 1,000 rows (simulate) | < 10 s | 20 s |

### Errors and capacity

| | Target |
| --- | --- |
| Error rate (HTTP 5xx and timeouts) under tier load | < 0.1 % of calls |
| Rate-limit answers (429) under tier load | 0 for normal use (the limiter protects sign-in, not reading) |
| Throughput the server must sustain | Small 10, Medium 50, Large 200 BFF calls/s |
| Headroom | At tier load, engine CPU < 70 % and DB CPU < 50 % on average |

### Soak (24 hours at tier load)

| | Target |
| --- | --- |
| BFF memory (RSS) | No upward trend: the last hour's average within 15 % of the second hour's |
| p95 drift | Last hour's API p95 within 20 % of the second hour's |
| Errors | < 0.1 % overall, no hour above 0.5 % |
| Restarts | None (container restart count unchanged) |
| DB | Connections steady; slow-query log under 10 entries an hour |

### Data volume (large history)

The targets above must still hold with the history a tier builds up:

| Tier | History to test with |
| --- | --- |
| Small | 250,000 tickets, 20,000 CIs (5 years) |
| Medium | 1,000,000 tickets, 50,000 CIs |
| Large | **2,000,000 tickets, 100,000 CIs** |

Lists sorted by the engine's default order, filtered lists and the 7-day
dashboard must not slow down with history; the 90-day dashboard and exports may
grow with the size of the window they read, never with the whole history.

## Where they come from

- Measured baseline at 50,000 tickets, one call at a time (2026-10-21,
  [performance.md](performance.md)): reads 0.1–0.45 s, dashboard 1.1 s / 2.3 s,
  10,000-row export 4–5 s. The read target (500 ms) is that baseline plus
  room for concurrency; the dashboard targets are the baseline plus 30 %.
- Industry norms for service desks: a screen in under 2 s, an API read in
  under 0.5 s.
- What the engine allows: it cannot sort server-side and boots per call, so
  "under 100 ms for every read" is not reachable without a cache in front of it.

## Checking a release

1. Load test, Small tier, against a staging stack with the Small history
   (`backend/scripts/load/load-test.mjs --tier small`). It prints PASS / FAIL
   per call class against the API targets above.
2. Soak, 24 h (or the shortened 1 h in CI-less weeks), see PRF-03 in
   [performance-load-test.md](performance-load-test.md).
3. Page loads: the Playwright journeys (`npm run e2e`) record navigation
   timings; compare with the page table.
4. Automatically on every PR and push to main: the CI **Performance gate**
   fails when any API class's p95 is more than 20 % worse than the stored
   baseline ([performance-regression-gate.md](performance-regression-gate.md)).

A target that is missed blocks the release unless the release notes say why
and when it will be fixed.

## Never against production

Load and soak tests run against a local or staging stack only. Running them
against production, or any shared environment, needs an explicit yes from the
owner first, every time.
