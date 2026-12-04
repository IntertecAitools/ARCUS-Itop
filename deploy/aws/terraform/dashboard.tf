# --- The operations dashboard (OPS-01): one CloudWatch dashboard with the
# figures the server's monitoring jobs send (monitoring.tf, slo.tf): traffic,
# errors and response time, availability, CPU, memory, disk, database
# connections, backups and the synthetic sign-in. With monitoring_enabled.
# Traces (TRACING=on in the BFF) go to an OpenTelemetry collector; their
# dashboard is deploy/monitoring/grafana/arcus-bff.json (docs/operations/tracing.md).

resource "aws_cloudwatch_dashboard" "ops" {
  count          = var.monitoring_enabled ? 1 : 0
  dashboard_name = "${var.project}-operations"
  dashboard_body = jsonencode({
    widgets = [
      {
        type       = "text", x = 0, y = 0, width = 24, height = 2
        properties = { markdown = "## ${var.project} production\nRunbooks: docs/operations/runbooks/ · SLOs: docs/operations/slo.md · Traces: docs/operations/tracing.md" }
      },
      {
        type = "metric", x = 0, y = 2, width = 8, height = 6
        properties = {
          title   = "Requests and 5xx (per minute)"
          region  = var.region
          stat    = "Sum"
          period  = 60
          metrics = [["Arcus/SLO", "Requests", "Server", var.project], [".", "Errors5xx", ".", ".", { yAxis = "right" }]]
        }
      },
      {
        type = "metric", x = 8, y = 2, width = 8, height = 6
        properties = {
          title   = "Response time p95 (ms) and share within 1 s"
          region  = var.region
          stat    = "Average"
          period  = 300
          metrics = [["Arcus/SLO", "LatencyP95Ms", "Server", var.project], [".", "Within1sPercent", ".", ".", { yAxis = "right" }]]
        }
      },
      {
        type = "metric", x = 16, y = 2, width = 8, height = 6
        properties = {
          title   = "Availability (%)"
          region  = var.region
          stat    = "Average"
          period  = 300
          metrics = [["Arcus/SLO", "Availability", "Server", var.project]]
          yAxis   = { left = { min = 95, max = 100 } }
        }
      },
      {
        type = "metric", x = 0, y = 8, width = 8, height = 6
        properties = {
          title   = "CPU, memory, disk (%)"
          region  = var.region
          stat    = "Average"
          period  = 300
          metrics = [["AWS/EC2", "CPUUtilization", "InstanceId", aws_instance.server.id], ["Arcus/Server", "MemoryUsedPercent", "Server", var.project], [".", "DiskUsedPercent", ".", "."]]
          yAxis   = { left = { min = 0, max = 100 } }
        }
      },
      {
        type = "metric", x = 8, y = 8, width = 8, height = 6
        properties = {
          title   = "Database connections (% of max)"
          region  = var.region
          stat    = "Maximum"
          period  = 300
          metrics = [["Arcus/Server", "DbConnectionsPercent", "Server", var.project]]
        }
      },
      {
        type = "metric", x = 16, y = 8, width = 8, height = 6
        properties = {
          title   = "Backups: age (h) and failures"
          region  = var.region
          stat    = "Maximum"
          period  = 3600
          metrics = [["Arcus/Backup", "BackupAgeHours", "Server", var.project], [".", "BackupCopyAgeHours", ".", "."], [".", "BackupFailures", ".", ".", { yAxis = "right", stat = "Sum" }]]
        }
      },
      {
        type = "metric", x = 0, y = 14, width = 12, height = 6
        properties = {
          title   = "Outside checks (1 = passed)"
          region  = var.region
          stat    = "Minimum"
          period  = 300
          metrics = [for c in keys(local.synthetic_checks) : ["Arcus/Synthetic", "CheckSuccess", "Server", var.project, "Check", c, { label = c }]]
          yAxis   = { left = { min = 0, max = 1 } }
        }
      },
      {
        type = "alarm", x = 12, y = 14, width = 12, height = 6
        properties = {
          title = "Alarms"
          alarms = concat(
            [for a in aws_cloudwatch_metric_alarm.capacity : a.arn],
            [for a in aws_cloudwatch_metric_alarm.synthetic : a.arn],
            aws_cloudwatch_metric_alarm.backup_missed[*].arn,
            aws_cloudwatch_metric_alarm.backup_copy_missed[*].arn,
            aws_cloudwatch_metric_alarm.backup_failed[*].arn,
            aws_cloudwatch_metric_alarm.slo_availability_burn[*].arn,
            aws_cloudwatch_metric_alarm.slo_latency_burn[*].arn,
            [aws_cloudwatch_metric_alarm.server_status.arn],
          )
        }
      },
    ]
  })
}
