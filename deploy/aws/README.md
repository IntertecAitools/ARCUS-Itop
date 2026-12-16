# Production on AWS (CodePipeline)

Production runs on **one EC2 server** with Docker (`docker/docker-compose.prod.yml`),
behind **CloudFront** (HTTPS), in account `557690608274`, region `us-east-1`,
VPC `Intertec-vpc`. Every change reaches it through **CodePipeline**, and a person
approves each deploy.

```
merge to main ─▶ Source ─▶ Build ─────────────────▶ Approval ─────▶ Deploy
                 (GitHub)   security scans, tests,   email; click    backup → images pulled
                            3 images scanned → ECR,  Approve in AWS  (signatures checked) → new
                            SBOMs + reports → S3,                    release → iTop setup/upgrade
                            images signed,                           → health check → rollback
                            release bundle → S3                      if unhealthy
```

The security steps (readiness items SEC-02 to SEC-05) are described in
[Security in the pipeline](#security-in-the-pipeline) below.

Everything is created by Terraform in `deploy/aws/terraform/` and is named and
tagged `arcus-servicedesk`. Nothing else in the account is touched.

| What | Where |
|---|---|
| The app | `terraform output app_url` (a `*.cloudfront.net` address until a domain is added) |
| Pipeline | CodePipeline → `arcus-servicedesk-prod` |
| Server | EC2 → `arcus-servicedesk-server`. No SSH: **Connect → Session Manager** |
| Settings and secrets | Systems Manager → Parameter Store → `/arcus-servicedesk/prod/prod-env/*` and `/itop-env/*` |
| Deploy logs | CloudWatch Logs → `/arcus-servicedesk/deploy` (and the Deploy stage's CodeBuild log) |
| Backups | S3 `arcus-servicedesk-backups-557690608274/daily/` (90 days), plus daily disk snapshots (14) |
| Alerts | email from SNS `arcus-servicedesk-notify`; alarms in CloudWatch → Alarms (`arcus-servicedesk-*`); [Monitoring and alerts](#monitoring-and-alerts) |
| Images | ECR `arcus-servicedesk/arcus-bff`, `arcus-web`, `arcus-itop` (30 newest kept; 60 with image signing, signatures included) |
| Scan reports and SBOMs | S3 `arcus-servicedesk-pipeline-557690608274/bundles/<APP_TAG>/security/` (180 days), and the Build stage's artifacts |

## Day to day

**Releasing a change:** merge a PR into `main`. The pipeline runs the tests and
builds (about 10–15 minutes, longer when iTop changed), then emails the approvers.
Open the link, check the commit, and press **Approve**. The deploy takes about
2 minutes of downtime, or about 10 minutes when iTop or its extensions changed.
**Reject** stops it, and production stays as it is.

**When a deploy fails:** the server switches back to the previous release by
itself and the pipeline turns red (with an email). The Deploy stage's log shows
why.

**Rolling back on purpose:** CodePipeline → the pipeline → **History** → an
earlier successful run → **Rollback** (it redeploys that run's images; nothing
is rebuilt). An iTop *upgrade* only goes forward: undoing one means restoring
the backup taken just before it (below).

**Changing a setting** (mail, the Bedrock key, a timeout): set it, then
**Release change** on the pipeline (or wait for the next deploy):

```powershell
.\deploy\aws\scripts\set-setting.ps1 prod-env AWS_BEARER_TOKEN_BEDROCK -Secret   # hidden prompt
.\deploy\aws\scripts\set-setting.ps1 prod-env SMTP_HOST -Value smtp.office365.com
```

The setting names are the ones in `docker/prod.env.example` (`prod-env`) and
`docker/itop.env.example` (`itop-env`).

## Security in the pipeline

The Build stage checks the code and the images before anything can be
approved. Policy, thresholds and how to accept a risk:
[`security/README.md`](../../security/README.md).

| Step | What it does | Stops the release when |
|---|---|---|
| Source scans (SEC-02), first in Build | secrets (gitleaks), dependencies and infrastructure as code (Trivy), static analysis (Semgrep) | a critical or high finding is not fixed or accepted |
| Image scans (SEC-03), before each push | Trivy on every image, built here or reused from ECR | a critical or high vulnerability with a fix is not accepted |
| SBOMs (SEC-04) | CycloneDX SBOMs of the backend, the frontend and the three images | (never) |
| Signing (SEC-05), when turned on | the build signs the three images with a KMS key; the server checks them before starting a release | an image is unsigned, signed by another key, or changed |

Reports and SBOMs: `s3://arcus-servicedesk-pipeline-557690608274/bundles/<APP_TAG>/security/`
(`source/`, `images/`, `sbom/`), also when a scan failed. The Build log shows
the findings that failed. GitHub CI runs the same scans on every pull request,
builds and scans the images, and tests the signing scripts with a test key.

**When a scan stops a release:** read the finding in the Build log. Fix it
(usually a newer library or base image), or accept it in the repository with a
reason and an expiry (`security/README.md`, "Accepting a risk"), then merge.
For the iTop image, a newer base image needs a new date in
`docker/itop-prod/base-refresh` (the next deploy then runs iTop's upgrade step).

### Image signing (off until turned on)

`deploy/aws/terraform/image-signing.tf` creates the signing key only when
`image_signing_enabled = true`. While it is false (the default), Terraform
creates and changes nothing for it, the build prints "Image signing is off",
and the server skips the check.

To turn it on (with the approval of whoever owns the account's KMS keys):

1. Add `image_signing_enabled = true` to `deploy/aws/terraform/terraform.tfvars`.
2. `terraform plan`, and check it shows only: one KMS key and its alias
   (`alias/arcus-servicedesk-image-signing`), two IAM role policies
   (`sign-images` on the CodeBuild role, `check-image-signatures` on the
   server role), the `IMAGE_SIGNING_KEY` variable on the build and deploy
   CodeBuild projects, and the ECR lifecycle rule keeping 60 images.
3. `terraform apply`.
4. **Release change** on the pipeline: the build signs the three images and
   the deploy checks them ("signature ok" three times in the Deploy log).

The key costs about USD 1 a month. The server can read only its public key,
never sign.

**Rolling back to a release built before signing was on:** the pipeline's
Rollback redeploys that run's images, and the server refuses them unsigned.
Sign them once, from a machine with the AWS CLI and cosign (version in
`security/versions.env`), as someone allowed to use the key (the CodeBuild
role, or an administrator given `kms:Sign` for this):

```bash
aws ecr get-login-password | docker login --username AWS --password-stdin 557690608274.dkr.ecr.us-east-1.amazonaws.com
bash security/sign-image.sh awskms:///alias/arcus-servicedesk-image-signing   557690608274.dkr.ecr.us-east-1.amazonaws.com/arcus-servicedesk/arcus-bff:<APP_TAG>   557690608274.dkr.ecr.us-east-1.amazonaws.com/arcus-servicedesk/arcus-web:<APP_TAG>   557690608274.dkr.ecr.us-east-1.amazonaws.com/arcus-servicedesk/arcus-itop:<ITOP_TAG>
```

To turn it off again: `image_signing_enabled = false`, plan, apply. The key
then waits 30 days before it is deleted.

## Monitoring and alerts

`deploy/aws/terraform/monitoring.tf`, off until `monitoring_enabled = true`.
Every alert is an email from the SNS topic `arcus-servicedesk-notify` (the
`notify_emails`), when an alarm fires and again when it clears. What to do
when one arrives: [`docs/operations/incident-process.md`](../../docs/operations/incident-process.md).

| Alarm (`arcus-servicedesk-…`) | Fires when | Readiness |
|---|---|---|
| `cpu-70`, `cpu-85` | CPU average above 70 % / 85 % for 15 minutes | HA-13 |
| `memory-70`, `memory-85` | memory in use above 70 % / 85 % for 10 minutes | HA-13 |
| `disk-70`, `disk-85` | the server's disk above 70 % / 85 % | HA-13 |
| `db-connections-70`, `db-connections-85` | MySQL connections above 70 % / 85 % of `max_connections` for 10 minutes | HA-13 |
| `backup-missed` | no complete backup on the server for more than 26 hours (missed, failed, or the hourly check stopped reporting) | BKP-06 |
| `backup-copy-missed` | no backup reached S3 for more than 26 hours | BKP-06 |
| `backup-failed` | the backup container logged `backup: FAILED` | BKP-06 |
| `synthetic-page` | the home page did not load through CloudFront twice in a row (10 minutes) | OPS-02 |
| `synthetic-signin` | (with `synthetic_signin_enabled`) the monitoring account could not sign in and list its tickets twice in a row | OPS-02 |
| `synthetic-createticket` | (with `synthetic_create_ticket`) the hourly create-and-withdraw ticket failed | OPS-02 |
| `certificate-30-days`, `certificate-7-days` | (with `certificate_arn`) the custom domain's certificate expires within 30 / 7 days | OPS-07 |
| `server-status` (always on, `server.tf`) | the server fails EC2's status checks | |
| `slo-availability-burn` | availability (server probe) below 93 % over an hour: the month's SLO budget burning fast | HA-10 |
| `slo-latency-burn` | under 80 % of API requests within 1 s for 30 minutes | HA-10 |

Plus a **daily backup report** email at 07:00 UAE (Lambda
`arcus-servicedesk-ops-checks`): the newest backup in S3 with its three
files and sizes, how many are kept, the newest disk snapshot, and any alarm
firing. Its subject ends in `OK` or `PROBLEM`.

**Where the numbers come from:** CPU from EC2. Memory, disk and MySQL
connections from `arcus-metrics` on the server, every minute; backup age and
failures from `arcus-backup-check`, every hour (both in
`deploy/aws/server/monitoring/`, installed by the deploy while monitoring is
on: `/etc/cron.d/arcus-monitoring`). The internal SLO readings (HA-10) from
`arcus-slo`, every minute, into `Arcus/SLO`, shown on the dashboard
`arcus-servicedesk-slo` (`terraform/slo.tf`, [`docs/operations/slo.md`](../../docs/operations/slo.md)).
The synthetic checks run in the Lambda,
from outside, every 5 minutes; its log (`/aws/lambda/arcus-servicedesk-ops-checks`)
says what failed.

**Certificates:** the site uses CloudFront's own `*.cloudfront.net`
certificate, which AWS renews; nothing can expire. With a custom domain
(below), the ACM certificate renews itself as long as its DNS validation
record stays in place; set `certificate_arn` to get the 30- and 7-day
alarms in case it does not. Also watch: the SSO client secret's expiry date
(Entra ID; `docs/deployment.md`, "Sign-in"), which no alarm covers.

**Cost:** about USD 5 a month (CloudWatch: about 10 custom metrics, up to 17
alarms, the server's metric calls; the Lambda and its logs stay under
USD 1), plus about USD 6 for the SLO readings (8 more custom metrics, two
alarms) and USD 3 for the SLO dashboard beyond the account's first three.

**Operator tools** (installed on the PATH by every deploy, whatever
`monitoring_enabled` says): `arcus-diag` (diagnostic bundle, masked —
[`docs/operations/diagnostic-bundle.md`](../../docs/operations/diagnostic-bundle.md)),
`arcus-capacity-report` (monthly review —
[`capacity-review.md`](../../docs/operations/capacity-review.md)) and
`arcus-status` (the customer status page's file —
[`status-page.md`](../../docs/operations/status-page.md)). SIEM export of
security events: [`siem-export.md`](../../docs/operations/siem-export.md),
off by default.

### Turning it on

1. Add `monitoring_enabled = true` to `deploy/aws/terraform/terraform.tfvars`.
2. `terraform init` (adds the `archive` provider), then `terraform plan`. It
   should show only: the `server-metrics` role policy, 8 capacity alarms,
   3 backup alarms, the `ops-checks` Lambda with its role, policy, log
   group, 2 schedules and their permissions, 1 synthetic alarm, and the
   `MONITORING_ENABLED` variable on the deploy CodeBuild project.
3. `terraform apply`, then **Release change** on the pipeline: the deploy
   installs the server's jobs ("monitoring: on" at the end of its log).
   Until then `backup-missed` fires, because nothing reports yet.

**The sign-in check** needs a portal (end-user) account, because staff
accounts need MFA. Create one in the app (e.g. `synthetic-monitor`, a
contact in an organisation of its own called "Monitoring", long random
password), sign in with it once by hand, then store it and turn the check on:

```powershell
$p = Read-Host -AsSecureString 'Password'
$v = @{ login = 'synthetic-monitor'; password = [Net.NetworkCredential]::new('', $p).Password } | ConvertTo-Json -Compress
aws ssm put-parameter --name /arcus-servicedesk/monitor/synthetic-login --type SecureString --value $v --overwrite
```

then `synthetic_signin_enabled = true`, plan, apply. Every check signs in
and out, so the account's sign-ins show in the sign-in audit log.
`synthetic_create_ticket = true` adds an hourly ticket, created and
withdrawn at once, in that organisation (24 withdrawn tickets a day).

**Email intake** is not checked yet: it needs the support mailbox first. The
check would then send a mail and wait for its ticket.

**Turning it off:** `monitoring_enabled = false`, plan, apply, Release
change (the deploy removes the server's jobs).

## Staging and demo (non-production)

`deploy/aws/terraform/nonprod.tf`, off until `nonprod_enabled = true`. Why
and what it costs: [`docs/operations/environments.md`](../../docs/operations/environments.md)
(readiness ARC-09). One server, `arcus-servicedesk-nonprod`, runs two stacks:
**staging** and **demo**, each with its own settings, secrets and CloudFront
address. Its role cannot read production's backups or settings (explicit
denies), and it has no backups of its own: it only ever holds seed data.

It is **stopped** unless someone starts it, and stopped again every day at
20:00 UAE. `nonprod_weekday_hours = true` also starts it at 07:00 Monday to
Friday (about USD 34 a month instead of about 12).

### Turning it on (needs approval: it costs money)

1. `nonprod_enabled = true` in `terraform.tfvars`, `terraform plan`. It
   should show only new `nonprod` resources (server, security group, role
   with its policy and profile, two CloudFront distributions, the
   distribution-list parameter, the deploy log group, the stop schedule and
   its role) and change nothing in production.
2. `terraform apply`. The server starts once to install Docker; it stops at 20:00.
3. Settings for each stack, with **new** secrets:

```powershell
$urls = terraform -chdir=deploy/aws/terraform output -json nonprod_urls | ConvertFrom-Json
.\deploy\aws\scripts\init-settings.ps1 -Path /arcus-servicedesk/staging -AppUrl $urls.staging -TimeZone Asia/Dubai
.\deploy\aws\scripts\init-settings.ps1 -Path /arcus-servicedesk/demo -AppUrl $urls.demo -TimeZone Asia/Dubai
.\deploy\aws\scripts\set-setting.ps1 -Path /arcus-servicedesk/staging prod-env WEB_BIND -Value 0.0.0.0
.\deploy\aws\scripts\set-setting.ps1 -Path /arcus-servicedesk/demo prod-env WEB_BIND -Value 0.0.0.0
.\deploy\aws\scripts\set-setting.ps1 -Path /arcus-servicedesk/demo prod-env WEB_PORT -Value 8089
```

   Leave `SMTP_*` unset, or point it at a test mailbox: staging and demo
   must never mail customers.

### Deploying a release to staging or demo

Start the server (EC2 → `arcus-servicedesk-nonprod` → **Start**, or
`aws ec2 start-instances`), wait about 5 minutes for CloudFront, then from a
machine with the AWS CLI and bash, with the release's tags (the Build
stage's output, or `/opt/arcus/state/*_tag` on production):

```bash
cd deploy/aws/terraform
APP_TAG=<app tag> ITOP_TAG=<itop tag> ARCUS_STACK=staging \
INSTANCE_ID=$(terraform output -raw nonprod_instance_id) \
ARTIFACT_BUCKET=arcus-servicedesk-pipeline-557690608274 \
IMAGE_BASE=557690608274.dkr.ecr.us-east-1.amazonaws.com/arcus-servicedesk/ \
PARAM_PATH=/arcus-servicedesk/staging BACKUP_BUCKET=none \
DEPLOY_LOG_GROUP=/arcus-servicedesk/nonprod-deploy \
bash ../pipeline/run-deploy.sh
```

(`ARCUS_STACK=demo`, `PARAM_PATH=/arcus-servicedesk/demo` for demo.) The
first deploy of each stack installs iTop (about 15 minutes).

**Demo data:** `backend/scripts/demo-data/seed.mjs`, run on that server
against the demo stack (its header shows the command; the network is
`demo_itop` and the env file `/opt/arcus-demo/shared/prod.env`).
**Never** restore a production backup on this server: its role refuses the
backup bucket, and its secrets would not open one anyway.

## Off until turned on: edge security, server access, drift check, release stages

Each is Terraform behind a variable that defaults off: a routine
`terraform apply` creates nothing for them. Turn one on by setting its
variable in `terraform.tfvars`, `terraform plan`, review, apply, then
`.deployawsscriptssave-tfvars.ps1` (so the drift check knows).

| Feature | Variables | File | Cost | Steps and procedure |
|---|---|---|---|---|
| AWS WAF on CloudFront (SEC-19) | `waf_enabled`, `waf_mode` (count, then block), `waf_rate_limit`, `waf_login_rate_limit` | `edge-security.tf` | about USD 11 / month + USD 0.60 per million requests | [docs/security/ddos-response-plan.md](../../docs/security/ddos-response-plan.md) |
| Custom domain with TLS 1.2 minimum (DPP-06) | `certificate_arn`, `cdn_aliases` | `cdn.tf` | none | [certificate-renewal.md §1](../../docs/operations/runbooks/certificate-renewal.md) |
| TLS from CloudFront to the server (DPP-06) | `origin_tls_domain`, `origin_tls_zone_id`, then `origin_tls_active`, then `origin_tls_close_http` | `edge-security.tf`, `server/origin-tls/` | none (Route 53 record) | [certificate-renewal.md §2](../../docs/operations/runbooks/certificate-renewal.md): four steps, in order |
| Just-in-time server access, recorded sessions (SEC-20) | `server_jit_access_enabled`, `server_jit_principals` | `jit-access.tf`, `scripts/server-access.ps1` | KMS key USD 1 / month + log storage | [docs/policies/SEC-20-server-access.md](../../docs/policies/SEC-20-server-access.md) |
| Infrastructure drift check (ARC-08) | `drift_check_enabled`, `github_oidc_provider_arn` | `drift.tf`, `.github/workflows/drift.yml` | none | [docs/operations/drift-detection.md](../../docs/operations/drift-detection.md) |
| Staging stage and canary waves in the pipeline (PAT-05) | `staging_pipeline_enabled` (needs `nonprod_enabled`), `release_waves`, `release_wave_soak_minutes`, `smoke_url` | `release-stages.tf`, `pipeline.tf` | the staging server (see above) | [docs/operations/release-pipeline.md](../../docs/operations/release-pipeline.md) |
| Operations dashboard (OPS-01) | comes with `monitoring_enabled` | `dashboard.tf` | USD 3 / month | [docs/operations/tracing.md](../../docs/operations/tracing.md) |

All runbooks: [docs/operations/runbooks/](../../docs/operations/runbooks/README.md).

## Mail, once IT provides the mailbox

Intertec's mailbox is reached through Microsoft Graph (IT does not allow SMTP
sign-in). Everything goes in `prod-env`; iTop's own emails follow through the
mail relay:

| Setting | Value |
|---|---|
| `MAIL_OUTBOUND` | `graph` |
| `MAIL_GRAPH_TENANT_ID`, `MAIL_GRAPH_CLIENT_ID` | from IT |
| `MAIL_GRAPH_CLIENT_SECRET` (secret) | from IT; note its expiry date |
| `MAIL_GRAPH_MAILBOX`, `MAIL_INTAKE_ADDRESS` | the mailbox |
| `MAIL_FROM` | `Intertec Servicedesk <the mailbox>` |
| `MAIL_RELAY_PASSWORD` (secret) | 16+ random characters you make up |
| `MAIL_INTAKE_SOURCE` | `graph` |

Then **Release change**, and **Add ready-made rules** on the Notifications
screen. With a mail server that takes SMTP instead:

| File | Setting | Value |
|---|---|---|
| `prod-env` | `SMTP_HOST`, `SMTP_PORT` | `smtp.office365.com`, `587` |
| `prod-env` | `SMTP_USER`, `SMTP_PASSWORD` (secret) | the mailbox |
| `prod-env` | `MAIL_FROM`, `NOTIFICATION_FROM` | `Intertec Servicedesk <servicedesk@intertecsys.com>` |
| `itop-env` | `ITOP_SMTP_HOST`, `ITOP_SMTP_PORT`, `ITOP_SMTP_ENCRYPTION` | `smtp.office365.com`, `587`, `tls` |
| `itop-env` | `ITOP_SMTP_USER`, `ITOP_SMTP_PASSWORD` (secret) | the mailbox |
| `itop-env` | `ITOP_MAIL_FROM_ADDRESS`, `ITOP_MAIL_FROM_LABEL` | the mailbox, `Intertec Servicedesk` |
| `prod-env` | `MAIL_INTAKE_SOURCE`, `MAIL_INTAKE_ADDRESS`, `MAIL_INTAKE_OAUTH_TENANT_ID`, `MAIL_INTAKE_OAUTH_CLIENT_ID`, `MAIL_INTAKE_OAUTH_CLIENT_SECRET` (secret) | email to ticket: `imap`, the mailbox, the Entra app |

## Adding a domain later

1. Request a certificate in **ACM, us-east-1**, for e.g. `servicedesk.intertecsys.com` (DNS validation).
2. Add the domain and certificate to the CloudFront distribution (`cdn.tf`: `aliases` and `viewer_certificate`), then `terraform apply`.
3. Add a DNS record pointing the domain at the CloudFront address (CNAME).
4. Set `APP_BASE_URL` and `CORS_ORIGINS` to `https://<domain>`, then **Release change**.

## Restoring a backup

In Session Manager on the server (`sudo -i`):

```bash
cd /opt/arcus/releases/$(cat /opt/arcus/state/app_tag)
export ARCUS_REGISTRY=$(aws ecr describe-registry --query registryId --output text).dkr.ecr.us-east-1.amazonaws.com/arcus-servicedesk/
export ARCUS_VERSION=$(cat /opt/arcus/state/app_tag) ARCUS_ITOP_VERSION=$(cat /opt/arcus/state/itop_tag)
export ARCUS_ENV_FILE=/opt/arcus/shared/prod.env ITOP_ENV_FILE=/opt/arcus/shared/itop.env
alias dc='docker compose -f docker/docker-compose.prod.yml --env-file /opt/arcus/shared/prod.env'
dc run --rm backup restore                      # lists the backups
dc stop itop itop-cron bff web
dc run --rm backup restore 20261103T020000Z      # the one to restore
dc up -d --no-build
```

A backup older than the server's copy is in S3: `aws s3 sync s3://arcus-servicedesk-backups-557690608274/daily/<folder> /opt/arcus/backups/<folder>`.

## Building it from nothing

Once per account; this is how it was first built.

```powershell
.\deploy\aws\scripts\bootstrap-state.ps1        # Terraform's state bucket
cd deploy\aws\terraform
'notify_emails = ["approver@intertecsys.com"]' | Set-Content terraform.tfvars
terraform init
terraform apply                                 # 42 resources
cd ..\..\..
.\deploy\aws\scripts\init-settings.ps1 -AppUrl (terraform -chdir=deploy/aws/terraform output -raw app_url) -TimeZone Asia/Dubai -AdminLogin admin
```

Then:

1. **Connect GitHub:** Developer Tools → Connections → `arcus-servicedesk-github` → **Update pending connection**, then authorise the AWS Connector app for the `IntertecAitools` organisation. This needs a GitHub organisation admin.
2. **Confirm the subscription email** AWS sends to each approver.
3. **Release change** on the pipeline. The first deploy installs iTop (about 15 minutes after approval).
4. Sign in as `admin` with the password from Parameter Store (`itop-env/ITOP_ADMIN_PASSWORD`, **Show decrypted value**), and set up MFA.

Approvers need an AWS console login with permission to approve
(`codepipeline:PutApprovalResult` on this pipeline).
