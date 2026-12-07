# --- The drift check's read-only role (ARC-08, .github/workflows/drift.yml).
# Off until drift_check_enabled = true. GitHub Actions signs in with its OIDC
# token: no keys are stored anywhere. The role reads (AWS ReadOnlyAccess, the
# state bucket, and decrypting this project's settings so Terraform can
# compare them); it cannot change anything. After apply, an administrator
# sets the repository variable TF_DRIFT_ROLE_ARN to the output drift_role_arn.
#
# The account is shared: an account has one OIDC provider per issuer, so an
# existing GitHub provider is reused (github_oidc_provider_arn) rather than
# created; leave it empty only if the account has none.

variable "drift_check_enabled" {
  type    = bool
  default = false
}

variable "github_oidc_provider_arn" {
  type    = string
  default = ""
}

# The repository's OIDC subject prefix when it uses immutable subject claims
# (gh api repos/<owner>/<repo>/actions/oidc/customization/sub ->
# sub_claim_prefix, e.g. "repo:Owner@123/Repo@456"). Empty: plain names only.
variable "github_oidc_sub_prefix" {
  type    = string
  default = ""
}

locals {
  drift        = var.drift_check_enabled ? 1 : 0
  oidc_arn     = var.github_oidc_provider_arn != "" ? var.github_oidc_provider_arn : try(aws_iam_openid_connect_provider.github[0].arn, "")
  state_bucket = "arcus-servicedesk-tfstate-${local.account}"
}

resource "aws_iam_openid_connect_provider" "github" {
  count          = var.drift_check_enabled && var.github_oidc_provider_arn == "" ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "drift" {
  count                = local.drift
  name                 = "${var.project}-terraform-drift"
  description          = "Read-only: the scheduled terraform plan drift check (ARC-08)"
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.oidc_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        # The drift workflow on the default branch only (schedule and manual runs).
        # Both subject forms: the plain one and, when the repository uses
        # GitHub's immutable subject claims, owner@id/repo@id.
        StringLike = { "token.actions.githubusercontent.com:sub" = compact([
          "repo:${var.github_repository}:ref:refs/heads/${var.github_branch}",
          var.github_oidc_sub_prefix != "" ? "${var.github_oidc_sub_prefix}:ref:refs/heads/${var.github_branch}" : "",
        ]) }
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "drift_read_only" {
  count      = local.drift
  role       = aws_iam_role.drift[0].name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

resource "aws_iam_role_policy" "drift" {
  count = local.drift
  name  = "${var.project}-terraform-drift"
  role  = aws_iam_role.drift[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadState"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:ListBucket"]
        Resource = ["arn:aws:s3:::${local.state_bucket}", "arn:aws:s3:::${local.state_bucket}/*"]
      },
      {
        Sid       = "ReadSettings"
        Effect    = "Allow"
        Action    = ["kms:Decrypt"]
        Resource  = "*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.${var.region}.amazonaws.com" } }
      },
      {
        # Belt and braces: ReadOnlyAccess has no writes, and none may be added.
        Sid      = "NeverWrite"
        Effect   = "Deny"
        Action   = ["s3:PutObject", "s3:DeleteObject", "iam:Put*", "iam:Attach*", "iam:Detach*", "iam:Create*", "iam:Update*", "iam:Delete*", "ec2:Run*", "ec2:Terminate*", "ec2:Modify*", "ssm:Put*", "ssm:SendCommand", "ssm:StartSession"]
        Resource = "*"
      },
    ]
  })
}

output "drift_role_arn" {
  value = var.drift_check_enabled ? aws_iam_role.drift[0].arn : null
}
