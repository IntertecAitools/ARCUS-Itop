# Site sender (OPS-09)

Sends a deployed installation's health, backup and capacity signals to
Intertec's operations centre, **with the customer's approval**, or prints them
for the customer's own monitoring where no outbound link is allowed.

| File | Where it runs | What it does |
|---|---|---|
| `site-sender.mjs` | at the customer's installation, every 5 minutes | Collects the signals, signs them (HMAC-SHA256 with the site's key), sends them; spools and resends when the link is down |
| `receiver.mjs` | at Intertec's operations centre | Checks signature and freshness, keeps each report, raises problems and silent sites as events on our service desk |
| `site-sender.test.mjs` | CI | `node --test ops/site-sender/site-sender.test.mjs` |

## What is sent

Only figures, no personal data and no ticket content:

```json
{
  "schema": 1,
  "site": "acme-prod",
  "sentAt": "2026-12-04T10:15:00.000Z",
  "status": "warning",
  "problems": [{ "level": "warning", "message": "Disk / 81.0 % full." }],
  "signals": {
    "health": {
      "app": { "ok": true, "status": 200, "ms": 12, "uptimeSeconds": 86400 },
      "engine": { "ok": true, "status": 200, "ms": 40 },
      "slo": { "requests": 1840, "errors5xx": 2, "p95Ms": 420 }
    },
    "backup": { "ageHours": 7.9, "found": true, "checked": true },
    "capacity": {
      "disks": [{ "path": "/", "usedPercent": 81, "freeGb": 19.4 }],
      "memoryUsedPercent": 62,
      "loadPerCpu": 0.4
    }
  }
}
```

`node site-sender.mjs --print` shows exactly this for the customer's review
before they approve the link.

Status: **critical** when the application or the engine is down, no complete
backup for 26 h, or a disk 90 % full; **warning** at a disk 80 % full, memory
90 % used, or 1 % or more failed requests in the last 5 minutes; else **ok**.

## At the customer's site

Agreed in the managed-operations schedule
([DEP-03-04](../../docs/delivery/deployed/DEP-03-04-managed-operations.md)): the
customer approves the link and the firewall rule (HTTPS to the intake
address only).

1. Copy `site-sender.mjs` to the server (Node.js 20+), e.g. `/opt/arcus-site-sender/`.
2. `/etc/arcus-site-sender.env`, mode 600:

   ```
   SITE_ID=acme-prod
   SITE_SENDER_URL=https://ops.intertec.example/site-reports
   SITE_SENDER_KEY=<the key Intertec issued for this site>
   ARCUS_URL=http://localhost:4000
   BACKUP_DIR=/opt/arcus/backups
   CAPACITY_PATHS=/,/var/lib/docker
   ```

3. Check: `node /opt/arcus-site-sender/site-sender.mjs --print`.
4. Cron: `*/5 * * * * root node /opt/arcus-site-sender/site-sender.mjs >> /var/log/arcus-site-sender.log 2>&1`.

The customer stops it at any time with `SITE_SENDER_ENABLED=off` (or by
removing the cron line). **No outbound link allowed:** have the customer's own
monitoring run `--print` and alert on its `status` field, for example
`node site-sender.mjs --print | jq -er '.status != "critical"'` (exits 1 when critical).

## At Intertec

```
SITE_KEYS_FILE=/etc/arcus/site-keys.json   # { "acme-prod": "<key>", ... }
REPORTS_DIR=/var/lib/arcus/site-reports
EVENTS_URL=https://desk.intertec.example/api/events/ingest
EVENTS_TOKEN=<the desk's event intake token>
node receiver.mjs
```

behind a TLS reverse proxy. Each problem becomes an event on our desk (one
event per site and problem, so repeats group into one incident); a site
silent for 15 minutes raises a "silent site" event. Reports are kept as one
JSON line per site and day for the quarterly service review (SUP-08).

Keys: one per site, issued at onboarding, rotated yearly and deleted at
contract end ([key-rotation.md](../../docs/operations/runbooks/key-rotation.md), section 5).
