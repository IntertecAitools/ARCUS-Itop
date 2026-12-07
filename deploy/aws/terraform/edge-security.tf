# --- Edge security (SEC-19, DPP-06): AWS WAF on CloudFront, a custom
# certificate with a TLS 1.2 minimum, and TLS from CloudFront to the server.
# Every part is off until its variable is set; nothing here is applied
# without a reviewed plan (docs/security/ddos-response-plan.md, deploy/aws/README.md).
#
#   waf_enabled = true           a web ACL in front of the distribution:
#                                AWS managed common, known-bad-inputs, IP reputation
#                                and anonymous-IP rules, plus a per-IP rate limit
#                                (waf_rate_limit requests per 5 minutes) and a
#                                tighter one on the sign-in route. waf_mode = "count"
#                                first (logs only), then "block".
#   certificate_arn + cdn_aliases  the custom domain's ACM certificate (us-east-1)
#                                with minimum protocol TLSv1.2_2021 (no TLS 1.0/1.1).
#   origin_tls_domain + origin_tls_zone_id   TLS from CloudFront to the server, in
#                                four steps so the site never goes down
#                                (docs/operations/runbooks/certificate-renewal.md, "Origin TLS"):
#                                1. apply: a DNS record for the server in the zone, the
#                                   server's right to answer certbot's DNS challenge, 443
#                                   open to CloudFront;
#                                2. run deploy/aws/server/origin-tls/setup-origin-tls.sh on
#                                   the server (nginx on 443, TLS 1.2/1.3, certificate
#                                   renewed by certbot);
#                                3. origin_tls_active = true, apply: CloudFront uses HTTPS;
#                                4. origin_tls_close_http = true, apply: 8088 closed.
#
# WAF costs about USD 5 per web ACL, USD 1 per rule group and USD 0.60 per
# million requests a month, plus logs: ask the account owner before enabling.

variable "waf_enabled" {
  type    = bool
  default = false
}

# "count": rules only record what they would block (start here for two weeks);
# "block": they block.
variable "waf_mode" {
  type    = string
  default = "count"
  validation {
    condition     = contains(["count", "block"], var.waf_mode)
    error_message = "waf_mode is count or block."
  }
}

# Requests per 5 minutes from one IP address before it is blocked (all routes).
variable "waf_rate_limit" {
  type    = number
  default = 2000
}

# Requests per 5 minutes from one IP to the sign-in and password-reset routes.
variable "waf_login_rate_limit" {
  type    = number
  default = 100
}

# WAF logs (sampled requests are always visible in the console): days kept.
variable "waf_log_retention_days" {
  type    = number
  default = 90
}

# Host names on the custom certificate (e.g. ["servicedesk.example.com"]).
# With certificate_arn set, the distribution answers on them with TLSv1.2_2021.
variable "cdn_aliases" {
  type    = list(string)
  default = []
}

# The server's own DNS name with a certificate on port 443. Empty: CloudFront
# reaches the server over HTTP on 8088 inside AWS (today's setup).
variable "origin_tls_domain" {
  type    = string
  default = ""
}

# The Route 53 hosted zone (ID) the origin name is in: the record is made there
# and certbot proves the name with a TXT record in it.
variable "origin_tls_zone_id" {
  type    = string
  default = ""
  validation {
    condition     = var.origin_tls_zone_id != "" || var.origin_tls_domain == ""
    error_message = "origin_tls_domain needs origin_tls_zone_id."
  }
}

# Step 3: CloudFront connects over HTTPS (only after setup-origin-tls.sh passed).
variable "origin_tls_active" {
  type    = bool
  default = false
  validation {
    condition     = !var.origin_tls_active || var.origin_tls_domain != ""
    error_message = "origin_tls_active needs origin_tls_domain."
  }
}

# Step 4: close port 8088 (only after CloudFront has served over HTTPS).
variable "origin_tls_close_http" {
  type    = bool
  default = false
  validation {
    condition     = !var.origin_tls_close_http || var.origin_tls_active
    error_message = "origin_tls_close_http needs origin_tls_active."
  }
}

locals {
  waf           = var.waf_enabled ? 1 : 0
  custom_cert   = var.certificate_arn != "" && length(var.cdn_aliases) > 0
  origin_tls    = var.origin_tls_domain != ""
  origin_https  = local.origin_tls && var.origin_tls_active
  waf_action    = var.waf_mode == "block" ? "block" : "count"
  login_matches = ["/api/auth/login", "/api/auth/forgot-password", "/api/auth/reset-password", "/api/auth/mfa/verify"]
}

# CloudFront web ACLs live in us-east-1 whatever the stack's region.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = {
      Project     = var.project
      Environment = "prod"
      ManagedBy   = "terraform"
    }
  }
}

resource "aws_wafv2_web_acl" "edge" {
  count       = local.waf
  provider    = aws.us_east_1
  name        = "${var.project}-edge"
  description = "Arcus Servicedesk: managed rules and rate limits in front of CloudFront"
  scope       = "CLOUDFRONT"

  default_action {
    allow {}
  }

  # AWS managed rule groups: override_action none = their own block actions
  # (block mode), count = record only.
  dynamic "rule" {
    for_each = {
      AWSManagedRulesAmazonIpReputationList = 10
      AWSManagedRulesAnonymousIpList        = 20
      AWSManagedRulesCommonRuleSet          = 30
      AWSManagedRulesKnownBadInputsRuleSet  = 40
    }
    content {
      name     = rule.key
      priority = rule.value
      override_action {
        dynamic "none" {
          for_each = local.waf_action == "block" ? [1] : []
          content {}
        }
        dynamic "count" {
          for_each = local.waf_action == "count" ? [1] : []
          content {}
        }
      }
      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = rule.key
          # Uploads (attachments, data import) are larger than the common
          # rule set's 8 KB body limit: that one rule only counts.
          dynamic "rule_action_override" {
            for_each = rule.key == "AWSManagedRulesCommonRuleSet" ? ["SizeRestrictions_BODY"] : []
            content {
              name = rule_action_override.value
              action_to_use {
                count {}
              }
            }
          }
        }
      }
      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = "${var.project}-${rule.key}"
        sampled_requests_enabled   = true
      }
    }
  }

  rule {
    name     = "rate-limit-per-ip"
    priority = 50
    action {
      dynamic "block" {
        for_each = local.waf_action == "block" ? [1] : []
        content {}
      }
      dynamic "count" {
        for_each = local.waf_action == "count" ? [1] : []
        content {}
      }
    }
    statement {
      rate_based_statement {
        limit              = var.waf_rate_limit
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project}-rate-limit"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "rate-limit-sign-in"
    priority = 60
    action {
      dynamic "block" {
        for_each = local.waf_action == "block" ? [1] : []
        content {}
      }
      dynamic "count" {
        for_each = local.waf_action == "count" ? [1] : []
        content {}
      }
    }
    statement {
      rate_based_statement {
        limit              = var.waf_login_rate_limit
        aggregate_key_type = "IP"
        scope_down_statement {
          or_statement {
            dynamic "statement" {
              for_each = local.login_matches
              content {
                byte_match_statement {
                  search_string         = statement.value
                  positional_constraint = "STARTS_WITH"
                  field_to_match {
                    uri_path {}
                  }
                  text_transformation {
                    priority = 0
                    type     = "LOWERCASE"
                  }
                }
              }
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project}-rate-limit-sign-in"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.project}-edge"
    sampled_requests_enabled   = true
  }

  tags = { Name = "${var.project}-edge" }
}

# WAF logs: the group name must start with aws-waf-logs-. Cookies and the
# authorization header are redacted.
resource "aws_cloudwatch_log_group" "waf" {
  count             = local.waf
  provider          = aws.us_east_1
  name              = "aws-waf-logs-${var.project}"
  retention_in_days = var.waf_log_retention_days
}

resource "aws_wafv2_web_acl_logging_configuration" "edge" {
  count                   = local.waf
  provider                = aws.us_east_1
  resource_arn            = aws_wafv2_web_acl.edge[0].arn
  log_destination_configs = [aws_cloudwatch_log_group.waf[0].arn]

  redacted_fields {
    single_header {
      name = "cookie"
    }
  }
  redacted_fields {
    single_header {
      name = "authorization"
    }
  }
}

# An alarm when the WAF blocks (or would block) a burst: a possible attack in progress.
resource "aws_cloudwatch_metric_alarm" "waf_blocked" {
  count               = local.waf
  provider            = aws.us_east_1
  alarm_name          = "${var.project}-waf-blocked-burst"
  alarm_description   = "Many requests blocked (or counted) by the WAF in 5 minutes: follow docs/security/ddos-response-plan.md."
  namespace           = "AWS/WAFV2"
  metric_name         = local.waf_action == "block" ? "BlockedRequests" : "CountedRequests"
  dimensions          = { WebACL = aws_wafv2_web_acl.edge[0].name, Rule = "ALL" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5000
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  # The notify topic is in var.region; the alarm can use it only in the same region.
  alarm_actions = var.region == "us-east-1" ? [aws_sns_topic.notify.arn] : []
}

# --- Origin TLS, step 1: the server's name, and certbot's DNS challenge.

resource "aws_route53_record" "origin" {
  count   = local.origin_tls ? 1 : 0
  zone_id = var.origin_tls_zone_id
  name    = var.origin_tls_domain
  type    = "A"
  ttl     = 60
  # Changes after a stop/start: terraform apply updates it, like CloudFront.
  records = [aws_instance.server.public_ip]
}

resource "aws_iam_role_policy" "server_certbot" {
  count = local.origin_tls ? 1 : 0
  name  = "${var.project}-server-certbot"
  role  = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "FindTheZone"
        Effect   = "Allow"
        Action   = ["route53:ListHostedZones", "route53:GetChange"]
        Resource = "*"
      },
      {
        # TXT records for _acme-challenge.<name> only.
        Sid      = "AnswerTheChallenge"
        Effect   = "Allow"
        Action   = ["route53:ChangeResourceRecordSets"]
        Resource = "arn:aws:route53:::hostedzone/${var.origin_tls_zone_id}"
        Condition = {
          "ForAllValues:StringEquals" = {
            "route53:ChangeResourceRecordSetsNormalizedRecordNames" = ["_acme-challenge.${lower(trimsuffix(var.origin_tls_domain, "."))}"]
            "route53:ChangeResourceRecordSetsRecordTypes"           = ["TXT"]
          }
        }
      },
    ]
  })
}
