data "aws_caller_identity" "current" {}

locals {
  account  = data.aws_caller_identity.current.account_id
  registry = "${local.account}.dkr.ecr.${var.region}.amazonaws.com"
  # Compose image names are ${ARCUS_REGISTRY}arcus-bff etc.
  image_base = "${local.registry}/${var.project}/"
  # SSM parameters the server turns into prod.env and itop.env.
  param_path = "/${var.project}/prod"
}

# --- Network: the server's security group is the boundary. The app port
# from CloudFront only; no SSH (Session Manager).

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "server" {
  name        = "${var.project}-server"
  description = "Arcus Servicedesk: app port from CloudFront only, no SSH"
  vpc_id      = var.vpc_id

  # Closed once origin TLS is complete (edge-security.tf, origin_tls_close_http).
  dynamic "ingress" {
    for_each = var.origin_tls_close_http ? [] : [8088]
    content {
      description     = "App (web container) from CloudFront"
      from_port       = ingress.value
      to_port         = ingress.value
      protocol        = "tcp"
      prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
    }
  }

  # DPP-06, origin TLS (edge-security.tf, origin_tls_domain): HTTPS from CloudFront only.
  dynamic "ingress" {
    for_each = var.origin_tls_domain != "" ? [443] : []
    content {
      description     = "HTTPS (origin TLS) from CloudFront"
      from_port       = ingress.value
      to_port         = ingress.value
      protocol        = "tcp"
      prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
    }
  }

  egress {
    description = "Updates, ECR, S3, SSM, Bedrock, Microsoft 365 mail"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project}-server" }
}

# --- Image registry

resource "aws_ecr_repository" "app" {
  for_each             = toset(["arcus-bff", "arcus-web", "arcus-itop"])
  name                 = "${var.project}/${each.key}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = var.image_signing_enabled ? "Keep the 60 newest images and signatures (the rollback range)" : "Keep the 30 newest images (the rollback range)"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = local.ecr_keep_images }
      action       = { type = "expire" }
    }]
  })
}

# --- Buckets: backups (copied off the server nightly and before each
# deploy) and the pipeline's artifacts (release bundles).

resource "aws_s3_bucket" "backups" {
  bucket = "${var.project}-backups-${local.account}"
}

resource "aws_s3_bucket" "pipeline" {
  bucket        = "${var.project}-pipeline-${local.account}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "all" {
  for_each                = { backups = aws_s3_bucket.backups.id, pipeline = aws_s3_bucket.pipeline.id }
  bucket                  = each.value
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "all" {
  for_each = { backups = aws_s3_bucket.backups.id, pipeline = aws_s3_bucket.pipeline.id }
  bucket   = each.value
  # The backups bucket moves to the separated KMS key only when
  # enable_backup_kms_separation is true (backup-kms.tf); otherwise SSE-S3.
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = each.key == "backups" && local.backup_kms_key_arn != "" ? "aws:kms" : "AES256"
      kms_master_key_id = each.key == "backups" && local.backup_kms_key_arn != "" ? local.backup_kms_key_arn : null
    }
    bucket_key_enabled = each.key == "backups" && local.backup_kms_key_arn != "" ? true : null
  }
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

# One rule for the whole bucket (backup_retention_days, 90) unless
# backup_lifecycle_by_prefix is true (BKP-11, backup-retention.tf): then
# daily/ 35 days, monthly/ 365 days, binlog/ 8 days.
resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  dynamic "rule" {
    for_each = var.backup_lifecycle_by_prefix ? {} : { all = var.backup_retention_days }
    content {
      id     = "expire-old-backups"
      status = "Enabled"
      filter {}
      expiration {
        days = rule.value
      }
      noncurrent_version_expiration {
        noncurrent_days = 7
      }
    }
  }

  dynamic "rule" {
    for_each = var.backup_lifecycle_by_prefix ? local.backup_prefix_retention : {}
    content {
      id     = "expire-${trimsuffix(rule.key, "/")}"
      status = "Enabled"
      filter {
        prefix = rule.key
      }
      expiration {
        days = rule.value
      }
      noncurrent_version_expiration {
        noncurrent_days = 7
      }
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "pipeline" {
  bucket = aws_s3_bucket.pipeline.id
  rule {
    id     = "expire-artifacts"
    status = "Enabled"
    filter {}
    expiration {
      days = 180
    }
  }
}

# --- Notifications: deploy approvals, pipeline failures, server alarms.

resource "aws_sns_topic" "notify" {
  name = "${var.project}-notify"
}

resource "aws_sns_topic_policy" "notify" {
  arn = aws_sns_topic.notify.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AwsServicesPublish"
      Effect    = "Allow"
      Principal = { Service = ["events.amazonaws.com", "cloudwatch.amazonaws.com"] }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.notify.arn
    }]
  })
}

resource "aws_sns_topic_subscription" "email" {
  for_each  = toset(var.notify_emails)
  topic_arn = aws_sns_topic.notify.arn
  protocol  = "email"
  endpoint  = each.value
}
