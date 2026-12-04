# --- Internal SLOs (readiness HA-10). docs/operations/slo.md
#
# Internal only: never published to customers (the status page shows
# incidents and maintenance, no figures). With monitoring_enabled, like
# monitoring.tf: the server's arcus-slo job writes Arcus/SLO every minute.
#
#   Availability    99.5 % of minutes over 28 days with the whole chain up
#                   (server probe), cross-checked by the outside synthetic
#                   page check (Arcus/Synthetic, monitoring.tf).
#   Response time   95 % of API requests within 1 s and 99 % within 3 s,
#                   over 28 days.
#
# One dashboard (USD 3 a month beyond an account's first three) and two
# fast-burn alarms that email before a month's error budget is gone.

variable "slo_availability_target" {
  type    = number
  default = 99.5
}

variable "slo_within_1s_target" {
  type    = number
  default = 95
}

variable "slo_within_3s_target" {
  type    = number
  default = 99
}

locals {
  slo_dims = ["Server", var.project]
  # 28 days, the SLO window, in seconds (CloudWatch's longest single-value period is 30 days).
  slo_window = 2419200
}

resource "aws_cloudwatch_dashboard" "slo" {
  count          = local.mon
  dashboard_name = "${var.project}-slo"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "text", x = 0, y = 0, width = 24, height = 2,
        properties = {
          markdown = "**Internal SLOs** (not published). Availability target ${var.slo_availability_target} %, ${var.slo_within_1s_target} % of API requests within 1 s, ${var.slo_within_3s_target} % within 3 s, over 28 days. How to read this: docs/operations/slo.md"
        }
      },
      {
        type = "metric", x = 0, y = 2, width = 8, height = 5,
        properties = {
          title = "Availability, last 28 days (%)", view = "singleValue", region = var.region,
          stat  = "Average", period = local.slo_window, setPeriodToTimeRange = true,
          metrics = [
            concat(["Arcus/SLO", "Availability"], local.slo_dims, [{ label = "Server probe (every minute)" }]),
            ["Arcus/Synthetic", "CheckSuccess", "Server", var.project, "Check", "Page", { label = "Outside check (every 5 min), 0-1" }],
          ]
        }
      },
      {
        type = "metric", x = 8, y = 2, width = 8, height = 5,
        properties = {
          title = "Response time, last 28 days (% within)", view = "singleValue", region = var.region,
          stat  = "Average", period = local.slo_window, setPeriodToTimeRange = true,
          # The average of the per-minute shares: busy and quiet minutes weigh
          # the same (docs/operations/slo.md, "Reading the figures").
          metrics = [
            concat(["Arcus/SLO", "Within1sPercent"], local.slo_dims, [{ label = "Within 1 s" }]),
            concat(["Arcus/SLO", "Within3sPercent"], local.slo_dims, [{ label = "Within 3 s" }]),
          ]
        }
      },
      {
        type = "metric", x = 16, y = 2, width = 8, height = 5,
        properties = {
          title = "Requests and server errors, last 28 days", view = "singleValue", region = var.region,
          stat  = "Sum", period = local.slo_window, setPeriodToTimeRange = true,
          metrics = [
            concat(["Arcus/SLO", "Requests"], local.slo_dims),
            concat(["Arcus/SLO", "Errors5xx"], local.slo_dims),
          ]
        }
      },
      {
        type = "metric", x = 0, y = 7, width = 12, height = 6,
        properties = {
          title       = "Availability per hour (%)", view = "timeSeries", region = var.region, stat = "Average", period = 3600,
          yAxis       = { left = { min = 90, max = 100 } },
          annotations = { horizontal = [{ value = var.slo_availability_target, label = "Target" }] },
          metrics     = [concat(["Arcus/SLO", "Availability"], local.slo_dims)]
        }
      },
      {
        type = "metric", x = 12, y = 7, width = 12, height = 6,
        properties = {
          title = "API response time (ms, per 5 minutes)", view = "timeSeries", region = var.region, period = 300,
          metrics = [
            concat(["Arcus/SLO", "LatencyP95Ms"], local.slo_dims, [{ stat = "Average", label = "p95" }]),
            concat(["Arcus/SLO", "LatencyP99Ms"], local.slo_dims, [{ stat = "Maximum", label = "p99 (worst minute)" }]),
            concat(["Arcus/SLO", "ProbeLatencyMs"], local.slo_dims, [{ stat = "Average", label = "Probe" }]),
          ]
        }
      },
      {
        type = "metric", x = 0, y = 13, width = 12, height = 6,
        properties = {
          title = "Requests and 5xx per 5 minutes", view = "timeSeries", region = var.region, stat = "Sum", period = 300,
          metrics = [
            concat(["Arcus/SLO", "Requests"], local.slo_dims),
            concat(["Arcus/SLO", "Errors5xx"], local.slo_dims, [{ yAxis = "right" }]),
          ]
        }
      },
      {
        type = "metric", x = 12, y = 13, width = 12, height = 6,
        properties = {
          title = "Share within 1 s / 3 s (%, per 5 minutes)", view = "timeSeries", region = var.region, stat = "Average", period = 300,
          yAxis = { left = { min = 80, max = 100 } },
          metrics = [
            concat(["Arcus/SLO", "Within1sPercent"], local.slo_dims),
            concat(["Arcus/SLO", "Within3sPercent"], local.slo_dims),
          ]
        }
      },
    ]
  })
}

# Fast burn: at these rates a 28-day error budget lasts about two days.
# 99.5 % allows 0.5 % down; 14x that over an hour is 7 % down -> below 93 %.
resource "aws_cloudwatch_metric_alarm" "slo_availability_burn" {
  count               = local.mon
  alarm_name          = "${var.project}-slo-availability-burn"
  alarm_description   = "Availability below 93 % over the last hour: the month's SLO error budget is burning fast. docs/operations/slo.md"
  namespace           = "Arcus/SLO"
  metric_name         = "Availability"
  dimensions          = local.server
  statistic           = "Average"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 100 - 14 * (100 - var.slo_availability_target)
  comparison_operator = "LessThanThreshold"
  # No readings at all is the server or its job down: the capacity and synthetic alarms cover that.
  treat_missing_data = "notBreaching"
  alarm_actions      = local.alerts
  ok_actions         = local.alerts
}

resource "aws_cloudwatch_metric_alarm" "slo_latency_burn" {
  count               = local.mon
  alarm_name          = "${var.project}-slo-latency-burn"
  alarm_description   = "Under 80 % of API requests answered within 1 s for 30 minutes (target ${var.slo_within_1s_target} %). docs/operations/slo.md"
  namespace           = "Arcus/SLO"
  metric_name         = "Within1sPercent"
  dimensions          = local.server
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 6
  datapoints_to_alarm = 6
  threshold           = 80
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alerts
  ok_actions          = local.alerts
}
