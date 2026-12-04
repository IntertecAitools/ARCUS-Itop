# Customer status page

Readiness **OPS-06**. A public page at **`/status`** on the product's own
address (e.g. `https://desk.example.com/status`) shows:

- whether the service is working, and each part of it (e.g. Service desk,
  Self-service portal, Email intake);
- current incidents with their updates;
- maintenance in progress and planned in the next 30 days;
- incidents resolved in the last 14 days.

It shows **no availability percentages**: the internal objectives
([slo.md](slo.md)) are not published. The page needs no sign-in — people
look at it exactly when they cannot sign in — and works in English and
Arabic like the rest of the product.

## How it works

The simplest route: one JSON file on the server, edited by the operations
team, read by the BFF and shown by the page.

```
ops/status/status.mjs ──writes──> /opt/arcus/status/status.json ──read-only mount──> BFF  GET /api/status ──> page /status
```

- The BFF re-reads the file when it changes. A file it cannot read or that
  breaks the rules is ignored, and the last good one stays on the page (the
  BFF logs a warning). No file means "all systems are working".
- An entry may name **tenants**: it then shows only on those tenants'
  sites. Entries without tenants show on every site. Use this for a problem
  that touches one customer only.
- The page asks again every minute while it is open.

Code: `backend/src/platform/status/`, `frontend/src/features/status/`.
Tests: `backend/test/slo-status.test.ts`, `frontend/src/features/status/StatusPage.test.tsx`,
`ops/status/status.test.mjs`.

## Running it

On the AWS server the tool is installed as `arcus-status` by each deploy (it
runs `status.mjs` in a throwaway container of the BFF's image, since the
host has no Node). Anywhere with Node 20+, `node ops/status/status.mjs --file <path> ...`
does the same.

```powershell
# once: the parts of the service the page lists
sudo arcus-status components "Service desk,Self-service portal,Email intake"

# an incident: open, update, resolve
sudo arcus-status incident 2026-12-04-email --title "New tickets by email are delayed" --impact minor --components "Email intake" --message "We are looking into delays in tickets created from email."
sudo arcus-status update 2026-12-04-email --state identified --message "Our mail provider has a fault; emails are queued, not lost."
sudo arcus-status resolve 2026-12-04-email --message "All queued emails have been turned into tickets."

# planned maintenance (announce at least five days ahead: maintenance-windows.md)
sudo arcus-status maintenance 2026-12-13-patch --title "Operating system updates" --start 2026-12-13T22:00:00Z --end 2026-12-13T23:00:00Z --description "The service may be unavailable for up to 10 minutes."
sudo arcus-status cancel 2026-12-13-patch

# one customer only
sudo arcus-status incident 2026-12-05-acme-sso --title "Single sign-on unavailable" --impact major --tenants acme --message "Sign-in through your identity provider fails; password sign-in for administrators works."

# check, show, tidy up (drops resolved incidents and past maintenance older than 90 days)
sudo arcus-status validate
sudo arcus-status show
sudo arcus-status prune --days 90
```

Impacts: `minor` (slower or limited), `major` (part unavailable), `critical`
(the service unavailable). States: `investigating`, `identified`,
`monitoring`, `resolved`. Times are UTC; the page shows them in the
reader's time zone.

Who updates it: the Communications Lead during an incident
([incident-process.md](incident-process.md)), at each status change and at
least every 30 minutes for SEV1; the change manager for maintenance.

## When the whole server is down

The page is served by the same server, so it is down too. During a full
outage, tell customers by email (incident-process.md, "Channels"). If a
status page that survives a full outage becomes a requirement, the same
`status.json` can be published as a static file to an S3 bucket behind its
own CloudFront distribution (a second, small Terraform module; not built).

## Files

- `/opt/arcus/status/status.json` on the AWS server (kept across releases;
  `STATUS_DIR` in deploy.sh). Elsewhere: `STATUS_DIR` for compose, mounted at
  `/srv/status`; the BFF reads `STATUS_FILE`.
- The file's shape: `{ "components": [...], "incidents": [{ id, title, impact,
  components, tenants?, updates: [{ at, state, message }] }], "maintenance":
  [{ id, title, start, end, description, components, tenants?, cancelled? }] }`.
