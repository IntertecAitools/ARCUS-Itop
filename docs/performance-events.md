# Event intake through a durable queue (ARC-17, PRF-08)

Monitoring tools (Zabbix, Prometheus Alertmanager, Nagios, cloud monitors)
can now send alerts to the service desk, which turns them into incidents. An
alert storm (thousands of alerts a minute when a network link drops) must not
slow the agent workspace. The design keeps the storm away from the agents'
engine calls at every step.

## How it works

```text
monitoring tool --POST /api/events/ingest--> BFF: validate, INSERT into queue, 202
                                               |   (no engine call on this path)
                                               v
                               bff_event_queue (MySQL, durable)
                                               |
             worker, every EVENTS_INTERVAL_MS: claim a batch, group by correlation key
                                               |
            background lane (own cap) --> engine: one incident, or one case-log entry, per group
```

| Step | What keeps agents safe |
| --- | --- |
| Accept | One INSERT and a 202. Nothing reaches the engine, so the cost of a storm on the request path is a few milliseconds of BFF time per batch |
| Back-pressure | Past `EVENTS_QUEUE_MAX` waiting events the whole batch is refused with **429 and `Retry-After`**. Monitoring tools retry, so nothing is lost, and the BFF never buffers without bound |
| Durable queue | `bff_event_queue` in the BFF's own database (`SESSION_STORE=mysql`). A restart or a crashed worker loses nothing: claimed events have a lease (2 min) and go back if not finished. A claim is one UPDATE with a token, so two workers never take the same event. Without a database the queue is in memory and the BFF warns at start |
| Background lane | The worker's engine calls go through their own cap (`ITOP_BACKGROUND_MAX_CONCURRENCY`, default 2; `docs/performance-reporting.md`). An agent's call never waits behind them in the BFF |
| Time-based correlation | Events with the same key within `EVENTS_CORRELATION_MINUTES` (default 15) of the last one go to the **same incident**, as one case-log entry per batch. 10,000 copies of one fault are one incident and a handful of entries, not 10,000 engine writes |
| Retries | A group that fails (engine down) goes back to the queue; after 5 attempts it is set aside (`failed` in the stats) |

The correlation key is the sender's own (`key`, e.g. an Alertmanager
fingerprint) or else source + resource + the title with its numbers removed
("Disk /var 95% full" and "Disk /var 97% full" are one fault). An incident the
agents closed refuses new entries, so the next event for that key opens a
new incident. An `ok` event (fault cleared) is added to the open incident and
says so; with nothing open, it is dropped.

## The API

```http
POST /api/events/ingest
Authorization: Bearer <EVENTS_TOKEN>          (or X-Events-Token: <token>)
Content-Type: application/json

{ "events": [
  { "source": "zabbix", "resource": "db01", "title": "Disk /var 95% full",
    "severity": "major", "message": "…", "key": "optional-fingerprint",
    "occurredAt": "2026-12-04T09:00:00Z" } ] }
```

- `source` and `title` required; `severity` one of critical, major, minor,
  warning (default), info, ok; up to 500 events a request.
- 202 `{ "accepted": n, "depth": n }`; 401 bad token; 400 invalid; 429 full.
- Severity becomes urgency/impact: critical 1/1, major 2/2, minor 3/2, others
  4/3. Incidents are created as the BFF's service account with origin
  `monitoring`, in the default organisation.
- `GET /api/admin/events` (administrators) and `GET /health/lanes` (no
  session) show the queue: depth, in flight, oldest age, failed, totals.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `EVENTS_TOKEN` | unset = off | 24+ characters; the senders' shared secret |
| `EVENTS_QUEUE_MAX` | 50,000 | Waiting events before 429 |
| `EVENTS_BATCH` | 500 | Events a worker pass claims |
| `EVENTS_INTERVAL_MS` | 2,000 | Time between passes |
| `EVENTS_WORKER_CONCURRENCY` | 2 | Groups written at once; keep ≤ the background cap |
| `EVENTS_CORRELATION_MINUTES` | 15 | Window for folding events into one incident |
| `EVENTS_WORKER` | on | `off` on BFF pods that should only accept (run the worker on one pod) |
| `ITOP_BACKGROUND_MAX_CONCURRENCY` | 2 | The worker's engine-call cap |

## Measured, 2026-12-04 (stand-in engine)

`docs/performance-data/2026-12-04-events-small/` (`events.md`, `events.json`),
from `backend/scripts/load/events-load.mjs`. **Stand-in engine** (4 cores ×
70 ms a call) and one real BFF with the in-memory queue, on the shared laptop
(100 % CPU from other work). Storm: **200 events/s for 2 minutes** (22,000
events) from **50 distinct faults**; worker every 500 ms, 500 a batch,
2 groups at once, background cap 2, interactive cap 8. An agent probe read a
25-row list once a second throughout.

| | Result |
| --- | --- |
| Accepted | **183 events/s** sustained (all 22,000; the generator itself fell a little behind 200/s on the busy host); ingest p50 28 ms, p95 506 ms |
| Refused (429) / errors | 0 / 0 |
| Correlation | 50 faults → **50 incidents** and 1,800 case-log entries; ~10 events per engine write |
| Worker drain | **~40 events/s** (≈ 4 engine writes/s with 2 at once); 18,200 processed in 7.5 min, 3,300 still queued when the run stopped |
| Queue | peak 17,300 waiting, under the 50,000 limit, so no back-pressure was needed |
| Agent list read, p50 | 89 ms before, **99 ms during**, 93 ms after |
| Agent list read, p95 | 443 ms before, 863 ms during, 547 ms after; 0 errors |

Reading it:

- **Agents were not slowed in the way that matters**: the median read did not
  move while 22,000 events arrived and the worker wrote 4 times a second. The
  p95 doubled during the storm, but it was already 443 ms before any event
  (the host's own noise); a second run on a quiet machine is needed to tell
  how much of that is the storm (the BFF parsing and inserting ~4 batches a
  second) and how much the host.
- An earlier run the same afternoon, before two fixes, is why the worker now
  writes groups in parallel and counts incidents separately: it processed
  only ~15 events/s (one group at a time) and reported events as incidents.
  The agent read then was 92 / 86 / 87 ms p50 and 110 / 121 / 207 ms p95
  before / during / after, on a quieter minute of the host.
- **Per tier**, the drain rate is set by the background cap and the engine's
  time per write, not by the BFF: ~20 events/s per unit of cap at this
  storm's folding (10 events a write). Small (cap 2) ≈ 40/s, Medium (cap 3–4)
  ≈ 60–80/s, Large (cap 4–8 on the worker pod) ≈ 80–160/s, before the real
  engine's own speed is known. Folding grows with the storm: 10,000 events of
  one fault are still one write per batch. A storm faster than the drain
  fills the queue (it absorbed ~17,000 here) and past `EVENTS_QUEUE_MAX` the
  senders are told to retry: agents stay unaffected either way.
- Accepting is cheap: ~180 events/s took a fraction of one BFF core on a
  starved laptop; one BFF process should accept well over 1,000 events/s on
  a quiet server (not measured).

Not measured: the real engine, the MySQL queue under load (the run used the
in-memory queue), Medium and Large tiers.

## Tests

- `backend/test/events.test.ts` (7): validation and the correlation key; a
  storm of 300 events of one fault becomes 1 incident, created in the
  background lane as the service account, and a later event inside the window
  one case-log entry ("301 in all"); a new incident after the window and when
  the old one refuses the entry (closed); an all-clear dropped or logged;
  back-pressure refuses the whole batch with 429; a failing group is retried
  and set aside after the last attempt; the route needs the token, answers
  202, then 429 with `Retry-After`, and `/health/lanes` shows the depth.
- `backend/test/event-queue-mysql.test.ts` (opt-in, `EVENTS_TEST_MYSQL_URL`):
  the MySQL queue against a real MySQL 8. It ran once on 2026-12-04 against a
  scratch database on MySQL 8.0.46 and **found two bugs**, both fixed: times
  were read back in the laptop's local zone (correlation windows off by
  5 h 30), and the first claim design (SELECT … FOR UPDATE SKIP LOCKED) gave
  one event to two concurrent workers. The fixes (times formatted as UTC in
  SQL; a claim is one UPDATE with a token) **have not been re-run against
  MySQL**: further use of the local database was not permitted in the session.
  Run it before relying on the MySQL queue.
