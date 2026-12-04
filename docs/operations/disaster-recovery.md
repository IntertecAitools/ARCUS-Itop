# Disaster recovery: design and runbook (HA-11)

> **Status: DESIGN, needs approval. No cloud changes made.** Today the SaaS
> production runs in **one AWS region (us-east-1)** on one server. This
> document states the targets, what we can meet today, the warm-standby
> design for a second region, and the runbook. The restore is scripted
> (`deploy/dr/restore-clean.sh`) so that a drill and a real failover are the
> same steps. Prices are on-demand list prices, December 2026, rounded.
> Restoring to a given minute (point-in-time restore) is section 8; the
> 3-2-1 backup layout is section 9.

## 1. Targets

| Tier | RPO (data loss) | RTO (time to service) | Applies to |
|---|---|---|---|
| **Today (single region, nightly backup)** | ≤ 24 h | ≤ 8 h (rebuild from backup) | what we can promise now |
| With binlog shipping on (`BINLOG_SHIPPING=on`, section 8) | ≤ 5 min for a database fault (the shipping interval) and any minute of the last 7 days restorable; still ≤ 24 h for a server loss until the binlogs leave the server (S3 every 10 min, section 8) | ≤ 8 h | built, off by default |
| **Target: SaaS standard** | ≤ 1 h | ≤ 4 h | warm standby, section 4 |
| Target: SaaS premium (option) | ≤ 15 min | ≤ 1 h | warm standby with database replication, section 4.3 |

What counts as a disaster: loss of the region or of the server and its
disk, a ransomware event (then `ransomware-recovery.md`, which adds
containment and cleaning), or a bad change that cannot be rolled back.
A single failed deploy is not: `deploy.sh` rolls back on its own.

## 2. Where the data is

| Data | Where | Backed up by |
|---|---|---|
| All records (tickets, CIs, people, accounts, attachments) | MySQL `itop` on the server | nightly `backup` container → server folder → S3 (→ vault, BKP-03); with `BINLOG_SHIPPING=on` also the binary logs every 5 min → `BACKUP_ARCHIVE_DIR/binlog` → S3 `binlog/` (section 8) |
| Platform data (sessions, MFA, settings, worklogs, licence state) | MySQL `arcus_bff` | same dump |
| Record-system configuration and compiled model | Docker volumes `itop-conf`, `itop-data`, `itop-env` | same, `itop-files.tar.gz` |
| Settings and secrets | SSM Parameter Store `/arcus-servicedesk/prod/*` | **only in SSM**: keep the sealed offline copy (ransomware-recovery.md, step 4.1) |
| Images | ECR (30–60 newest) | rebuildable from Git by the pipeline |
| Code | GitHub | GitHub |

## 3. The UAE regions: what is possible

The product promises UAE hosting to UAE customers. Facts that shape the
design:

- **AWS has one region in the UAE: me-central-1** (three Availability
  Zones). There is no second AWS region in the UAE. The nearest is
  me-south-1 (Bahrain): outside the UAE, so a standby there moves data
  across a border, which many UAE public-sector contracts forbid.
- **Azure has two UAE regions: UAE North (Dubai) and UAE Central (Abu
  Dhabi)**. UAE Central is a restricted region: access is granted on
  request for disaster recovery of UAE North workloads. IRAOPS already runs
  in UAE North.

So "warm standby in a second UAE region" can be built in two ways:

| Option | Primary | Standby | In-country? | Notes |
|---|---|---|---|---|
| **A. Azure pair (recommended for UAE customers)** | Azure UAE North | Azure UAE Central | yes, both | the only true two-region pair inside the UAE; IRAOPS is already on Azure UAE North |
| B. AWS in-region | AWS me-central-1, AZ a | me-central-1, AZ b/c | yes | survives a data-centre loss, **not** a region loss; simplest on AWS |
| C. AWS cross-border | me-central-1 | me-south-1 (Bahrain) | **no** | only for customers whose contract allows it |

The current SaaS production in us-east-1 serves no UAE-resident data
requirement; moving it to me-central-1 is a separate decision (ARC
items) and a precondition for B or C.

## 4. Warm-standby design

The same for every option; only region names change.

```
                        DNS (Route 53 / Azure DNS / Front Door), health-checked
                         │ primary                          │ failover
                         ▼                                  ▼
 PRIMARY REGION                                 STANDBY REGION
 CDN ─► server (all containers running)         server: stopped, or running at the
        MySQL itop + arcus_bff                   smallest size with no data loaded
        backup every hour ──► backups bucket ══ cross-region replication ══► standby bucket
                                  └─► vault (BKP-03)                          (+ its own vault)
        SSM settings ══════════ copied by script on every settings change ══► standby SSM
        ECR images ════════════ ECR cross-region replication ═══════════════► standby ECR
```

### 4.1 Standard tier (RPO 1 h, RTO 4 h)

1. **Hourly backups.** `BACKUP_TIME` is a daily time today. Add an hourly
   database-only dump (the files part changes only on upgrade) by running
   the existing `backup` container from a cron entry every hour, keeping
   48 hourly folders on the server. (Change to `user-data.sh`'s cron: not
   made yet, it changes production.)
2. **Copy within minutes:** the S3 sync runs right after each backup
   instead of at 03:30; the backups bucket replicates to a bucket in the
   standby region (S3 Cross-Region Replication with RTC, like the vault).
3. **Standby region kept ready, not running:** VPC, security group, IAM
   role, a launch template, its own SSM copy of the settings, ECR replica.
   Terraform: the existing stack applied a second time with a `region`
   variable and `standby = true` (no CloudFront, no pipeline, no instance
   until failover). Not written yet: it should follow the approval of an
   option in section 3, since the regions differ.
4. **Failover** = launch the server from the template, run
   `restore-clean.sh --keep-running` against the standby bucket, switch DNS.
   Measured on the drill: the script reports the restore time.

Cost (option B, me-central-1 prices ≈ 15 % above us-east-1): standby bucket
and replication ≈ USD 5–15 / month at today's volume; SSM, ECR replica,
networking ≈ USD 5; **no server cost until failover**. Option A on Azure:
similar storage cost; a stopped VM costs only its disk (≈ USD 10 / month).

### 4.2 Why not active-active

The system of record is one MySQL database with one set of background jobs
(`itop-cron`): two writers in two regions would need multi-primary MySQL,
which the record system does not support. Warm standby with a single
writer is the right shape for this product.

### 4.3 Premium tier (RPO 15 min, RTO 1 h): option

Replace the database container with a managed database that replicates
across regions or zones (Amazon RDS for MySQL with a cross-region read
replica, or Azure Database for MySQL Flexible Server with a geo-replica),
keep the standby server running at a small size with the containers
started, and promote the replica on failover. Roughly USD 250–400 / month
extra per environment. Worth it only with a customer who pays for it.

## 5. Runbook: failover to the standby region

**Who decides:** the incident lead, with the service owner, when the
primary is down and not expected back within the RTO, or immediately for a
regional outage announced by the cloud provider. Record the decision time:
the RTO clock runs from the outage, not the decision.

1. **Freeze the primary** if it is reachable: stop `bff` and `web` so no
   one writes into data that will be abandoned.
2. **Pick the backup:** the newest complete folder in the standby bucket
   (the script does this by default and checks it).
3. **Start the standby server** from the launch template (or `terraform
   apply` of the standby workspace with `standby_active = true`).
4. **Settings:** the standby SSM copy; check `APP_BASE_URL` and SSO
   redirect URLs if the hostname changes (it should not: DNS moves, the
   name stays).
5. **Restore:**
   ```bash
   sudo deploy/dr/restore-clean.sh --release /opt/arcus/releases/<tag> --env-dir /opt/arcus/shared \
     --bucket <standby-backups-bucket> --region <standby-region> \
     --root /opt/arcus --project arcus --web-port 8088 --keep-running
   ```
6. **Switch traffic:** point the CDN origin (or DNS) at the standby server.
7. **Check:** sign in as an agent and as a portal user; create and close a
   test ticket; check mail goes out; run `npm run smoke` against it.
8. **Tell customers** the service is back and the data-loss window (the
   script prints it).
9. **Turn backups on** in the standby (it is now the primary) and point its
   replication back at the old region once that is healthy.

**Failing back** is the same procedure in the other direction, in a
maintenance window (docs/operations/maintenance-windows.md), after a fresh
backup of the standby.

## 6. Drills

| What | How often | Pass when |
|---|---|---|
| Restore drill (`restore-clean.sh` without `--keep-running`) | quarterly, and after every iTop upgrade | healthy, measured RPO/RTO inside the targets, recorded in `docs/testing/TEST_LOG.md` |
| Full failover to the standby region | yearly, in a maintenance window | service back within the RTO |
| Ransomware tabletop (`ransomware-recovery.md`) | yearly | runbook updated |

## 7. Decisions needed

1. Option A, B or C (section 3) for UAE customers; and whether SaaS
   production moves from us-east-1.
2. Standard (1 h / 4 h) as the published target; premium only on request.
3. Approval to change production's backup schedule to hourly (4.1 step 1),
   or instead to turn binlog shipping on (section 8), which gives a better
   RPO for database faults without hourly dumps.
4. Approval for the standby Terraform once the option is chosen.

## 8. Restore to a minute (point-in-time restore, BKP-01)

**Status: built and tested locally (`deploy/dr/test-pitr.sh`, results in
`docs/testing/TEST_LOG.md`); off in production until `BINLOG_SHIPPING=on`.**
For the bundled MySQL only; an external managed MySQL (RDS, Azure Database
for MySQL) uses its own point-in-time restore.

### How it works

```
MySQL (binlog ROW, server-id, 8-day expiry: docker-compose.prod.yml)
  │ every 5 min: FLUSH BINARY LOGS, copy closed files      docker/backup/binlog-ship.sh
  ▼
BACKUP_ARCHIVE_DIR/binlog/<server uuid>/binlog.NNNNNN  ──(host cron, every 10 min)──►  s3://<backups>/binlog/
  + daily dumps with their binlog coordinates            docker/backup/backup.sh (--source-data=2,
    /backups/<stamp>/binlog-position.txt                  --single-transaction)
```

- The dumps record where in the binary log each database stood
  (`mysqldump --source-data=2` with `--single-transaction`; a short global
  read lock at the start of each dump while the position is read).
- Binlogs are kept `BINLOG_RETENTION_DAYS` (7; a file goes when 8 full days
  old) beside the server, 8 days in S3 (`backup_binlog_retention_days`, with
  `backup_lifecycle_by_prefix`), daily dumps 35 days. So any minute of the
  last 7 days can be reached: the dump before it plus the binlogs after.
- **RPO:** the shipping interval (`BINLOG_SHIP_INTERVAL_MINUTES`, 5) while the
  server's disk survives; for a lost server, up to the host's S3 copy
  (10 min).

### Turning it on

1. In `itop.env` (AWS: `set-setting.ps1 itop-env BINLOG_SHIPPING -Value on`):
   `BINLOG_SHIPPING=on` (optional `BINLOG_SHIP_INTERVAL_MINUTES`,
   `BINLOG_RETENTION_DAYS`).
2. Existing install: give the dump accounts the two global rights the
   coordinates need (a new install gets them from
   `docker/mysql-init/02-backup-privileges.sh`):
   ```bash
   dc exec db mysql -uroot -p -e "GRANT RELOAD, REPLICATION CLIENT ON *.* TO 'itop'@'%'; GRANT RELOAD, REPLICATION CLIENT ON *.* TO 'arcus_bff'@'%';"
   ```
   (Without them the backup still runs, warns, and that day has no
   coordinates.)
3. Deploy (the `db` container restarts once for the explicit binlog flags;
   MySQL 8.4 already had binlogs on, so nothing else changes). Check the next
   morning: `ls /opt/arcus/backups-archive/binlog/*/` grows every 5 minutes,
   and the newest daily folder has `binlog-position.txt`.
4. With `backup_lifecycle_by_prefix = true` (backup-immutable.md section 3)
   S3 keeps `binlog/` 8 days; until then the whole-bucket 90-day rule applies.

### The procedure: restore to a minute

**Who decides:** the incident lead with the service owner (data loss after
the target is permanent). Typical cause: a bad import, a mass update or
delete, a faulty integration. Record the chosen minute and why.

1. **Pick the minute, in UTC**, just before the damage (the audit trail and
   the record history show when it began). Everything committed before that
   minute is kept; everything from it on is lost, including good changes
   made after it: list them for re-entry.
2. **Check first** (changes nothing):
   ```bash
   sudo bash /opt/arcus/releases/<tag>/deploy/dr/pitr-restore.sh --target "2026-12-04 10:32" --dry-run
   ```
   It builds the `arcus-pitr-tools` image once (the MySQL image plus
   `mysqlbinlog` from MySQL's signed client package, needs repo.mysql.com),
   picks the newest backup taken before the target, and checks that the
   binlog chain from that backup to the target is complete.
3. **Tell users** the service is going down for a restore (status page,
   `status-page.md`).
4. **Restore:** the same command without `--dry-run`; type `RESTORE` to
   confirm. It stops `itop`, `itop-cron`, `bff` and `web`, reloads both
   databases from the dump, replays the binlogs up to the target
   (`mysqlbinlog --stop-datetime`), restores the engine's files from the same
   backup, starts everything and takes a fresh backup (a new chain starts
   there).
5. **Check:** `deploy/smoke/post-deploy-smoke.sh`; open a record changed just
   before the target (present) and one damaged after it (as it was before).
6. **Record** the restore (minute, base backup, duration, data lost) in
   `docs/testing/TEST_LOG.md` and the incident record.

The script ships the newest binary logs first (`backup binlog-ship`), so
the last minutes before the restore are included. To restore onto another server, copy the backup
folder and `s3://<backups>/binlog/<server uuid>/` into its `BACKUP_DIR` and
`BACKUP_ARCHIVE_DIR/binlog/` first.

## 9. 3-2-1: copies, media, off-site (BKP-05)

The rule: at least **3** copies of the data, on **2** different kinds of
storage, **1** of them off-site (and, today's addition, one immutable).

| | SaaS (AWS, today) | SaaS (with the options turned on) | Deployed (customer's server) |
|---|---|---|---|
| Copy 1 | the live database on the server's EBS disk | same | the live database on the customer's server |
| Copy 2 | daily dump folder on the server (`/opt/arcus/backups`, 35 days) and daily EBS snapshots (14) | + shipped binlogs (`BINLOG_SHIPPING`) | daily dump folder (`BACKUP_DIR`) |
| Copy 3 | S3 backups bucket (`daily/`, `monthly/`), same region | + immutable vault, Object Lock (BKP-03); + cross-region replica (section 4.1, design) | the customer's backup system copies `BACKUP_DIR` and `BACKUP_ARCHIVE_DIR` off the server (DEP-01 F2, DEP-08 worksheet) |
| 2 media | block storage (EBS) + object storage (S3) | same | disk + the customer's backup medium (tape, object store, second site) |
| 1 off-site | **partly**: S3 is off the server but in the same region | yes, once the cross-region replica exists | yes, the customer's off-site copy (their responsibility, checked at handover) |

Gaps: the SaaS off-site copy in a second region is design only (section 4,
decision 1); the vault is written but not applied (`backup-immutable.md`).
