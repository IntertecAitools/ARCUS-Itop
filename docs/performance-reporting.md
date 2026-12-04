# Reporting on its own pool (PRF-06)

Dashboards, dashlets, saved-query results and exports are few calls, each
heavy (the 7-day home dashboard alone makes ~19 engine calls; a 10,000-row
export runs for seconds). Before this change they queued for the same engine
slots as an agent opening a ticket. Now they run in their own **lane**.

## What changed

| Piece | Where |
| --- | --- |
| Lanes: `interactive`, `reporting`, `background`, each with its own call cap | `backend/src/itop/lanes.ts`, `backend/src/itop/client.ts` |
| Which requests are reporting (one list, read in one place) | `REPORTING_ROUTES` in `lanes.ts`: `GET /api/dashboard/overview`, `GET /api/dashboards/:id/dashlets/:dashletId`, `GET /api/objects/:class/export`, `GET /api/queries/:id/results`, `GET /api/queries/:id/export`, `POST /api/queries/run` |
| The request is put in its lane before any handler runs | `onRequest` hook in `backend/src/app.ts` (after the sign-in guard) |
| Optional read replica: reporting **reads** go to a second engine | `ITOP_REPORTING_BASE_URL`; writes in a reporting request still go to the primary |
| What each lane is doing now | `GET /health/lanes` (no session needed, no personal data) |
| Tests | `backend/test/lanes.test.ts` |

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ITOP_MAX_CONCURRENCY` | 0 (no cap) | Interactive lane: agents and portal users |
| `ITOP_REPORTING_MAX_CONCURRENCY` | 0 (no cap) | Reporting lane |
| `ITOP_BACKGROUND_MAX_CONCURRENCY` | 2 | Background lane: the event-intake worker |
| `ITOP_REPORTING_BASE_URL` | unset | Base URL of the reporting engine (same form as `ITOP_BASE_URL`) |

Each lane's cap is its own: a full reporting lane never takes an interactive
slot. The lanes do **not** share a total. With one engine, size them so they
add up to about 2 × the engine's vCPUs, interactive getting most:

| Tier (engine vCPUs) | Interactive | Reporting | Background |
| --- | ---: | ---: | ---: |
| Small (4) | 6 | 2 | 1 |
| Medium (8) | 12 | 3 | 1 |
| Large (2 × 8, one engine per app server) | 12 per BFF | 3 per BFF | 1 (worker pod only) |

With a reporting engine on a replica, the reporting cap only protects the
replica; the primary engine's cores are then the agents' alone.

## Read replica: how to set it up

What is needed is a second engine container that serves only reads, with its
database connection pointed at a MySQL replica of the engine's database:

1. A MySQL replica of the engine database (`itop_prod`): on AWS an RDS read
   replica, on Azure a Flexible Server read replica, on the compose stack a
   second `mysql` service with GTID replication from `db`. Replication lag is
   normally under a second; dashboards tolerate it.
2. A second engine container from the same image and the same
   `config-itop.php`, except `db_host` = the replica. Mark the replica
   `read_only=ON`, so that anything the engine tries to write there fails
   loudly rather than diverging.
3. `ITOP_REPORTING_BASE_URL=http://<that container>:80` on the BFF, and a
   reporting cap.

Not done in this PR: it changes the cloud deployments (a replica costs money)
and needs the owner's yes. The code path is in and tested against two
stand-in engines; without `ITOP_REPORTING_BASE_URL` reporting still gets its
own cap on the one engine, which is the part that keeps agents fast.

Known limit: the engine writes a little on some reads (session files, its
cron marker, sign-in counters for form logins). A read-only replica refuses
those; the BFF signs in with HTTP basic/form per call and the engine keeps
sessions on disk, so nothing in the reporting calls listed above writes to
the database. To be confirmed on the first real replica.

## How it was tested

`backend/test/lanes.test.ts`:

- the route list puts dashboards, dashlets, exports and saved-query results in
  the reporting lane and lists, records and writes in the interactive one;
- with `ITOP_REPORTING_BASE_URL`, reporting reads reach the second engine and a
  write in a reporting request reaches the primary (two stand-in engines);
- with the reporting lane full (cap 1, five heavy calls held open), an agent's
  read still gets a slot at once: interactive active 1, queued 0;
- a dashlet request through the whole app makes its engine calls in the
  reporting lane, a list request in the interactive one; `/health/lanes`
  answers.

Not measured: the effect under real load with the real engine and a real
replica (no Docker on the test laptop, no replica anywhere yet).
