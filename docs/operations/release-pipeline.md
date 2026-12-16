# Release pipeline (PAT-05)

How a change reaches production on AWS, and how it is verified and rolled
back. The pipeline is CodePipeline `<project>` (`deploy/aws/terraform/pipeline.tf`).

## Stages

| # | Stage | What happens | Stops the release when |
|---|---|---|---|
| 1 | **Source** | A merge to `main` starts a run | — |
| 2 | **Build** | Unit tests, typecheck, image build, image scan (HIGH/CRITICAL with a fix), SBOMs, image signing (if on), the customer SBOM package | Any test fails; a fixable HIGH/CRITICAL finding |
| 3 | **Staging** *(when `staging_pipeline_enabled`)* | Deploys the same images to the staging stack, then the **smoke test** | The deploy's health check or the smoke test fails |
| 4 | **Approval** | A person approves in CodePipeline (e-mail to the notify list) | Rejected, or not approved in 7 days |
| 5 | **Wave-<name>** *(one per `release_waves` entry)* | Deploys to that wave's server (the canary tenants), smoke test, then waits for **Promote** (the soak time) | The smoke test fails; Promote is rejected |
| 6 | **Deploy** | Backup, then deploy to production; health check; automatic rollback to the previous tags if the health check fails; then the **smoke test** of production | Health check (rolled back); smoke test (roll back by hand, below) |

Before the pipeline: every pull request runs CI (`.github/workflows/ci.yml`):
backend and frontend tests with **coverage gates** (PAT-06), Playwright
journeys, typecheck, lint, Helm chart checks, shell checks, dependency and
secret scans.

## The smoke test

`deploy/aws/pipeline/run-smoke.sh` (CodeBuild project `<project>-smoke`)
checks the release from outside, through its public address, as a visitor:

1. the web app's page loads (200, HTML);
2. `/api/auth/options` and `/api/status` answer (200, JSON);
3. each answer within 3 s (`SMOKE_MAX_MS`);
4. the status page does not report an overall major outage.

It retries for 3 minutes while new containers start. Its own tests:
`bash deploy/aws/pipeline/test-smoke.sh` (in CI).

## Staging

The staging stack (`deploy/aws/terraform/nonprod.tf`, `nonprod_enabled`) is a
second, smaller server with its own database and its own settings
(`/arcus-servicedesk/staging`). With `staging_pipeline_enabled = true` every
build is deployed there **before** anyone is asked to approve, so the
approver sees a release that already runs. Staging's data is test data:
never copy production data there.

The staging server is stopped every evening to save cost (20:00 UAE). The
staging deploy starts it and waits up to about 7 minutes for it
(`deploy/aws/pipeline/run-deploy.sh`); it then runs until the evening. If the
stage says it could not start or reach the server, start it in EC2
(`arcus-servicedesk-nonprod`) and press **Retry** on the stage.

## Canary tenants and waves

A wave is a server running the release for a set of tenants before
everyone else: Intertec's own tenant first, then customers who agreed to be
early adopters (their order form says so). Each wave is one entry in
`release_waves`:

```hcl
release_waves = [
  { name = "canary", instance_id = "i-0abc...", param_path = "/arcus-servicedesk/canary", url = "https://canary.servicedesk.example" },
]
release_wave_soak_minutes = 60
```

Tenants are routed to a wave by host name (their domain's DNS points at the
wave's CloudFront distribution). After a wave's smoke test passes, the
pipeline waits for **Promote-<name>** (e-mailed): approve after the soak time
when the wave's alarms, error rate (SLO dashboard) and support queue show
nothing new. Reject to stop the release there; the other tenants never get it.

Until a wave server exists, `release_waves` is empty and the pipeline goes
from Approval straight to production.

## Rollback

| Situation | What to do |
|---|---|
| Production health check fails | Automatic: the deploy puts back the previous tags and stops |
| Smoke test of production fails, or a problem found later | Deploy the previous release by hand: `deploy/aws/README.md`, "Deploying a release to staging or demo" works for production with production's `INSTANCE_ID` and `PARAM_PATH`; the previous tags are in `/opt/arcus/state/` and in the previous pipeline run |
| A database migration ran | The previous image may not read the new schema: restore the backup taken at the start of the deploy ([runbooks](runbooks/README.md), "Restore a backup"), then deploy the previous tags |
| A wave is bad | Reject Promote; deploy the previous tags to that wave's server only |

## Turning the stages on

All off by default; each is a Terraform change, reviewed and applied by hand:

1. `nonprod_enabled = true`, apply, deploy once to staging by hand
   (`deploy/aws/README.md`, "Staging and demo").
2. `staging_pipeline_enabled = true`, apply. The next run has the Staging stage.
3. When a wave server exists: `release_waves = [...]`, apply.
4. Run a patch release through it and record it in `docs/testing/TEST_LOG.md`.

`smoke_url` sets the address the production smoke test checks (default: the
CloudFront address).
