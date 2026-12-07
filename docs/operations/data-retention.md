# Data retention per record type (BKP-12)

> **Status: built (platform records) and documented (business records).**
> The platform's own records are expired by the BFF when the sweep is on
> (`RETENTION_SWEEP=on`, off by default). Tickets are counted, never removed
> on a timer: their period is a contract decision per customer.
> Code: `backend/src/platform/data-rights/retention.ts`.

## Rules

| Record type | Where | Default | Setting | How it is removed |
|---|---|---|---|---|
| **Tickets** (requests, incidents, problems, changes) with their history and log | system of record | kept for the life of the contract | `RETENTION_CLOSED_TICKETS_DAYS` (0 = keep) | **reported** (how many closed tickets are past the period); removed at contract end (`contract-end.md`) or by a deliberate purge agreed with the customer |
| **Attachments** | system of record, with their ticket | follow their ticket | — | deleted with their ticket |
| **Audit: sign-in log** (sign-ins, refusals, MFA events, break-glass use) | platform database `bff_sign_in_audit` | 365 days | `RETENTION_SIGN_IN_AUDIT_DAYS` (min 90, 0 = keep) | sweep |
| **Audit: change history of records** (who changed which field) | system of record, with each record | follows the record | — | with the record |
| **Events: licence events** (activation, grace, limits) | `bff_licence_events` | kept (licence evidence) | `RETENTION_LICENCE_EVENTS_DAYS` | sweep, when set |
| **Events: import reports** | `bff_import_reports` | 180 days | `RETENTION_IMPORT_REPORTS_DAYS` | sweep |
| **Ticket drafts** (unsent new-ticket forms) | `bff_drafts` | 90 days since last change | `RETENTION_DRAFTS_DAYS` | sweep |
| **Sessions, password-reset links** | `bff_sessions`, `bff_password_resets` | until they expire (hours) | `SESSION_IDLE_MINUTES` etc. | the session store's own sweep, every 5 min |
| **Notification events and record-system logs** (mails sent, sign-in usage) | system of record (`EventNotification`, `EventLoginUsage`) | the record system's own housekeeping | not changed by the platform; to be reviewed with the first customer that needs a period | its background jobs (`itop-cron`) |
| **AI logs** | (a) the AI draft on a problem's root cause: a field of the problem; (b) one log line per AI call (model, token usage; **no prompt or answer text**) in the BFF log; (c) daily AI-action counts in `bff_usage_daily` | (a) with the problem; (b) the server's log rotation; (c) kept (licence metering) | (b) Docker log rotation | (a) with the ticket; (b) log rotation |
| **Application logs** | Docker json logs on the server; deploy logs in CloudWatch; with `enable_app_log_shipping` also CloudWatch Logs `/<project>/app` and an S3 archive | Docker log rotation (20 MB x 5); deploy logs 90 days (`server.tf`), ops-check logs 30 days (`monitoring.tf`); app logs 90 days searchable, 365 days archived (when on) | `app_log_retention_days`, `app_log_archive_days` (`app-logs.tf`) | automatic |
| **Backups** | server daily 35 d + monthly 12 months, S3 90 d (35 d daily / 365 d monthly with `backup_lifecycle_by_prefix`), vault 35 d locked, binlogs 7–8 d | see `backup-immutable.md` section 3 | | lifecycle |

0 days always means "keep for ever". The sign-in log cannot be set below 90
days: it is security evidence.

## Running it

Administrators see the rules and what each would remove now:

- `GET /api/admin/retention`: the policy and a dry-run report (counts only).
- `POST /api/admin/retention/run`: expires the platform's records now. These
  tables serve all customers, so with tenancy on only the platform operator
  (no tenant bound) may run it; a customer's administrator gets 403.

From the command line (in production, in the `bff` container:
`node dist/cli/data.js retention`):

```powershell
npm run data -- retention            # report, changes nothing
npm run data -- retention --apply    # expire now
```

With `RETENTION_SWEEP=on` the BFF runs the same once an hour after start and
then daily, and logs each run (`retention: run`).

## Turning it on in production

1. Agree the periods with the business owner (the defaults above are a
   proposal), and per customer the ticket period for the contract.
2. Add the `RETENTION_*` values to the server settings (`prod-env` in SSM),
   run `npm run data -- retention` once to read the counts, then set
   `RETENTION_SWEEP=on` and deploy.

## Application logs (OPS-12)

**Status: Terraform written and validated, NOT applied**
(`deploy/aws/terraform/app-logs.tf`, `enable_app_log_shipping = false`).

```
containers ─(Docker awslogs driver)─► CloudWatch Logs /arcus-servicedesk/app   90 days, searchable
                                         └─ subscription filter ─► Firehose ─► S3 arcus-servicedesk-app-logs-<account>
                                                                                encrypted, public access blocked, 365 days
```

- The server role may only create streams and put events in that group.
- `docker logs` keeps working (Docker's local copy); `mode: non-blocking`
  means a CloudWatch outage never stops a container.
- A **new** server gets the awslogs driver at first boot (`user-data.sh`,
  only when the flag is on). The **running** server keeps its user data
  (Terraform ignores changes to it), so after applying, once, by Session
  Manager:
  ```bash
  sudo tee /etc/docker/daemon.json >/dev/null <<'JSON'
  { "log-driver": "awslogs", "log-opts": { "awslogs-region": "us-east-1", "awslogs-group": "/arcus-servicedesk/app", "tag": "{{.Name}}", "mode": "non-blocking", "max-buffer-size": "4m" } }
  JSON
  sudo systemctl restart docker      # containers restart (restart: unless-stopped): a short outage
  ```
  Containers created before the change keep json-file until recreated: the
  next deploy recreates the changed ones; `docker compose … up -d
  --force-recreate` does all (maintenance window). Turning it off: put the
  json-file line back (`user-data.sh`) and restart Docker.
- Searching: CloudWatch Logs Insights on the group; older than 90 days: the
  S3 archive (`app/YYYY/MM/DD/`, gzip JSON from CloudWatch).
- Contents: request lines and errors, credentials redacted by the BFF's
  logger; AI calls log model and token counts only.

## Why tickets are not purged on a timer

A ticket is the customer's business record (and often evidence in their
own audits). Deleting it is irreversible and differs per contract: some
customers must keep seven years, some want two. The platform therefore
reports how many are past the agreed period and leaves the removal to a
deliberate run: the contract-end deletion, or a purge script run with the
customer's written instruction.
