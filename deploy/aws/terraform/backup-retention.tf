# Backup retention by folder (readiness BKP-11): daily copies 35 days,
# monthly copies 12 months, shipped binary logs 8 days (point-in-time
# restore, BKP-01).
#
# Off until someone decides: while backup_lifecycle_by_prefix is false the
# backups bucket keeps its one rule (everything expires after
# backup_retention_days, 90), exactly as before. Turning it on SHORTENS
# daily/ from 90 to 35 days: on the next S3 lifecycle run every daily
# backup older than 35 days is deleted. Setting it back to false restores
# the old rule (objects already deleted stay deleted).
# docs/operations/backup-immutable.md, section 3.

variable "backup_lifecycle_by_prefix" {
  description = "Expire backups per folder (daily/, monthly/, binlog/) instead of one rule for the whole bucket."
  type        = bool
  default     = false
}

variable "backup_daily_retention_days" {
  description = "Days daily backups (daily/) are kept when backup_lifecycle_by_prefix is true."
  type        = number
  default     = 35
}

variable "backup_monthly_retention_days" {
  description = "Days monthly backup copies (monthly/) are kept when backup_lifecycle_by_prefix is true."
  type        = number
  default     = 365
}

variable "backup_binlog_retention_days" {
  description = "Days shipped binary logs (binlog/) are kept when backup_lifecycle_by_prefix is true."
  type        = number
  default     = 8
}

locals {
  backup_prefix_retention = {
    "daily/"   = var.backup_daily_retention_days
    "monthly/" = var.backup_monthly_retention_days
    "binlog/"  = var.backup_binlog_retention_days
  }
}
