# Immutable backups (BKP-03)

> **Status: Terraform written and validated, NOT applied.** Everything is
> behind `backup_vault_enabled = false` in `deploy/aws/terraform/backup-vault.tf`;
> a routine `terraform apply` creates nothing. Turning it on is a decision
> (it is permanent per object, and it costs money): section 4.
> Retention (35 daily / 12 monthly) is section 3, key separation section 3a;
> the 3-2-1 layout is in `disaster-recovery.md`, section 9.

## 1. What we have today

| Copy | Where | Kept | Can an attacker on the server destroy it? |
|---|---|---|---|
| Daily backup folder | the server, `/opt/arcus/backups` | 14 days in production's settings (default now 35, section 3) | **yes** (root on the server) |
| Copy in S3 | `arcus-servicedesk-backups-<account>/daily/`, versioned, SSE-S3 | 90 days (lifecycle) | not delete (the server role has no `s3:DeleteObject`), but it can **overwrite** (a new version) and flood the bucket; old versions expire after 7 days |
| EBS snapshots | Data Lifecycle Manager, daily (`server.tf`) | 14 | no (the server role cannot touch them), but an AWS admin can |

Nothing today survives an attacker who holds an **AWS administrator**
credential, or someone who waits out the 7-day non-current window.

## 2. What the Terraform adds

```
server ──(nightly s3 sync, existing)──► backups bucket ──(S3 replication)──► backup VAULT
          role: Put/Get/List only          versioned                          Object Lock COMPLIANCE
                                                                              35 days, SSE-S3
                                                                              server has NO access
```

- **A second bucket, `arcus-servicedesk-backup-vault-<account>`**, created
  with Object Lock and a **default retention in COMPLIANCE mode** of
  `backup_vault_retention_days` (35). In compliance mode no one, the AWS
  account root included, can delete or overwrite a locked object version or
  shorten its lock before it expires. Only closing the AWS account removes it.
- **Replication** from the backups bucket: every new object version is
  copied within 15 minutes (Replication Time Control) and locked on arrival.
  Deletes are *not* replicated (`delete_marker_replication = Disabled`).
- **The server has no permission on the vault at all.** The replication
  role is assumed by S3 only.
- **Bucket policy:** TLS only; nobody may use `BypassGovernanceRetention`;
  only the account root (or the ARNs in `backup_vault_admin_principals`)
  may change the lock configuration, versioning or the policy.
- **S3-managed encryption (SSE-S3)**, deliberately not a customer KMS key: a
  KMS key scheduled for deletion would make every locked backup unreadable,
  which is the one way left to destroy them.
- **Lifecycle:** objects expire `backup_vault_retention_days + 1` days after
  writing, i.e. as soon as the lock allows; storage class Standard-IA.
- `prevent_destroy` on the bucket: Terraform refuses to plan its deletion.

Why 35 days: long enough to notice an intrusion that sat quietly for a
month (median dwell time for ransomware is days to weeks), short enough to
honour the contract-end promise (BKP-14: data gone from backups within 60
days of deletion; 35 + 1 < 60).

## 3. Retention: how the numbers fit together

The target scheme (BKP-11) is **daily copies kept 35 days, monthly copies
kept 12 months**, configurable per contract.

| Copy | Retention (default) | Setting |
|---|---|---|
| Server folder, daily | **35 days** (was 14) | `BACKUP_RETENTION_DAYS` (itop.env; the older name `BACKUP_KEEP_DAYS` is still read, and an install that sets it keeps its value) |
| Server, monthly copy (first backup of each UTC month) | **12 months** | `BACKUP_MONTHLY_RETENTION_MONTHS` (0 = none), in `BACKUP_ARCHIVE_DIR/monthly` |
| Server, shipped binlogs (when `BINLOG_SHIPPING=on`) | 7 days | `BINLOG_RETENTION_DAYS` |
| S3 backups bucket, today | 90 days, whole bucket | `backup_retention_days` |
| S3 backups bucket, with `backup_lifecycle_by_prefix = true` | `daily/` 35 days, `monthly/` 365 days, `binlog/` 8 days | `backup_daily_retention_days`, `backup_monthly_retention_days`, `backup_binlog_retention_days` (`backup-retention.tf`) |
| **Vault (immutable)** | **35 days, locked** | `backup_vault_retention_days` |
| EBS snapshots | 14 | `server.tf` |

The server copies `monthly/` to S3 every night and `binlog/` every 10
minutes (`/etc/cron.d/arcus-archive-s3`, written by `deploy.sh` when the
server has a bucket); the daily sync to `daily/` is unchanged.

**Changing the S3 defaults (not applied):** `backup_lifecycle_by_prefix`
is `false`, so the bucket keeps its single 90-day rule. Setting it to
`true` replaces that rule by the three per-folder rules: **daily backups
older than 35 days are deleted at the next lifecycle run** (S3 runs it
daily), and monthly copies are kept 365 days. To return to the old
behaviour set `backup_lifecycle_by_prefix = false` (the 90-day rule and
`backup_retention_days` come back; what was already deleted is gone). Until
it is turned on, monthly copies in S3 also expire at 90 days. Plan and
apply by hand, after the business owner agrees the numbers:
`terraform plan -var backup_lifecycle_by_prefix=true` must show only
`aws_s3_bucket_lifecycle_configuration.backups` changing.

Contract end (BKP-14) has to quote the **longest** of these: today 90 days
from the S3 bucket; with the per-folder rules, **12 months** for the monthly
copies. A customer whose contract needs deletion sooner gets
`BACKUP_MONTHLY_RETENTION_MONTHS` and `backup_monthly_retention_days`
lowered (or the monthly copies of their data removed at contract end,
`contract-end.md`). With the vault on, a deleted customer is gone from the
daily copies within 36 days.

## 3a. Key separation (BKP-04)

**Status: Terraform written and validated, NOT applied**
(`deploy/aws/terraform/backup-kms.tf`, `enable_backup_kms_separation = false`).

Today the backups bucket uses SSE-S3: anyone who administers the AWS
account controls both the backups and the keys that protect them. The
design keeps them apart:

| Role | Can | Cannot |
|---|---|---|
| Key administrators (`backup_key_admin_principal_arns`: a dedicated key-admin role, ideally in a separate security account) | manage the key policy, rotation, disable, schedule deletion | encrypt or decrypt anything |
| Backup writer (the server's role) | encrypt, decrypt, generate data keys, only through S3 | change, disable or delete the key |
| Account administrators | nothing on the key (no account-root statement in the key policy) | read backups through the key |

- **Option A (in-account key):** `enable_backup_kms_separation = true` and
  `backup_key_admin_principal_arns = [<key-admin role>]`. A customer-managed
  symmetric key with `enable_key_rotation = true` (yearly, automatic). The
  principal applying Terraform must be one of the administrators (KMS
  refuses a policy that locks its creator out).
- **Option B (separate security account, recommended):** the key is created
  and administered in a security account; give its ARN in
  `backup_kms_key_arn`. This stack then creates no key, only grants the
  server role the use of it; the security account's key policy must allow
  the role too. This is also the **BYOK** path for a customer who wants their
  own key (`secret-rotation.md`, "Customer-managed keys").
- New objects are encrypted with the key; existing ones keep SSE-S3 until
  they expire (35–90 days). Nothing is deleted.
- **Not with the vault as built:** the vault replicates SSE-S3 objects
  only and keeps SSE-S3 on purpose (a KMS key scheduled for deletion would
  destroy every locked backup). Terraform refuses both flags together until
  that is decided (vault with its own key in the security account, with
  deletion of that key forbidden by SCP, is the likely answer).
- Risk to manage: losing or disabling the key makes the backups encrypted
  with it unreadable. The 30-day deletion window and the key-admin role
  being separate from day-to-day administrators are the controls.

### Review record

The separation is reviewed when turned on, then yearly and after any change
to the key policy or the admin principals.

| Date | Reviewer | Option (A/B) | Key ARN | Admin principals checked | Server role use-only checked | Result / actions |
|---|---|---|---|---|---|---|
| | | | | | | |

## 4. Turning it on (needs approval: permanent and billed)

1. Read the cost: a backup set is ~0.3–1 GB a day today (check:
   `aws s3 ls --summarize --recursive s3://arcus-servicedesk-backups-557690608274/daily/ | tail -2`).
   35 days × 1 GB in Standard-IA ≈ 35 GB ≈ **USD 0.45 / month**, plus
   replication and RTC (≈ USD 0.015/GB) ≈ USD 0.50 / month. At 10 GB a day:
   ≈ USD 9 / month. Negligible, but it can never be cut short once written.
2. In `deploy/aws/terraform`:
   ```powershell
   terraform plan -var backup_vault_enabled=true -out vault.plan
   ```
   Review: 9 resources to add (bucket, versioning, lock configuration,
   public access block, encryption, lifecycle, policy, replication role and
   its policy, replication configuration); **no change to anything else**.
3. `terraform apply vault.plan`, then make it permanent in
   `terraform.tfvars` (`backup_vault_enabled = true`).

### Existing backups

Replication copies only objects written after the rule exists. Copy the
ones already there once, with S3 Batch Replication:

```powershell
aws s3control create-job --account-id 557690608274 --region us-east-1 --operation '{\"S3ReplicateObject\":{}}' `
  --manifest-generator '{\"S3JobManifestGenerator\":{\"SourceBucket\":\"arn:aws:s3:::arcus-servicedesk-backups-557690608274\",\"EnableManifestOutput\":false,\"Filter\":{\"EligibleForReplication\":true,\"ObjectReplicationStatuses\":[\"NONE\",\"FAILED\"]}}}' `
  --report '{\"Enabled\":false}' --priority 10 --role-arn arn:aws:iam::557690608274:role/arcus-servicedesk-backup-replication --no-confirmation-required
```

## 5. Proving it works (do after applying, record in the test log)

```powershell
$v = "arcus-servicedesk-backup-vault-557690608274"
aws s3api get-object-lock-configuration --bucket $v            # COMPLIANCE, 35 days
aws s3 ls "s3://$v/daily/" | Select-Object -Last 3              # last night's backup is there
$k = (aws s3api list-object-versions --bucket $v --prefix daily/ --max-items 1 --query 'Versions[0].[Key,VersionId]' --output text).Split("`t")
aws s3api get-object-retention --bucket $v --key $k[0] --version-id $k[1]      # Mode COMPLIANCE, RetainUntilDate
aws s3api delete-object --bucket $v --key $k[0] --version-id $k[1]             # must fail: AccessDenied
```

Monitoring: the replication metrics (`OperationsFailedReplication`,
`ReplicationLatency`) are published by RTC; an alarm on them belongs with
the backup alarms of BKP-06 (`monitoring.tf`) once the vault exists.

## 6. Azure (IRAOPS) equivalent: not built

The IRAOPS install copies backups to the storage account `iraopsbackups*`,
container `daily`. The equivalent is a **locked time-based retention
policy** on that container (or a second container), which is also
compliance-grade (SEC 17a-4 assessed):

```powershell
az storage account blob-service-properties update -g <rg> -n <account> --enable-versioning true
az storage container immutability-policy create -g <rg> --account-name <account> -c daily --period 35 --allow-protected-append-writes false
az storage container immutability-policy lock  -g <rg> --account-name <account> -c daily --if-match <etag>
```

Locking is irreversible like compliance mode. Not done: it needs the same
approval, and the IRAOPS licence/go-live decision first.
