# Ransomware recovery runbook (BKP-10)

> **Status: DRAFT, needs approval and one drill.** Depends on the immutable
> vault (BKP-03, `docs/operations/backup-immutable.md`), which is written but
> not applied. Until the vault exists, step 4 falls back to the ordinary
> backups bucket, which an AWS administrator credential can destroy.

The rule: **never restore into, or from, anything the attacker may have
touched.** We rebuild on a new server, from the immutable copy, with new
secrets, and only then let users back in.

## 0. Roles

| Role | Who | Does |
|---|---|---|
| Incident lead | on-call engineering lead | decides, keeps the timeline, owns this runbook |
| AWS operator | a second engineer with break-glass AWS access | steps 2–6 |
| Communications | service manager | customers, management, regulator (docs/operations/incident-process.md) |
| Security | security officer | evidence, forensics, notification duties (72 h where personal data is involved) |

## 1. Recognise it (minutes)

Signs: files or databases encrypted or wiped, a ransom note, mass deletion
alerts, backup alarms (BKP-06) firing because backups stopped or shrank,
unknown IAM users or access keys, CloudTrail showing `DeleteBucket`,
`PutBucketLifecycle`, `DeleteSnapshot` or `StopLogging`.

Declare a **Severity 1 incident** (incident-process.md) and start the
timeline. Do not pay, do not talk to the attacker without legal advice.

## 2. Contain (first hour)

1. **Isolate the server, do not terminate it** (it is evidence):
   ```powershell
   aws ec2 modify-instance-attribute --instance-id <id> --groups <empty-quarantine-sg>
   aws ec2 create-snapshot --volume-id <vol> --description "ransomware evidence <date>"
   ```
2. **Take CloudFront off the origin** or set it to a static "maintenance"
   page, so no user enters data into a compromised system.
3. **Revoke credentials:** disable every IAM access key and console password
   that is not break-glass; rotate the break-glass password; detach the
   server role's policies; revoke active sessions (IAM role "Revoke active
   sessions").
4. **Stop the pipeline** (disable the CodePipeline source/transition), so a
   push cannot redeploy onto the compromised host.
5. Snapshot evidence: CloudTrail (it is in its own trail bucket), VPC flow
   logs, `/var/log` from the snapshot later.

## 3. Choose the restore point

The vault keeps 35 days of nightly backups that cannot have been altered
after they were written. Pick the **newest backup taken before the first
sign of intrusion** (CloudTrail, GuardDuty, logs), not simply the newest:
an attacker may have been inside for days, and a backup taken after that
point may contain their changes (planted accounts, web shells in
`itop-files.tar.gz`).

```powershell
aws s3 ls s3://arcus-servicedesk-backup-vault-557690608274/daily/
```

Record the choice and the data loss it means (hours since that backup).

## 4. Rebuild in a clean environment

**New everything:** new server from the official AMI, new IAM role, new
secrets. Never reuse the old EBS volume.

1. **Settings.** Production settings live in SSM Parameter Store, which an
   attacker with admin rights may have read or changed. Restore them from
   the **sealed offline copy** (the export kept in the company password
   manager after every change: `deploy/aws/scripts/init-settings.ps1`
   writes them; keep its input file in the password manager). Then
   **rotate** everything the attacker could have read:
   - `SESSION_SECRET` (signs everyone out; also re-seals MFA enrolments:
     users re-enrol);
   - MySQL passwords (`itop.env`), the system-of-record service account
     password (`ITOP_PASSWORD`; change it in the restored records after
     start, step 5), SMTP / mailbox passwords, SSO client secret, the AI
     API key, the licence-signing role trust (KMS keys themselves are not
     exportable).
2. **Server.** Either a new Terraform workspace (cleanest), or with the
   existing stack after containment:
   ```powershell
   terraform apply -replace=aws_instance.server
   ```
   (needs approval like every apply). User-data installs Docker and the
   folders; the pipeline is still stopped.
3. **Release.** Use the release that made the backup (its tag is in the
   backup's day: `/opt/arcus/state/app_tag` history, or the pipeline's
   execution list). Copy the bundle from the pipeline bucket, check the
   image signatures (`cosign verify`, image signing) before pulling.
4. **Restore** with the repeatable script, from the vault, kept running:
   ```bash
   sudo deploy/dr/restore-clean.sh --release /opt/arcus/releases/<tag> \
     --env-dir /opt/arcus/shared --bucket arcus-servicedesk-backup-vault-557690608274 \
     --backup <stamp> --root /opt/arcus --project arcus --web-port 8088 --keep-running
   ```
   The script checks every file of the backup (gzip, tar, dump completeness)
   before touching anything and reports the measured data loss and time.
   The vault grants no access to the server role: run the download step
   with the AWS operator's break-glass credentials, or give the new server
   role read on the vault for the duration of the recovery.

## 5. Clean before opening

Before users come back, with the platform reachable only by the team:

1. Accounts: list administrators and any account created or changed after
   the restore point minus 7 days; disable what nobody can explain.
2. Rotate the service account password in the restored records and in
   `ITOP_PASSWORD`; re-run `itop-setup`.
3. Scan the restored files (`itop-files.tar.gz` → conf, data) for files that
   are not part of the release (web shells): compare `env-production` with
   a fresh install of the same release.
4. Run the smoke test (`npm run smoke`) and the live journeys
   (`npm run e2e:live`) against it; record them in `docs/testing/TEST_LOG.md`.
5. Re-enable backups and check the next night's backup reaches the vault.

## 6. Reopen and follow up

1. Point CloudFront at the new origin; re-enable the pipeline.
2. Tell customers what data was lost (restore point to incident) and ask
   them to re-enter it; notify personal-data breaches where required.
3. Keep the quarantined server and snapshots until Security releases them.
4. Post-incident review within 5 working days: how they got in, what
   stopped them, what changes in this runbook.

## 7. Drill (twice a year)

Run steps 3–4 for real on a throw-away server (or on the production server
with the script's default separate project and port), from the vault, and
record the measured RPO/RTO in the test log. The script cleans up after a
drill. A drill that fails is the reason to have one.

## Targets

| | Target | Basis |
|---|---|---|
| Data loss (RPO) | ≤ 24 h (nightly backup); worse if the restore point must go back further | backup at 02:00 UAE, vault copy within 15 min |
| Time to service (RTO) | ≤ 8 h from decision to restore | new server ≈ 30 min, restore ≈ 15–45 min (database size), cleaning and checks 2–4 h |
