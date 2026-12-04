# TM-04: Data stores, backups and restore

**Owner:** Cloud Operations lead · **Scope:** `docker/backup/`,
`docker/mysql-init/`, `deploy/dr/`, `backend/src/platform/data-rights/`,
backup Terraform in `deploy/aws/terraform/` · **Last reviewed:** 2026-12-04
(initial draft, `0e494ffe`)

## What it is

MySQL 8.4 holding the system of record's database and the BFF's `arcus_bff`
database (sessions, licences, settings). The `backup` container dumps both
nightly plus the engine's `conf/`, `data/`, `env-production/` into
`BACKUP_DIR`; on the Intertec SaaS these go to S3 (90 days) with disk
snapshots (14). `deploy/dr/restore-clean.sh` rebuilds from a backup.

**Assets:** every customer record; credentials inside `config-itop.php`;
backups (a full copy of everything).

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Unauthorised connection to MySQL | Not published; on the internal network only; separate accounts per database; generated passwords | `docker/docker-compose.prod.yml`, `docker/mysql-init/01-databases.sh` |
| T | Ransomware or an operator deletes backups | S3 copy with Object Lock vault option (immutable); restore runs into a separate project; ransomware runbook | `docs/operations/backup-immutable.md`, `ransomware-recovery.md` |
| T | Restoring a truncated or corrupt backup | `restore-clean.sh` checks gzip, tar and the dump's completion line before starting anything | `deploy/dr/restore-clean.sh` |
| R | Who restored or deleted data | Restore drills logged; contract-end deletion produces a certificate | `docs/operations/disaster-recovery.md`, `contract-end.md` |
| I | Backup files read on the host | Folders created 0700, root only; S3 server-side encryption; EBS and snapshot encryption on SaaS | `docker/backup/backup.sh`, `deploy/aws/terraform/` |
| I | Data kept longer than agreed | Retention rules and deletion jobs; data-subject requests | `backend/src/platform/data-rights/`, `docs/operations/data-retention.md` |
| D | Disk full stops the database | Backups pruned after `BACKUP_KEEP_DAYS`; disk alarms (SaaS); sizing per tier | `docs/operations/capacity-review.md` |
| E | Restore drill on the production server overwrites production | Separate compose project, volumes and port by design | `deploy/dr/restore-clean.sh` |

## Open

| # | Item | Owner |
|---|---|---|
| D1 | On a customer-deployed installation, backups sit on the same host until the customer copies them off; the hardening guide (SEC-22) and DR runbook (DOC-05) make this a go-live check | Delivery / customer |
| D2 | MySQL data at rest is not encrypted by MySQL itself on deployed installations; relies on disk encryption (SEC-22 §5) | Customer |
