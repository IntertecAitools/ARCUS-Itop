# Immutable backup copy (readiness BKP-03): a second bucket with S3 Object
# Lock in COMPLIANCE mode. Every object the server writes to the backups
# bucket is replicated here and cannot be deleted or overwritten by anyone,
# the root account included, until its retention period has passed.
#
# Why a second bucket rather than locking the existing one:
# - the server's role can write to the backups bucket; it has no access at
#   all to the vault. A stolen server credential (the ransomware case) can
#   add junk to `backups`, never touch what is already in the vault;
# - COMPLIANCE mode cannot be shortened or removed once set. A separate
#   bucket keeps that decision away from the day-to-day bucket.
#
# Off until someone decides to create it: a routine `terraform apply` creates
# nothing here while backup_vault_enabled is false. COMPLIANCE mode is a
# commitment: with 35 days, every backup written is stored (and billed) for
# at least 35 days and nobody can delete it sooner. To create it, set
# backup_vault_enabled = true, review the plan, and apply by hand.
# docs/operations/backup-immutable.md is the guide (cost, verification,
# copying the backups that already exist).

variable "backup_vault_enabled" {
  description = "Create the Object Lock (compliance mode) vault and replicate backups into it."
  type        = bool
  default     = false
}

variable "backup_vault_retention_days" {
  description = "Days each backup in the vault is locked (compliance mode). Cannot be shortened later for objects already written."
  type        = number
  default     = 35
  validation {
    condition     = var.backup_vault_retention_days >= 7 && var.backup_vault_retention_days <= 3650
    error_message = "backup_vault_retention_days must be between 7 and 3650."
  }
}

# How long after the lock ends the vault keeps a backup before expiring it.
# 0 = expire as soon as the lock allows.
variable "backup_vault_extra_days" {
  type    = number
  default = 1
}

locals {
  vault_count = var.backup_vault_enabled ? 1 : 0
}

resource "aws_s3_bucket" "backup_vault" {
  count               = local.vault_count
  bucket              = "${var.project}-backup-vault-${local.account}"
  object_lock_enabled = true

  # A locked bucket cannot be emptied before its objects expire; make
  # Terraform refuse to try.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "backup_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backup_vault[0].id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "backup_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backup_vault[0].id
  rule {
    default_retention {
      mode = "COMPLIANCE"
      days = var.backup_vault_retention_days
    }
  }
  depends_on = [aws_s3_bucket_versioning.backup_vault]
}

resource "aws_s3_bucket_public_access_block" "backup_vault" {
  count                   = local.vault_count
  bucket                  = aws_s3_bucket.backup_vault[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# S3-managed keys on purpose: a customer KMS key scheduled for deletion would
# make every locked backup unreadable -- the one way left to destroy them.
resource "aws_s3_bucket_server_side_encryption_configuration" "backup_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backup_vault[0].id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "backup_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backup_vault[0].id
  rule {
    id     = "expire-after-lock"
    status = "Enabled"
    filter {}
    expiration {
      days = var.backup_vault_retention_days + var.backup_vault_extra_days
    }
    noncurrent_version_expiration {
      noncurrent_days = var.backup_vault_retention_days + var.backup_vault_extra_days
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
  depends_on = [aws_s3_bucket_versioning.backup_vault]
}

# TLS only, and nobody may change the lock settings or the bucket policy
# except through a principal named in backup_vault_admin_principals (empty:
# the account root, i.e. break-glass only).
variable "backup_vault_admin_principals" {
  description = "IAM ARNs allowed to change the vault's policy and lock settings. Empty = account root only."
  type        = list(string)
  default     = []
}

resource "aws_s3_bucket_policy" "backup_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backup_vault[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "TlsOnly"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.backup_vault[0].arn, "${aws_s3_bucket.backup_vault[0].arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
      {
        Sid       = "NoGovernanceBypass"
        Effect    = "Deny"
        Principal = "*"
        Action    = ["s3:BypassGovernanceRetention"]
        Resource  = "${aws_s3_bucket.backup_vault[0].arn}/*"
      },
      {
        Sid       = "LockSettingsAdminsOnly"
        Effect    = "Deny"
        Principal = "*"
        Action    = ["s3:PutBucketObjectLockConfiguration", "s3:PutBucketPolicy", "s3:DeleteBucketPolicy", "s3:PutBucketVersioning"]
        Resource  = aws_s3_bucket.backup_vault[0].arn
        Condition = {
          ArnNotLike = {
            "aws:PrincipalArn" = concat(
              ["arn:aws:iam::${local.account}:root"],
              var.backup_vault_admin_principals,
            )
          }
        }
      },
    ]
  })
  depends_on = [aws_s3_bucket_public_access_block.backup_vault]
}

# --- Replication: backups -> vault. S3 copies each new object version; the
# vault's default retention locks it on arrival. Objects written before the
# rule existed are not copied: docs/operations/backup-immutable.md,
# "Existing backups" (S3 Batch Replication, one command).

resource "aws_iam_role" "backup_replication" {
  count = local.vault_count
  name  = "${var.project}-backup-replication"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = ["s3.amazonaws.com", "batchoperations.s3.amazonaws.com"] }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "backup_replication" {
  count = local.vault_count
  name  = "${var.project}-backup-replication"
  role  = aws_iam_role.backup_replication[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadSource"
        Effect   = "Allow"
        Action   = ["s3:GetReplicationConfiguration", "s3:ListBucket", "s3:PutInventoryConfiguration"]
        Resource = aws_s3_bucket.backups.arn
      },
      {
        Sid      = "ReadSourceVersions"
        Effect   = "Allow"
        Action   = ["s3:GetObjectVersionForReplication", "s3:GetObjectVersionAcl", "s3:GetObjectVersionTagging", "s3:GetObjectRetention", "s3:GetObjectLegalHold", "s3:InitiateReplication"]
        Resource = "${aws_s3_bucket.backups.arn}/*"
      },
      {
        Sid      = "WriteVault"
        Effect   = "Allow"
        Action   = ["s3:ReplicateObject", "s3:ReplicateTags", "s3:ObjectOwnerOverrideToBucketOwner"]
        Resource = "${aws_s3_bucket.backup_vault[0].arn}/*"
      },
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "backups_to_vault" {
  count  = local.vault_count
  bucket = aws_s3_bucket.backups.id
  role   = aws_iam_role.backup_replication[0].arn

  rule {
    id     = "to-immutable-vault"
    status = "Enabled"
    filter {}
    # Deleting in `backups` (its lifecycle rule) must not delete in the vault.
    delete_marker_replication {
      status = "Disabled"
    }
    destination {
      bucket        = aws_s3_bucket.backup_vault[0].arn
      storage_class = "STANDARD_IA"
      # Replication Time Control: 99.99% of objects within 15 minutes, and
      # metrics to alarm on (docs/operations/backup-immutable.md).
      replication_time {
        status = "Enabled"
        time {
          minutes = 15
        }
      }
      metrics {
        status = "Enabled"
        event_threshold {
          minutes = 15
        }
      }
    }
  }

  depends_on = [aws_s3_bucket_versioning.backups, aws_s3_bucket_versioning.backup_vault, aws_s3_bucket_object_lock_configuration.backup_vault]
}

output "backup_vault_bucket" {
  value = var.backup_vault_enabled ? aws_s3_bucket.backup_vault[0].bucket : null
}
