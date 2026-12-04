# --- Monitoring and alerts (readiness BKP-06, HA-13, OPS-02, OPS-07).
#
# Off until monitoring_enabled = true: while false, nothing here is created
# and the deploy turns the server's monitoring jobs off. Every alert goes to
# the existing SNS topic (aws_sns_topic.notify, the notify_emails).
#
#   Capacity (HA-13)     CPU, memory, root disk, MySQL connections at 70 % and
#                        85 %. CPU from EC2; the rest from the server's
#                        arcus-metrics job (server/monitoring/), every minute.
#   Backups (BKP-06)     newest backup on the server and in S3 older than
#                        26 hours (missed or failed), or a failure logged;
#                        from the server's hourly arcus-backup-check job.
#                        A daily backup report email at 07:00 UAE (Lambda).
#   Synthetic (OPS-02)   every 5 minutes from outside, through CloudFront:
#                        the home page, and (synthetic_signin_enabled) a
#                        sign-in as a monitoring portal account plus its
#                        ticket list; optionally a ticket created and
#                        withdrawn every hour (synthetic_create_ticket).
#   Certificates (OPS-07) days to expiry of an ACM certificate (custom
#                        domain) below 30 and 7. The default *.cloudfront.net
#                        certificate is AWS's own and needs no alarm.
#
# About USD 5 a month (deploy/aws/README.md, "Monitoring and alerts").

locals {
  mon    = var.monitoring_enabled ? 1 : 0
  alerts = [aws_sns_topic.notify.arn]
  server = { Server = var.project }

  capacity = {
    cpu = {
      what = "CPU", namespace = "AWS/EC2", metric = "CPUUtilization",
      dims = { InstanceId = aws_instance.server.id }, period = 300, periods = 3, missing = "missing"
    }
    memory = {
      what = "Memory", namespace = "Arcus/Server", metric = "MemoryUsedPercent",
      dims = local.server, period = 300, periods = 2, missing = "missing"
    }
    disk = {
      what = "Root disk", namespace = "Arcus/Server", metric = "DiskUsedPercent",
      dims = local.server, period = 300, periods = 1, missing = "missing"
    }
    db-connections = {
      what = "MySQL connections", namespace = "Arcus/Server", metric = "DbConnectionsPercent",
      dims = local.server, period = 300, periods = 2, missing = "notBreaching"
    }
  }
  capacity_alarms = var.monitoring_enabled ? {
    for pair in setproduct(keys(local.capacity), var.capacity_alert_percents) :
    "${pair[0]}-${pair[1]}" => merge(local.capacity[pair[0]], { threshold = pair[1] })
  } : {}

  synthetic_checks = merge(
    { Page = 300 },
    var.synthetic_signin_enabled ? { SignIn = 300 } : {},
    var.synthetic_create_ticket ? { CreateTicket = 3600 } : {},
  )
  synthetic_login_param = "/${var.project}/monitor/synthetic-login"
}

# --- The server may write its own metrics (three namespaces only; Arcus/SLO: slo.tf).

resource "aws_iam_role_policy" "server_metrics" {
  count = local.mon
  name  = "${var.project}-server-metrics"
  role  = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "cloudwatch:PutMetricData"
      Resource  = "*"
      Condition = { StringEquals = { "cloudwatch:namespace" = ["Arcus/Server", "Arcus/Backup", "Arcus/SLO"] } }
    }]
  })
}

# --- Capacity (HA-13)

resource "aws_cloudwatch_metric_alarm" "capacity" {
  for_each            = local.capacity_alarms
  alarm_name          = "${var.project}-${each.key}"
  alarm_description   = "${each.value.what} above ${each.value.threshold}% on the Arcus Servicedesk server (${each.value.threshold >= 85 ? "act now" : "plan capacity"}). docs/operations/incident-process.md"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dims
  statistic           = "Average"
  period              = each.value.period
  evaluation_periods  = each.value.periods
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = each.value.missing
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}

# --- Backups (BKP-06)

resource "aws_cloudwatch_metric_alarm" "backup_missed" {
  count               = local.mon
  alarm_name          = "${var.project}-backup-missed"
  alarm_description   = "No complete backup on the server for more than 26 hours (missed or failed), or the server stopped reporting. deploy/aws/README.md, Monitoring and alerts"
  namespace           = "Arcus/Backup"
  metric_name         = "BackupAgeHours"
  dimensions          = local.server
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 3
  datapoints_to_alarm = 1
  threshold           = 26
  comparison_operator = "GreaterThanThreshold"
  # The hourly job not reporting at all is a problem too.
  treat_missing_data = "breaching"
  alarm_actions      = local.alerts
  ok_actions         = local.alerts
}

resource "aws_cloudwatch_metric_alarm" "backup_copy_missed" {
  count               = local.mon
  alarm_name          = "${var.project}-backup-copy-missed"
  alarm_description   = "No backup copied to S3 for more than 26 hours: the off-server copy is not happening. Runbook: deploy/aws/README.md, Monitoring and alerts; docs/operations/incident-process.md"
  namespace           = "Arcus/Backup"
  metric_name         = "BackupCopyAgeHours"
  dimensions          = local.server
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 26
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}

resource "aws_cloudwatch_metric_alarm" "backup_failed" {
  count               = local.mon
  alarm_name          = "${var.project}-backup-failed"
  alarm_description   = "The nightly backup logged a failure (docker compose logs backup on the server). Runbook: deploy/aws/README.md, Monitoring and alerts; docs/operations/incident-process.md"
  namespace           = "Arcus/Backup"
  metric_name         = "BackupFailures"
  dimensions          = local.server
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}

# --- The ops-checks Lambda: synthetic checks and the daily backup report.

data "archive_file" "ops_checks" {
  count       = local.mon
  type        = "zip"
  output_path = "${path.module}/.build/ops-checks.zip"
  source {
    filename = "index.mjs"
    content  = file("${path.module}/../ops-checks/index.mjs")
  }
  source {
    filename = "checks.mjs"
    content  = file("${path.module}/../ops-checks/checks.mjs")
  }
  source {
    filename = "report.mjs"
    content  = file("${path.module}/../ops-checks/report.mjs")
  }
}

resource "aws_iam_role" "ops_checks" {
  count = local.mon
  name  = "${var.project}-ops-checks"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "ops_checks" {
  count = local.mon
  name  = "${var.project}-ops-checks"
  role  = aws_iam_role.ops_checks[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "Logs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.ops_checks[0].arn}:*"
      },
      {
        Sid       = "Metrics"
        Effect    = "Allow"
        Action    = "cloudwatch:PutMetricData"
        Resource  = "*"
        Condition = { StringEquals = { "cloudwatch:namespace" = "Arcus/Synthetic" } }
      },
      {
        Sid      = "AlarmStates"
        Effect   = "Allow"
        Action   = "cloudwatch:DescribeAlarms"
        Resource = "*"
      },
      {
        Sid      = "MonitoringLogin"
        Effect   = "Allow"
        Action   = "ssm:GetParameter"
        Resource = "arn:aws:ssm:${var.region}:${local.account}:parameter${local.synthetic_login_param}"
      },
      {
        Sid       = "DecryptMonitoringLogin"
        Effect    = "Allow"
        Action    = "kms:Decrypt"
        Resource  = "*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.${var.region}.amazonaws.com" } }
      },
      {
        Sid      = "BackupList"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.backups.arn
      },
      {
        Sid      = "Snapshots"
        Effect   = "Allow"
        Action   = "ec2:DescribeSnapshots"
        Resource = "*"
      },
      {
        Sid      = "Report"
        Effect   = "Allow"
        Action   = "sns:Publish"
        Resource = aws_sns_topic.notify.arn
      },
    ]
  })
}

resource "aws_cloudwatch_log_group" "ops_checks" {
  count             = local.mon
  name              = "/aws/lambda/${var.project}-ops-checks"
  retention_in_days = 30
}

resource "aws_lambda_function" "ops_checks" {
  count            = local.mon
  function_name    = "${var.project}-ops-checks"
  description      = "Arcus synthetic checks (every 5 min) and the daily backup report"
  role             = aws_iam_role.ops_checks[0].arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.ops_checks[0].output_path
  source_code_hash = data.archive_file.ops_checks[0].output_base64sha256
  timeout          = 60
  memory_size      = 256
  environment {
    variables = {
      PROJECT           = var.project
      APP_URL           = "https://${aws_cloudfront_distribution.app.domain_name}"
      CREDENTIALS_PARAM = var.synthetic_signin_enabled || var.synthetic_create_ticket ? local.synthetic_login_param : ""
      BACKUP_BUCKET     = aws_s3_bucket.backups.bucket
      TOPIC_ARN         = aws_sns_topic.notify.arn
    }
  }
  depends_on = [aws_cloudwatch_log_group.ops_checks]
}

locals {
  ops_schedules = var.monitoring_enabled ? merge(
    {
      synthetic     = { schedule = "rate(5 minutes)", input = { check = "synthetic" } }
      backup-report = { schedule = "cron(0 3 * * ? *)", input = { check = "backup-report" } } # 07:00 UAE
    },
    var.synthetic_create_ticket ? {
      create-ticket = { schedule = "rate(1 hour)", input = { check = "synthetic", createTicket = true } }
    } : {},
  ) : {}
}

resource "aws_cloudwatch_event_rule" "ops_checks" {
  for_each            = local.ops_schedules
  name                = "${var.project}-ops-${each.key}"
  description         = "Runs the ops-checks Lambda: ${each.key}"
  schedule_expression = each.value.schedule
}

resource "aws_cloudwatch_event_target" "ops_checks" {
  for_each = local.ops_schedules
  rule     = aws_cloudwatch_event_rule.ops_checks[each.key].name
  arn      = aws_lambda_function.ops_checks[0].arn
  input    = jsonencode(each.value.input)
}

resource "aws_lambda_permission" "ops_checks" {
  for_each      = local.ops_schedules
  statement_id  = "events-${each.key}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ops_checks[0].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.ops_checks[each.key].arn
}

# --- Synthetic checks (OPS-02): two failed runs in a row (10 minutes), or
# no result at all (the checks themselves broken), raise the alarm.

resource "aws_cloudwatch_metric_alarm" "synthetic" {
  for_each            = var.monitoring_enabled ? local.synthetic_checks : {}
  alarm_name          = "${var.project}-synthetic-${lower(each.key)}"
  alarm_description   = "Synthetic check ${each.key} failing from outside (Lambda ${var.project}-ops-checks, its log says why). Runbook: deploy/aws/README.md, Monitoring and alerts; docs/operations/incident-process.md"
  namespace           = "Arcus/Synthetic"
  metric_name         = "CheckSuccess"
  dimensions          = { Server = var.project, Check = each.key }
  statistic           = "Minimum"
  period              = each.value
  evaluation_periods  = each.value == 300 ? 2 : 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}

# --- Certificates (OPS-07): only with a custom domain's ACM certificate.

resource "aws_cloudwatch_metric_alarm" "certificate" {
  for_each            = var.monitoring_enabled && var.certificate_arn != "" ? toset(["30", "7"]) : toset([])
  alarm_name          = "${var.project}-certificate-${each.key}-days"
  alarm_description   = "The site's certificate expires in under ${each.key} days and ACM has not renewed it (check its DNS validation record). Runbook: deploy/aws/README.md, Monitoring and alerts; docs/operations/incident-process.md"
  namespace           = "AWS/CertificateManager"
  metric_name         = "DaysToExpiry"
  dimensions          = { CertificateArn = var.certificate_arn }
  statistic           = "Minimum"
  period              = 86400
  evaluation_periods  = 1
  threshold           = tonumber(each.key)
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}
