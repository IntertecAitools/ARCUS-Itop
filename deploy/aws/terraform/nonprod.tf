# --- Non-production: staging and demo (readiness ARC-09).
#
# Off until nonprod_enabled = true. One server, separate from production in
# everything that matters (docs/operations/environments.md):
#   - two stacks, staging (port 8088) and demo (port 8089), each with its own
#     settings (/<project>/staging/*, /<project>/demo/*), own secrets and own
#     CloudFront address;
#   - its own IAM role, which EXPLICITLY DENIES production's backups,
#     production settings and the monitoring login: no production data can
#     reach it, even if a broader permission is added later by mistake;
#   - no backups (seed data only).
#
# Cheapest by default (option A, about USD 12 a month): stopped except when
# someone starts it (EC2 console -> Start, or `aws ec2 start-instances`), and
# stopped again every evening at nonprod_stop_time (UAE) so it is never
# forgotten. nonprod_weekday_hours = true also starts it 07:00 Monday to
# Friday (option B, about USD 34).

locals {
  np          = var.nonprod_enabled ? 1 : 0
  np_stacks   = var.nonprod_enabled ? { staging = 8088, demo = 8089 } : {}
  np_cdn_list = "/${var.project}/nonprod/distributions"
}

resource "aws_security_group" "nonprod" {
  count       = local.np
  name        = "${var.project}-nonprod"
  description = "Arcus non-production: staging and demo ports from CloudFront only, no SSH"
  vpc_id      = var.vpc_id

  ingress {
    description     = "Staging and demo (web containers) from CloudFront"
    from_port       = 8088
    to_port         = 8089
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  }

  egress {
    description = "Updates, ECR, S3, SSM"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project}-nonprod", Environment = "nonprod" }
}

resource "aws_iam_role" "nonprod" {
  count = local.np
  name  = "${var.project}-nonprod"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = { Environment = "nonprod" }
}

resource "aws_iam_role_policy_attachment" "nonprod_ssm" {
  count      = local.np
  role       = aws_iam_role.nonprod[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy_attachment" "nonprod_ecr" {
  count      = local.np
  role       = aws_iam_role.nonprod[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly"
}

resource "aws_iam_role_policy" "nonprod" {
  count = local.np
  name  = "${var.project}-nonprod"
  role  = aws_iam_role.nonprod[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReleaseBundles"
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = "${aws_s3_bucket.pipeline.arn}/bundles/*"
      },
      {
        Sid    = "OwnSettings"
        Effect = "Allow"
        Action = ["ssm:GetParametersByPath", "ssm:GetParameters", "ssm:GetParameter"]
        Resource = [
          "arn:aws:ssm:${var.region}:${local.account}:parameter/${var.project}/staging/*",
          "arn:aws:ssm:${var.region}:${local.account}:parameter/${var.project}/demo/*",
          "arn:aws:ssm:${var.region}:${local.account}:parameter/${var.project}/nonprod/*",
        ]
      },
      {
        Sid       = "DecryptSettings"
        Effect    = "Allow"
        Action    = ["kms:Decrypt"]
        Resource  = "*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.${var.region}.amazonaws.com" } }
      },
      {
        Sid      = "DeployLogs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
        Resource = "${aws_cloudwatch_log_group.nonprod_deploy[0].arn}:*"
      },
      {
        Sid      = "OwnCloudFrontOrigin"
        Effect   = "Allow"
        Action   = ["cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution"]
        Resource = [for d in aws_cloudfront_distribution.nonprod : d.arn]
      },
      # --- Production data never comes down (ARC-09). A Deny wins over any Allow.
      {
        Sid    = "NoProductionBackups"
        Effect = "Deny"
        Action = "s3:*"
        Resource = [
          aws_s3_bucket.backups.arn, "${aws_s3_bucket.backups.arn}/*",
        ]
      },
      {
        Sid    = "NoProductionSettings"
        Effect = "Deny"
        Action = "ssm:*"
        Resource = [
          "arn:aws:ssm:${var.region}:${local.account}:parameter${local.param_path}",
          "arn:aws:ssm:${var.region}:${local.account}:parameter${local.param_path}/*",
          "arn:aws:ssm:${var.region}:${local.account}:parameter/${var.project}/monitor/*",
        ]
      },
      {
        Sid      = "NoProductionServer"
        Effect   = "Deny"
        Action   = ["ssm:SendCommand", "ssm:StartSession", "ec2:*"]
        Resource = "arn:aws:ec2:${var.region}:${local.account}:instance/${aws_instance.server.id}"
      },
      {
        Sid      = "NoSigning"
        Effect   = "Deny"
        Action   = ["kms:Sign"]
        Resource = "*"
      },
    ]
  })
}

resource "aws_iam_instance_profile" "nonprod" {
  count = local.np
  name  = "${var.project}-nonprod"
  role  = aws_iam_role.nonprod[0].name
}

resource "aws_instance" "nonprod" {
  count                       = local.np
  ami                         = data.aws_ssm_parameter.ubuntu.value
  instance_type               = var.nonprod_instance_type
  subnet_id                   = var.subnet_id
  vpc_security_group_ids      = [aws_security_group.nonprod[0].id]
  associate_public_ip_address = true
  iam_instance_profile        = aws_iam_instance_profile.nonprod[0].name
  user_data = templatefile("${path.module}/nonprod-user-data.sh", {
    region              = var.region
    distributions_param = local.np_cdn_list
  })

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.nonprod_disk_gb
    encrypted   = true
    tags        = { Name = "${var.project}-nonprod", Environment = "nonprod" }
  }

  tags = { Name = "${var.project}-nonprod", Environment = "nonprod" }

  lifecycle {
    ignore_changes = [ami, user_data]
  }
}

resource "aws_cloudwatch_log_group" "nonprod_deploy" {
  count             = local.np
  name              = "/${var.project}/nonprod-deploy"
  retention_in_days = 30
}

# One CloudFront address per stack. The server rewrites the origin address
# after each start (arcus-cdn-origin), so Terraform leaves the origin alone.
resource "aws_cloudfront_distribution" "nonprod" {
  for_each        = local.np_stacks
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  comment         = "${var.project} ${each.key} (non-production)"
  price_class     = "PriceClass_100"

  origin {
    origin_id   = "server"
    domain_name = aws_instance.nonprod[0].public_dns

    custom_origin_config {
      http_port                = each.value
      https_port               = 443
      origin_protocol_policy   = "http-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 60
      origin_keepalive_timeout = 5
    }
  }

  default_cache_behavior {
    target_origin_id         = "server"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    compress                 = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = { Name = "${var.project}-${each.key}", Environment = each.key }

  lifecycle {
    ignore_changes = [origin]
  }
}

resource "aws_ssm_parameter" "nonprod_distributions" {
  count = local.np
  name  = local.np_cdn_list
  type  = "String"
  value = join(",", [for d in aws_cloudfront_distribution.nonprod : d.id])
}

# --- Start / stop schedule (EventBridge Scheduler, free at this volume).

resource "aws_iam_role" "nonprod_scheduler" {
  count = local.np
  name  = "${var.project}-nonprod-scheduler"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "scheduler.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "nonprod_scheduler" {
  count = local.np
  name  = "${var.project}-nonprod-start-stop"
  role  = aws_iam_role.nonprod_scheduler[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ec2:StartInstances", "ec2:StopInstances"]
      Resource = aws_instance.nonprod[0].arn
    }]
  })
}

locals {
  np_stop_hour   = split(":", var.nonprod_stop_time)[0]
  np_stop_minute = split(":", var.nonprod_stop_time)[1]
  np_schedules = var.nonprod_enabled ? merge(
    { stop = { cron = "cron(${local.np_stop_minute} ${local.np_stop_hour} * * ? *)", action = "stopInstances" } },
    var.nonprod_weekday_hours ? { start = { cron = "cron(0 7 ? * MON-FRI *)", action = "startInstances" } } : {},
  ) : {}
}

resource "aws_scheduler_schedule" "nonprod" {
  for_each                     = local.np_schedules
  name                         = "${var.project}-nonprod-${each.key}"
  schedule_expression          = each.value.cron
  schedule_expression_timezone = "Asia/Dubai"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:${each.value.action}"
    role_arn = aws_iam_role.nonprod_scheduler[0].arn
    input    = jsonencode({ InstanceIds = [aws_instance.nonprod[0].id] })
  }
}

output "nonprod_instance_id" {
  value = var.nonprod_enabled ? aws_instance.nonprod[0].id : null
}

output "nonprod_urls" {
  description = "Staging and demo addresses"
  value       = { for k, d in aws_cloudfront_distribution.nonprod : k => "https://${d.domain_name}" }
}
