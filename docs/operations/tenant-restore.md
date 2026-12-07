# Restoring one customer, and restoring into a sandbox (BKP-08, BKP-09)

> Readiness items BKP-08 (single-tenant point-in-time restore) and BKP-09
> (restore into a sandbox). Code: `backend/src/platform/data-rights/tenant-restore.ts`,
> commands in `backend/src/cli/data.ts`, tests in `backend/test/tenant-restore.test.ts`.
> Behind the feature flag `tenant_restore` (off by default; switch it on
> per tenant for the time of the restore).

A platform backup holds **every** customer. Restoring it in place would
roll back every customer to fix one. These procedures restore **one
customer's records** from a backup without touching the others, or copy
one customer's records **into a sandbox tenant** (to investigate, to
train, to rehearse an upgrade with real shapes of data).

## How it works

```
backup ──restore-clean.sh──▶ scratch stack (its own volumes, port 8098)
                               │  npm run data -- export --tenant acme
                               ▼
                           snapshot folder (records/*.json)
                               │  npm run data -- restore-plan / restore / restore-copy
                               ▼
                           live platform: only that customer's records
```

1. The backup is restored into a **scratch stack** by
   `deploy/dr/restore-clean.sh` (the same script as the DR drill), never
   over the running platform.
2. The customer's records are exported from the scratch copy with the
   customer export (BKP/DPP data export, `npm run data -- export`). That
   folder is the **snapshot**.
3. The snapshot is compared with the live records (`restore-plan`) and,
   after a person has read the plan, written back (`restore`) or copied
   into a sandbox tenant (`restore-copy`). Every command is a dry run
   unless `--apply` is given.

## Point in time

| You need | Use | Today |
|---|---|---|
| The state at last night's backup | the nightly backup | **available** (BKP-03) |
| The state at an hour boundary | hourly dumps | planned in disaster-recovery.md §4.1, not running |
| The state at any minute | MySQL binary logs replayed on the scratch copy up to the minute | **not enabled**: needs `log_bin`, `binlog_format=ROW`, a retention (`binlog_expire_logs_seconds`, e.g. 7 days) and the binlogs shipped to S3 with the backup. A change to production's MySQL settings: needs approval, and roughly 5–10 % more disk per day of retention |

With binlogs enabled, step 1 becomes: restore the nightly backup on the
scratch stack, then `mysqlbinlog --stop-datetime="2026-12-04 10:42:00"
binlog.* | mysql` on the scratch MySQL, then export.

## Procedure: put back what one customer lost

1. Record the request (who asked, what was lost, from when) in the
   customer's incident; agree the point in time.
2. Switch the flag on for that customer:
   `PUT /api/admin/feature-flags/acme {"flags":{"tenant_restore":true}}`.
3. Restore the backup on a scratch stack (on a spare server, or the
   production server if it has the disk; it uses its own project and
   volumes):
   ```bash
   deploy/dr/restore-clean.sh --release <release dir> --env-dir <dir> \
     --bucket <backups bucket> --backup 20261203T020000Z --keep-running
   ```
4. Export the customer from the scratch stack (its bff container):
   ```bash
   docker compose -p arcus-restore exec bff node dist/cli/data.js export --tenant acme --out /exports/acme-snapshot --no-attachments
   ```
5. Copy the snapshot folder to the live bff container's volume, then plan:
   ```bash
   node dist/cli/data.js restore-plan --from /exports/acme-snapshot --tenant acme --out /exports/acme-plan.json
   ```
   The plan lists, per record type, what was **deleted** since the
   snapshot, what **changed** (field by field) and what was **created**.
6. Read the plan with the customer. Then apply what was agreed, by type
   or by id:
   ```bash
   node dist/cli/data.js restore --from /exports/acme-snapshot --tenant acme --mode recreate-deleted --type Ticket --id 812 --apply
   node dist/cli/data.js restore --from /exports/acme-snapshot --tenant acme --mode revert-changed --type Contact --apply
   ```
7. Take the scratch stack down (`docker compose -p arcus-restore down -v`),
   delete the snapshot folder, switch the flag off, and record the result
   in the incident.

## Procedure: restore into a sandbox

1. Create the sandbox tenant and its organisations (`npm run tenants`),
   e.g. `acme-sandbox` with organisation 301. Never a production
   customer's tenant.
2. Steps 2–4 above (flag on for the **sandbox** tenant).
3. Copy, mapping every organisation of the snapshot to one of the sandbox:
   ```bash
   node dist/cli/data.js restore-copy --from /exports/acme-snapshot --tenant acme-sandbox --org-map 12=301 --apply
   ```
   References between copied records follow the copies (a person's
   manager, a ticket's caller). References to records outside the
   snapshot are left empty unless `--keep-outside-keys`.
4. The sandbox holds real personal data: it gets the customer's own
   retention and access rules, and is deleted when the purpose is done.
   Production data is **never** copied to the staging or demo servers
   (environments.md).

## Limits (say these to the customer before starting)

- **Recreated records get new ids and references.** A recreated ticket
  has a new number; links to its old number in emails will not resolve.
- **History is not restored**: case logs, the audit trail, attachments
  (with `--no-attachments`) and many-to-many links (CIs on a ticket, team
  members) are not written back. The snapshot keeps them for reading.
- **Tickets start again in their first state.** Status is set by the
  lifecycle, not written; an agent moves them on.
- **User accounts are not recreated**; people (contacts) are.
- `revert-changed` writes the old values over today's: anything changed
  since, in those fields, is lost. The plan shows both.
- Point in time is **last night** until binlogs are enabled (above).

## Tested

`backend/test/tenant-restore.test.ts`: which fields are restorable (no
lifecycle, computed or reference-name fields), the plan
(deleted/changed/created), a dry run writes nothing, recreation order and
key remapping, revert of named ids only, copy with an organisation map
(refused without one), reading an export folder. **Not tested:** a
restore against a real backup on a scratch stack, and binlog replay.
