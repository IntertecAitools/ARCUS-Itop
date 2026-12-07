# Backup encryption keys kept apart from backup storage (readiness BKP-04).
#
# Today the backups bucket uses SSE-S3: whoever administers the account
# controls both the data and its encryption. With
# enable_backup_kms_separation = true the bucket is encrypted with a
# customer-managed KMS key whose policy splits the duties:
#
#   key administrators  (backup_key_admin_principal_arns, a separate
#                        key-admin role, ideally in a security account):
#                        manage, rotate, disable, schedule deletion; they
#                        can NOT encrypt or decrypt;
#   backup writer       (the server's role): encrypt, decrypt, generate data
#                        keys; it can NOT change or delete the key;
#   nobody else         no statement for the account root, so an account
#                        administrator's IAM rights alone do not reach it.
#
# Or, stronger: the key lives in a separate security account and only its
# ARN is given here (backup_kms_key_arn); this stack then creates no key and
# only grants the server's role the use of it (that account's key policy
# must allow the role too). docs/operations/backup-immutable.md, "Key
# separation", has the design and the review record.
#
# Off by default: while enable_backup_kms_separation is false nothing here is
# created and the bucket stays SSE-S3. Turning it on re-encrypts NEW objects
# only (existing ones keep SSE-S3 until rewritten); it does not delete data.
# It cannot be combined with the immutable vault's replication as built
# (backup-vault.tf replicates SSE-S3 objects only): see the guard below.

variable "enable_backup_kms_separation" {
  description = "Encrypt the backups bucket with a customer-managed KMS key administered apart from the backup writer."
  type        = bool
  default     = false
}

variable "backup_key_admin_principal_arns" {
  description = "IAM ARNs (separate key-admin role or account) that administer the backup key but cannot use it. Must include whoever applies this change."
  type        = list(string)
  default     = []
}

variable "backup_kms_key_arn" {
  description = "ARN of an existing backup key in a separate security account (BYOK). Empty: create one here."
  type        = string
  default     = ""
}

locals {
  backup_kms        = var.enable_backup_kms_separation
  backup_kms_create = var.enable_backup_kms_separation && var.backup_kms_key_arn == ""
  backup_kms_key_arn = !var.enable_backup_kms_separation ? "" : (
    var.backup_kms_key_arn != "" ? var.backup_kms_key_arn : aws_kms_key.backups[0].arn
  )
}

# Refuses a plan that would break the setup instead of failing half-way.
resource "terraform_data" "backup_kms_guard" {
  count = local.backup_kms ? 1 : 0
  lifecycle {
    precondition {
      condition     = var.backup_kms_key_arn != "" || length(var.backup_key_admin_principal_arns) > 0
      error_message = "enable_backup_kms_separation needs backup_key_admin_principal_arns (a key-admin role apart from the server) or backup_kms_key_arn."
    }
    precondition {
      condition     = !var.backup_vault_enabled
      error_message = "The immutable vault replicates SSE-S3 objects only. Decide the vault's encryption (docs/operations/backup-immutable.md, Key separation) before enabling both."
    }
  }
}

resource "aws_kms_key" "backups" {
  count                   = local.backup_kms_create ? 1 : 0
  description             = "Arcus Servicedesk backups (BKP-04): administered apart from the backup writer."
  key_usage               = "ENCRYPT_DECRYPT"
  deletion_window_in_days = 30
  # Symmetric key: KMS rotates the key material every year on its own.
  enable_key_rotation = true

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "KeyAdministratorsManageButCannotUse"
        Effect    = "Allow"
        Principal = { AWS = var.backup_key_admin_principal_arns }
        Action = [
          "kms:Create*", "kms:Describe*", "kms:Enable*", "kms:List*", "kms:Put*", "kms:Update*",
          "kms:Revoke*", "kms:Disable*", "kms:Get*", "kms:Delete*", "kms:TagResource", "kms:UntagResource",
          "kms:ScheduleKeyDeletion", "kms:CancelKeyDeletion", "kms:RotateKeyOnDemand",
        ]
        Resource = "*"
      },
      {
        Sid       = "BackupWriterUsesOnly"
        Effect    = "Allow"
        Principal = { AWS = aws_iam_role.server.arn }
        Action    = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"]
        Resource  = "*"
        Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } }
      },
    ]
  })

  depends_on = [terraform_data.backup_kms_guard]
}

resource "aws_kms_alias" "backups" {
  count         = local.backup_kms_create ? 1 : 0
  name          = "alias/${var.project}-backups"
  target_key_id = aws_kms_key.backups[0].key_id
}

# The server's role may use the key (needed when the key is in another
# account; harmless next to the key policy when it is here).
resource "aws_iam_role_policy" "server_backup_kms" {
  count = local.backup_kms ? 1 : 0
  name  = "${var.project}-server-backup-kms"
  role  = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "UseBackupKey"
      Effect    = "Allow"
      Action    = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey*", "kms:DescribeKey"]
      Resource  = local.backup_kms_key_arn
      Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } }
    }]
  })
}

output "backup_kms_key_arn" {
  value = local.backup_kms_key_arn == "" ? null : local.backup_kms_key_arn
}
