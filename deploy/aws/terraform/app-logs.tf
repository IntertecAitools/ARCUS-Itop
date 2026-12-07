# Application log shipping (readiness OPS-12): the containers' logs go to
# CloudWatch Logs, searchable for 90 days, and are archived to S3 for a year:
#
#   containers ──(Docker awslogs driver)──► log group /<project>/app (90 days)
#        └─ subscription filter ──► Kinesis Data Firehose ──► S3 app-logs bucket
#                                                             (gzip, 365 days)
#
# Off by default: while enable_app_log_shipping is false nothing here is
# created and the server keeps Docker's local json-file rotation. When on,
# a NEW server's first boot (user-data.sh) sets Docker's log driver to
# awslogs. The running server is not replaced (user_data is ignored after
# creation): docs/operations/data-retention.md, "Application logs", has the
# one-time command for it. Costs: CloudWatch ingestion and storage, Firehose
# and S3, roughly proportional to log volume (a few USD a month today).

variable "enable_app_log_shipping" {
  description = "Ship container logs to CloudWatch Logs (90 days) and archive them to S3 (365 days)."
  type        = bool
  default     = false
}

variable "app_log_retention_days" {
  description = "Days the app log group keeps logs searchable."
  type        = number
  default     = 90
}

variable "app_log_archive_days" {
  description = "Days the S3 archive keeps app logs."
  type        = number
  default     = 365
}

locals {
  app_logs      = var.enable_app_log_shipping ? 1 : 0
  app_log_group = "/${var.project}/app"
}

resource "aws_cloudwatch_log_group" "app" {
  count             = local.app_logs
  name              = local.app_log_group
  retention_in_days = var.app_log_retention_days
}

# The server writes into the group (Docker's awslogs driver, as dockerd).
resource "aws_iam_role_policy" "server_app_logs" {
  count = local.app_logs
  name  = "${var.project}-server-app-logs"
  role  = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "AppLogs"
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
      Resource = "${aws_cloudwatch_log_group.app[0].arn}:*"
    }]
  })
}

# --- The archive bucket.

resource "aws_s3_bucket" "app_logs" {
  count  = local.app_logs
  bucket = "${var.project}-app-logs-${local.account}"
}

resource "aws_s3_bucket_public_access_block" "app_logs" {
  count                   = local.app_logs
  bucket                  = aws_s3_bucket.app_logs[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "app_logs" {
  count  = local.app_logs
  bucket = aws_s3_bucket.app_logs[0].id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "app_logs" {
  count  = local.app_logs
  bucket = aws_s3_bucket.app_logs[0].id
  rule {
    id     = "expire-app-logs"
    status = "Enabled"
    filter {}
    expiration {
      days = var.app_log_archive_days
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

resource "aws_s3_bucket_policy" "app_logs" {
  count  = local.app_logs
  bucket = aws_s3_bucket.app_logs[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "TlsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.app_logs[0].arn, "${aws_s3_bucket.app_logs[0].arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.app_logs]
}

# --- Export path: log group -> Firehose -> S3.

resource "aws_iam_role" "app_logs_firehose" {
  count = local.app_logs
  name  = "${var.project}-app-logs-firehose"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "firehose.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "sts:ExternalId" = local.account } }
    }]
  })
}

resource "aws_iam_role_policy" "app_logs_firehose" {
  count = local.app_logs
  name  = "write-archive"
  role  = aws_iam_role.app_logs_firehose[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["s3:AbortMultipartUpload", "s3:GetBucketLocation", "s3:GetObject", "s3:ListBucket",
      "s3:ListBucketMultipartUploads", "s3:PutObject"]
      Resource = [aws_s3_bucket.app_logs[0].arn, "${aws_s3_bucket.app_logs[0].arn}/*"]
    }]
  })
}

resource "aws_kinesis_firehose_delivery_stream" "app_logs" {
  count       = local.app_logs
  name        = "${var.project}-app-logs"
  destination = "extended_s3"

  extended_s3_configuration {
    role_arn            = aws_iam_role.app_logs_firehose[0].arn
    bucket_arn          = aws_s3_bucket.app_logs[0].arn
    prefix              = "app/!{timestamp:yyyy/MM/dd}/"
    error_output_prefix = "errors/!{firehose:error-output-type}/!{timestamp:yyyy/MM/dd}/"
    buffering_interval  = 300
    buffering_size      = 5
    # CloudWatch Logs already delivers gzip; Firehose stores it as it comes.
    compression_format = "UNCOMPRESSED"
  }

  server_side_encryption {
    enabled  = true
    key_type = "AWS_OWNED_CMK"
  }
}

resource "aws_iam_role" "app_logs_subscription" {
  count = local.app_logs
  name  = "${var.project}-app-logs-subscription"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "logs.${var.region}.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringLike = { "aws:SourceArn" = "arn:aws:logs:${var.region}:${local.account}:*" } }
    }]
  })
}

resource "aws_iam_role_policy" "app_logs_subscription" {
  count = local.app_logs
  name  = "put-to-firehose"
  role  = aws_iam_role.app_logs_subscription[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["firehose:PutRecord", "firehose:PutRecordBatch"]
      Resource = aws_kinesis_firehose_delivery_stream.app_logs[0].arn
    }]
  })
}

resource "aws_cloudwatch_log_subscription_filter" "app_logs" {
  count           = local.app_logs
  name            = "${var.project}-app-logs-archive"
  log_group_name  = aws_cloudwatch_log_group.app[0].name
  filter_pattern  = ""
  destination_arn = aws_kinesis_firehose_delivery_stream.app_logs[0].arn
  role_arn        = aws_iam_role.app_logs_subscription[0].arn
  depends_on      = [aws_iam_role_policy.app_logs_subscription]
}

output "app_log_group" {
  value = var.enable_app_log_shipping ? local.app_log_group : null
}
