# --- Release stages (PAT-05): staging deploy and smoke test before the
# approval, canary waves before production, and a smoke test after every
# deploy. All off by default: the pipeline stays Source -> Build -> Approval
# -> Deploy until staging exists. docs/operations/release-pipeline.md.
#
#   staging_pipeline_enabled = true   (needs nonprod_enabled): every build is
#     deployed to the staging stack and smoke-tested before anyone is asked to
#     approve it. A failed staging smoke test stops the release there.
#   release_waves = [{ name = "canary", instance_id = "i-...", param_path =
#     "/arcus-servicedesk/canary", url = "https://canary.example" }]: after the
#     approval each wave is deployed and smoke-tested in order, then production.
#     A wave is a server running the release for the tenants routed to it (the
#     canary tenants: our own and early-adopter customers, by host name). Each
#     wave can hold the release for release_wave_soak_minutes before the next.
#   A smoke test runs after the production deploy too (smoke_url).

variable "staging_pipeline_enabled" {
  type    = bool
  default = false
  validation {
    condition     = !var.staging_pipeline_enabled || var.nonprod_enabled
    error_message = "staging_pipeline_enabled needs nonprod_enabled (the staging stack)."
  }
}

variable "release_waves" {
  type = list(object({
    name        = string
    instance_id = string
    param_path  = string
    url         = string
  }))
  default = []
}

# Minutes a wave keeps the release before the next wave is deployed (0: none).
# The wait is a manual approval that expires; a person promotes it earlier.
variable "release_wave_soak_minutes" {
  type    = number
  default = 60
}

# What the smoke test checks after the production deploy. Empty: the
# CloudFront address.
variable "smoke_url" {
  type    = string
  default = ""
}

locals {
  staging_pipeline = var.staging_pipeline_enabled && var.nonprod_enabled
  staging_url      = local.staging_pipeline ? "https://${aws_cloudfront_distribution.nonprod["staging"].domain_name}" : ""
  production_url   = var.smoke_url != "" ? var.smoke_url : "https://${aws_cloudfront_distribution.app.domain_name}"
  smoke_enabled    = local.staging_pipeline || length(var.release_waves) > 0 || var.smoke_url != ""
  # Servers the deploy project may send commands to, besides production.
  extra_deploy_targets = concat(
    local.staging_pipeline ? [aws_instance.nonprod[0].arn] : [],
    [for w in var.release_waves : "arn:aws:ec2:${var.region}:${local.account}:instance/${w.instance_id}"],
  )
}

# The smoke test (deploy/aws/pipeline/run-smoke.sh): from outside, through the
# public address, as a person would reach it.
resource "aws_codebuild_project" "smoke" {
  count         = local.smoke_enabled ? 1 : 0
  name          = "${var.project}-smoke"
  description   = "Arcus Servicedesk: smoke test of a deployed release"
  service_role  = aws_iam_role.codebuild.arn
  build_timeout = 15

  source {
    type      = "CODEPIPELINE"
    buildspec = "deploy/aws/buildspec-smoke.yml"
  }

  artifacts {
    type = "CODEPIPELINE"
  }

  environment {
    type         = "LINUX_CONTAINER"
    compute_type = "BUILD_GENERAL1_SMALL"
    image        = "aws/codebuild/standard:7.0"

    environment_variable {
      name  = "SMOKE_URL"
      value = local.production_url
    }
  }
}

# The deploy project may also deploy to staging and the wave servers, and the
# pipeline may run the smoke project.
resource "aws_iam_role_policy" "codebuild_release_stages" {
  count = length(local.extra_deploy_targets) > 0 ? 1 : 0
  name  = "${var.project}-codebuild-release-stages"
  role  = aws_iam_role.codebuild.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{
        Sid      = "DeployToStagingAndWaves"
        Effect   = "Allow"
        Action   = ["ssm:SendCommand"]
        Resource = local.extra_deploy_targets
      }],
      # run-deploy.sh starts the staging server, which stops every evening.
      local.staging_pipeline ? [{
        Sid      = "StartStagingServer"
        Effect   = "Allow"
        Action   = ["ec2:StartInstances"]
        Resource = [aws_instance.nonprod[0].arn]
      }] : [],
      local.staging_pipeline ? [{
        Sid      = "StagingDeployLog"
        Effect   = "Allow"
        Action   = ["logs:GetLogEvents", "logs:FilterLogEvents"]
        Resource = "${aws_cloudwatch_log_group.nonprod_deploy[0].arn}:*"
      }] : [],
    )
  })
}

resource "aws_iam_role_policy" "codepipeline_smoke" {
  count = local.smoke_enabled ? 1 : 0
  name  = "${var.project}-codepipeline-smoke"
  role  = aws_iam_role.codepipeline.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["codebuild:StartBuild", "codebuild:BatchGetBuilds"]
      Resource = aws_codebuild_project.smoke[0].arn
    }]
  })
}
