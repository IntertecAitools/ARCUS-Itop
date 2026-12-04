# --- Just-in-time server access with recorded sessions (SEC-20). Off until
# server_jit_access_enabled = true.
#
# Today staff reach the server through Session Manager with their own IAM
# rights. With this on:
#   - a role, <project>-server-jit, is the only way in for people: it can be
#     assumed only with MFA, for at most server_jit_max_minutes, by the
#     principals in server_jit_principals, and only while it carries an
#     approval (the session tag ApprovedTicket, set by the approver's
#     script deploy/aws/scripts/grant-server-access.ps1);
#   - it may start sessions on the production server only, and only with our
#     own session document, which records every session (input and output) to
#     CloudWatch Logs, encrypted with our KMS key, kept server_jit_log_days;
#   - an alarm emails the notify list whenever a session starts.
# The account-wide Session Manager preferences are not touched (shared
# account): the document is ours, and the role must use it.
# Procedure and quarterly review: docs/policies/SEC-20-server-access.md.

variable "server_jit_access_enabled" {
  type    = bool
  default = false
}

# IAM principal ARNs (users or SSO permission-set roles) who may request access.
variable "server_jit_principals" {
  type    = list(string)
  default = []
}

# Longest session the role gives (15 to 60 minutes; one hour is the AWS
# minimum for a role's maximum, so the credentials are limited per request).
variable "server_jit_max_minutes" {
  type    = number
  default = 60
  validation {
    condition     = var.server_jit_max_minutes >= 15 && var.server_jit_max_minutes <= 60
    error_message = "server_jit_max_minutes is 15 to 60."
  }
}

variable "server_jit_log_days" {
  type    = number
  default = 365
}

locals {
  jit = var.server_jit_access_enabled ? 1 : 0
}

resource "aws_kms_key" "sessions" {
  count               = local.jit
  description         = "${var.project}: Session Manager session logs"
  enable_key_rotation = true
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "Account"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${local.account}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "CloudWatchLogs"
        Effect    = "Allow"
        Principal = { Service = "logs.${var.region}.amazonaws.com" }
        Action    = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
        Resource  = "*"
        Condition = { ArnLike = { "kms:EncryptionContext:aws:logs:arn" = "arn:aws:logs:${var.region}:${local.account}:log-group:/${var.project}/server-sessions" } }
      },
    ]
  })
}

resource "aws_cloudwatch_log_group" "sessions" {
  count             = local.jit
  name              = "/${var.project}/server-sessions"
  retention_in_days = var.server_jit_log_days
  kms_key_id        = aws_kms_key.sessions[0].arn
}

# Our session document: a shell, with every session streamed to the log group.
resource "aws_ssm_document" "session" {
  count           = local.jit
  name            = "${var.project}-SessionRecorded"
  document_type   = "Session"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "1.0"
    description   = "Arcus Servicedesk: recorded shell on the production server (SEC-20)"
    sessionType   = "Standard_Stream"
    inputs = {
      cloudWatchLogGroupName      = aws_cloudwatch_log_group.sessions[0].name
      cloudWatchEncryptionEnabled = true
      cloudWatchStreamingEnabled  = true
      kmsKeyId                    = aws_kms_key.sessions[0].arn
      idleSessionTimeout          = "20"
      maxSessionDuration          = tostring(var.server_jit_max_minutes)
      runAsEnabled                = false
      shellProfile                = { linux = "cd ~ && echo \"Recorded session (SEC-20). Ticket: $${ARCUS_TICKET:-see the approval}\"" }
    }
  })
}

resource "aws_iam_role" "server_jit" {
  count                = local.jit
  name                 = "${var.project}-server-jit"
  description          = "Just-in-time access to the production server through recorded Session Manager sessions (SEC-20)"
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = length(var.server_jit_principals) > 0 ? var.server_jit_principals : ["arn:aws:iam::${local.account}:root"] }
      Action    = ["sts:AssumeRole", "sts:TagSession"]
      Condition = {
        Bool                        = { "aws:MultiFactorAuthPresent" = "true" }
        NumericLessThan             = { "aws:MultiFactorAuthAge" = "3600" }
        StringLike                  = { "aws:RequestTag/ApprovedTicket" = "?*" }
        "ForAllValues:StringEquals" = { "sts:TransitiveTagKeys" = ["ApprovedTicket"] }
      }
    }]
  })
}

resource "aws_iam_role_policy" "server_jit" {
  count = local.jit
  name  = "${var.project}-server-jit"
  role  = aws_iam_role.server_jit[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "StartRecordedSessionOnTheServer"
        Effect = "Allow"
        Action = ["ssm:StartSession"]
        Resource = [
          aws_instance.server.arn,
          aws_ssm_document.session[0].arn,
        ]
        Condition = { BoolIfExists = { "ssm:SessionDocumentAccessCheck" = "true" } }
      },
      {
        Sid      = "OwnSessions"
        Effect   = "Allow"
        Action   = ["ssm:TerminateSession", "ssm:ResumeSession"]
        Resource = "arn:aws:ssm:*:*:session/$${aws:userid}-*"
      },
      {
        Sid      = "SeeTheServer"
        Effect   = "Allow"
        Action   = ["ssm:DescribeInstanceInformation", "ssm:DescribeSessions", "ec2:DescribeInstances"]
        Resource = "*"
      },
      {
        Sid      = "SessionEncryption"
        Effect   = "Allow"
        Action   = ["kms:GenerateDataKey"]
        Resource = aws_kms_key.sessions[0].arn
      },
    ]
  })
}

# The server must be able to write the session stream to the encrypted group.
resource "aws_iam_role_policy" "server_session_logs" {
  count = local.jit
  name  = "${var.project}-server-session-logs"
  role  = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogGroups", "logs:DescribeLogStreams"]
        Resource = ["${aws_cloudwatch_log_group.sessions[0].arn}:*", aws_cloudwatch_log_group.sessions[0].arn]
      },
      {
        Effect   = "Allow"
        Action   = ["logs:DescribeLogGroups"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.sessions[0].arn
      },
    ]
  })
}

# Every session start emails the notify list (CloudTrail management event).
resource "aws_cloudwatch_event_rule" "session_started" {
  count       = local.jit
  name        = "${var.project}-server-session-started"
  description = "A Session Manager session started on the production server (SEC-20)"
  event_pattern = jsonencode({
    source        = ["aws.ssm"]
    "detail-type" = ["AWS API Call via CloudTrail"]
    detail = {
      eventName         = ["StartSession"]
      requestParameters = { target = [aws_instance.server.id] }
    }
  })
}

resource "aws_cloudwatch_event_target" "session_started" {
  count = local.jit
  rule  = aws_cloudwatch_event_rule.session_started[0].name
  arn   = aws_sns_topic.notify.arn
  input_transformer {
    input_paths    = { who = "$.detail.userIdentity.arn", at = "$.time", tag = "$.detail.userIdentity.sessionContext.sessionIssuer.userName" }
    input_template = "\"Server session started at <at> by <who> (<tag>). Check the ticket and the recording in /${var.project}/server-sessions.\""
  }
}

output "server_jit_role_arn" {
  value = var.server_jit_access_enabled ? aws_iam_role.server_jit[0].arn : null
}

output "server_session_document" {
  value = var.server_jit_access_enabled ? aws_ssm_document.session[0].name : null
}
