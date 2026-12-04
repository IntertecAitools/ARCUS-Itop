# Database tuning (PRF-12)

What was reviewed, what was changed, and what is left for an operator to do.
Measured on 2026-12-03; see "Measurements" at the end.

There are two databases on the bundled MySQL:

| Database | Owner | What we may change |
| --- | --- | --- |
| The engine's (`itop` / `itop_prod`) | The ITSM engine (iTop): its setup creates and migrates every table | Server settings; indexes **only through an engine extension** (below). Never a table by hand |
| The BFF's (`arcus_bff`) | Us: tables created by the BFF at start (`bff_*`) | Anything, in the BFF's code |

## 1. Changed in this release

| Change | Where | Default | Effect |
| --- | --- | --- | --- |
| Slow-query log on | `docker/docker-compose.prod.yml`, service `db` | On, statements over **1 s** (`MYSQL_LONG_QUERY_TIME`), file `/var/lib/mysql/slow.log` in the data volume | Every slow statement is recorded with its time and rows examined. Costs nothing measurable below the threshold |
| Buffer pool as a setting | same | `MYSQL_INNODB_BUFFER_POOL_SIZE`, **unchanged at 128M** until prod.env sets it | Lets an operator size it to the server (section 2) without editing the compose file |
| Connection limit as a setting | same | `MYSQL_MAX_CONNECTIONS`, unchanged at 151 | |
| BFF pool size as a setting | `backend/src/services.ts`, `SESSION_DB_POOL_SIZE` | 10 (as before) | Sessions are read on every request: raise it with the BFF's concurrency (section 3) |
| BFF pool keep-alive and idle trimming | same | keep-alive after 30 s idle, idle connections closed after 60 s down to 4, 10 s connect timeout | No dead connections after a NAT or firewall drops them; fewer idle threads on MySQL |
| Cap on engine calls in flight | `backend/src/itop/call-gate.ts`, `ITOP_MAX_CONCURRENCY` | 0 = no cap (as before) | Calls past the cap wait in the BFF; a cancelled browser request leaves the queue instead of costing an engine worker (section 4) |
| Engine index extension | `itop-extensions/arcus-perf-indexes/` | **Not installed** (not in any install list) | Declares the indexes of section 5 so the engine's setup creates and keeps them |

A deploy that carries the compose change recreates the `db` container (its
command changed): a restart of MySQL of a few seconds, during the deploy.

## 2. Server settings: what to set per tier

Put these in `prod.env` (bundled MySQL), or the equivalent parameter group on
a managed MySQL (RDS, Azure Database for MySQL).

| Setting | Small (4 vCPU / 8 GB, all on one VM) | Medium (16 GB) | Large (DB on its own, 32 GB) | Why |
| --- | --- | --- | --- | --- |
| `innodb_buffer_pool_size` | **1G** | 4G | 20G | The data and indexes should stay in memory. ~4 MB per 1,000 tickets with history (performance.md): 250,000 tickets ≈ 1 GB, 2,000,000 ≈ 8 GB plus indexes |
| `max_connections` | 151 | 300 | 500 | The engine opens one connection per Apache worker; the BFF its pool per instance |
| `long_query_time` | 1 | 1 | 0.5 | |
| `innodb_flush_log_at_trx_commit` / `sync_binlog` | 1 / 1 | 1 / 1 | 1 / 1 | Durability. Never lower in production; only for a test load (performance.md) |
| `innodb_redo_log_capacity` | default (100M) | 1G | 2G | Fewer checkpoints under write bursts (imports, the large-history load) |
| `binlog_expire_logs_seconds` | match the backup plan | | | Default 30 days of binary logs: on a small disk, the first thing to fill it. Owned by the backup/DR plan (DR runbook), not changed here |
| Disk | SSD with fast fsync | | | The engine's ticket numbering commits on its own; on a slow-fsync disk each ticket create waits ~0.5 s (performance.md) |

Check the result with `ops/perf/db-review.sql` (section 6): the buffer-pool
hit rate should stay above 99 %.

## 3. Connection pooling

| Pool | Who | Size | Advice |
| --- | --- | --- | --- |
| BFF → its database | `mysql2` pool in the BFF | `SESSION_DB_POOL_SIZE`, default 10 | One session read per request, ~1 ms each. 10 carries a few hundred requests a second. With several BFF instances, instances × pool must stay under `max_connections` minus the engine's share |
| BFF → engine (HTTP) | Node's built-in `fetch`, keep-alive, no limit per host | `ITOP_MAX_CONCURRENCY`, default no cap | See section 4 |
| Engine → MySQL | PHP, one connection per Apache worker, not pooled (PHP's design) | = Apache `MaxRequestWorkers` (150 by default) | Keep `max_connections` above the workers of every engine instance plus the BFF pools |

## 4. The cap on engine calls

The engine is CPU-bound (~0.07–0.1 s of CPU per call on a free core). Every
screen fans out into several engine calls at once (measured below: the agent
home screen makes 23). Without a cap, a burst from many agents starts all of
them together; past the engine's cores they all slow down together, and past
Apache's workers Apache queues them anyway, with no way to drop the ones whose
browser has gone.

With `ITOP_MAX_CONCURRENCY` set, the BFF keeps at most that many in flight and
queues the rest in order; a request the browser cancels leaves the queue.
Start at **2 × the engine's vCPUs** (8 on the Small server) and watch p95 in a
load test: lower if the engine's CPU sits at 100 % with a long run queue,
higher if it sits below 70 % while BFF calls wait. With several BFF instances
the cap is per instance.

It is off by default because the right value depends on the server; it was
tested with unit tests (`backend/test/call-gate.test.ts`) and not yet under
load against a real engine.

## 5. Index review

### The engine's database

The engine indexes, by itself: every external key, `finalclass`, the
operational status (`ticket.operational_status`), the ticket `ref`, and the
attributes of each class's friendly name. It does **not** index dates, nor
each class's own `status` (`ticket_request.status`, `ticket_incident.status`,
`change.status`), nor free-text fields.

So, past a few hundred thousand tickets:

| Query the BFF makes | Reads without an index | Measured, 400,000 tickets (section 8) |
| --- | --- | --- |
| Dashboard / report date windows (`start_date >= …`) | every ticket of the class | 7-day window: **2.7–3.4 s → 5 ms** with an index on `ticket.start_date`; 90-day: **0.65 s → 0.045 s** |
| Open queues (`status IN ('assigned','pending')`) | every row of the class's table | **0.80 s → 0.22 s** with an index on `ticket_request.status` (count alone 0.06 s) |
| Free-text search (`title LIKE '%vpn%'`) | every row, always | No index helps a leading `%`. Keep search filtered (status, date) or add full-text search later |
| Engine's default order (newest first, by `ref` / `id`) | uses the primary key | Fine at any volume |

**An index added by hand in MySQL does not last**: the engine's setup checks
every table against its data model and drops indexes it does not know ("Index
… is not used and will be removed", `core/metamodel.class.php`), at every
upgrade. The indexes must be declared in the data model, which is what
`itop-extensions/arcus-perf-indexes/` does:

| Class (table) | Index |
| --- | --- |
| Ticket (`ticket`) | `start_date` |
| UserRequest (`ticket_request`) | `status` |
| Incident (`ticket_incident`) | `status` |
| Change (`change`) | `status` |

**To do (not done here):** the extension has not been through the engine's
setup yet, because Docker was down on the test laptop for this whole session
(see TEST_LOG). Before production:

1. On a test engine, copy the folder into `extensions/`, add
   `arcus-perf-indexes` to the upgrade's module list (as for the other
   `arcus-*` extensions, backend/README.md, "Incidents") and run the
   unattended upgrade twice. Check `SHOW INDEX FROM ticket` lists `start_date`.
2. Run `perf-measure.mjs` before and after on the large-history data.
3. Add it to `docker/itop-prod/install.xml.tpl` so new installs get it, and to
   each install's upgrade list.

Creating an index on 2,000,000 rows takes minutes and, with InnoDB online DDL,
does not block reads; do it in a quiet hour.

### The BFF's database

Every `bff_*` table was checked against the queries that use it: each lookup
is by primary key or has its index (`bff_sessions` by `id_hash`, swept by
`last_seen`; drafts by owner; worklogs and priority overrides by ticket;
sign-in audit by time and login; licence events by scope). Nothing to add.
The tables stay small (sessions are swept every 5 minutes).

## 6. Watching it

- `ops/perf/db-review.sql`: settings, buffer-pool fit and hit rate,
  connection peak, largest tables, top statements by total time, full scans,
  on-disk temporary tables, unused and redundant indexes, lock waits. Run it
  before and after a load test (reset the counters first: the file says how).
- Slow-query log: `docker compose exec db mysqldumpslow -s t /var/lib/mysql/slow.log | head -50`.
  It grows only with slow statements; rotate with
  `mv slow.log slow.log.1 && mysqladmin flush-logs slow` if it gets large.
- The first thing to look at when screens slow down is still the engine's CPU
  (performance.md, section 7), then this.

## 7. Not changed, on purpose

- No index added by hand to the engine's tables (see above).
- No change to `innodb_flush_log_at_trx_commit` or `sync_binlog`.
- No query cache (removed in MySQL 8), no change to `sql_mode`.
- The buffer-pool default stays MySQL's in the compose file: production's
  server size is set in prod.env, so a smaller test machine is not starved.
- Binary-log retention: belongs to the backup and DR work.

## 8. Measurements

On the laptop of performance.md (shared, Docker down), on a scratch MySQL
8.0.46 instance with its data on D: (`innodb_buffer_pool_size` 512M), with
tables shaped like the engine's (`ticket`, `ticket_request`,
`lnkfunctionalcitoticket`, `priv_changeop*`, same key columns and indexes the
engine creates), grown to 400,000 tickets / 20,000 CIs / 800,000 history rows
by `backend/scripts/perf-history.mjs` (the PRF-05 generator):

| Query | No extra index | With index | Index |
| --- | ---: | ---: | --- |
| `COUNT(*)` UserRequest joined to ticket, `start_date >= now − 7 days` | 3.37 s / 2.67 s | 5.9 ms / 4.7 ms | `ticket(start_date)` |
| same, 90 days | 0.68 s / 0.64 s | 51 ms / 41 ms | `ticket(start_date)` |
| 25 newest open requests (`status IN (assigned, pending)`) | 0.79 s / 0.87 s | 0.24 s / 0.21 s | `ticket_request(status)` |
| `COUNT(*)` open requests | – | 62 ms | `ticket_request(status)` |

Two runs each. The 7-day query was slower than the 90-day one without the
index because the optimizer chose the `finalclass` index and read ~200,000
rows through it; with the date index it reads the 384 rows of the window.

These are on look-alike tables, not the engine's; the real engine's queries
join more tables and select more columns, so the absolute times will differ.
The repeat on the real engine is step 2 of the to-do above.
