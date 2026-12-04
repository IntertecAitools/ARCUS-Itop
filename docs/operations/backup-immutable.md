# Immutable backups (BKP-03)

> **Status: Terraform written and validated, NOT applied.** Everything is
> behind `backup_vault_enabled = false` in `deploy/aws/terraform/backup-vault.tf`;
> a routine `terraform apply` creates nothing. Turning it on is a decision
> (it is permanent per object, and it costs money): section 4.

## 1. What we have today

| Copy | Where | Kept | Can an attacker on the server destroy it? |
|---|---|---|---|
| Daily backup folder | the server, `/opt/arcus/backups` | 14 days | **yes** (root on the server) |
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

| Copy | Retention | Setting |
|---|---|---|
| Server folder | 14 days | `BACKUP_KEEP_DAYS` (itop.env) |
| S3 backups bucket | 90 days | `backup_retention_days` |
| **Vault (immutable)** | **35 days, locked** | `backup_vault_retention_days` |
| EBS snapshots | 14 | `server.tf` |

Contract end (BKP-14) has to quote the **longest** of these: today 90 days
from the S3 bucket. If the vault is turned on, consider lowering
`backup_retention_days` to 35 as well, so a deleted customer is gone from
every copy within 36 days (decision for the business owner).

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
