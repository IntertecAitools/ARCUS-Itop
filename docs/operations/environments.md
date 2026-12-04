# Environments: what exists and the proposal

> **Status: PROPOSAL; Terraform written, not applied** (readiness item
> ARC-09). The cheapest option (A) is written as code in
> `deploy/aws/terraform/nonprod.tf`, behind `nonprod_enabled = false`; one
> switch turns it into option B (section 4). Nothing is created in AWS until
> someone approves and applies it. Prices are AWS us-east-1 on-demand,
> December 2026, before tax, rounded.

The requirement: separate **development, test, staging, production and
demo** environments, and **production data is never copied down** into any
of the others.

## 1. What exists today

| Environment | Where | Data | Separate from production? |
|---|---|---|---|
| **Development** | each developer's PC: Docker (`docker/docker-compose.local.yml`, local iTop on port 8080, database `itop_prod`), or the mock build | made-up data typed by hand or from `backend/scripts/demo-data` | yes: no access to AWS production data or settings |
| **Test** | GitHub Actions (`.github/workflows/ci.yml`) on every pull request: unit tests, typecheck, build, security scans, image builds, compose checks; Playwright browser journeys run by hand against a local stack (`npm run e2e`) | test fixtures only | yes: runners are thrown away after each run |
| **Staging** | **none** | — | — |
| **Production (Intertec)** | AWS: one EC2 server behind CloudFront, deployed by CodePipeline with a manual approval (`deploy/aws`) | real customer data | — |
| **Production (IRAOPS)** | Azure UAE North, its own VM, databases, secrets and backups (`deploy/azure`) | **currently demonstration data** in a production install | from Intertec: yes, fully |
| **Demo** | **none** as such; demos are given from a developer PC or from IRAOPS | demo seed data | — |

**Gaps:**

1. No staging: a release goes from CI straight to production. CI never runs
   the real production images together with a real iTop and MySQL on a
   server like production's.
2. No demo environment: demos use a laptop, or IRAOPS production.
3. IRAOPS is a production install holding demo data. Before real IRAOPS
   use, that data must be removed (or IRAOPS must be formally named the
   demo environment and a clean production created later).
4. "Production data never copied down" is true today only because nobody
   does it. Nothing technical stops it: anyone with access to the backup
   bucket could restore a production backup on a laptop.

## 2. Options

All options keep development on PCs and test in GitHub Actions (no cost
change). They differ only in staging and demo.

| | What | Monthly cost | Good | Bad |
|---|---|---|---|---|
| **A. On-demand box** | one non-production EC2 `t3.large` running **two stacks** (staging and demo), **stopped** except when someone starts it (release testing, a demo) | **≈ USD 12** (disk 80 GB ≈ 6.40, snapshots ≈ 2, ~40 running hours ≈ 3.50) | cheapest | someone has to start it and wait ~5 min; easy to forget it running |
| **B. Scheduled box** (recommended) | the same box, switched **on 07:00–20:00 GST, Monday–Friday**, off otherwise (it can still be started by hand) | **≈ USD 34** (compute ≈ 24, public IP ≈ 1.50, disk ≈ 6.40, snapshots ≈ 2) | always there in working hours for testing and demos; staging can be part of every release | box is off at night/weekends (fine for both uses) |
| **C. Always-on box** | the same box, running 24×7 | ≈ USD 73 | demos at any hour | twice the cost of B for little gain |
| **D. Two boxes** | separate staging and demo servers, scheduled as in B | ≈ USD 68 | a demo can never be affected by a staging test | double cost; little benefit at our size |

Notes on the numbers: `t3.large` is the production size (USD 0.0832/hour).
Two stacks share 8 GB of RAM; at demo/test load this fits (production runs
one stack with headroom). If it proves tight, `t3.xlarge` doubles the
compute part (B becomes ≈ USD 58). CloudFront and the start/stop schedule
are within free usage at this traffic. CloudWatch alarms for the non-prod
box are not proposed (it is allowed to be down).

## 3. Recommended set-up (option B)

| Environment | Where | Data | Who uses it |
|---|---|---|---|
| Development | developer PCs (unchanged) | fake / seed data | developers |
| Test | GitHub Actions + local Playwright (unchanged) | fixtures | automatic, every PR |
| **Staging** | non-prod box, stack `staging`, own CloudFront address | seed data, reset at will | release testing before the production approval |
| Production | unchanged (AWS Intertec, Azure IRAOPS) | real | customers |
| **Demo** | non-prod box, stack `demo`, own CloudFront address | demo seed data (`backend/scripts/demo-data`), reset nightly | sales, training |

**How a release would flow** (a later, optional pipeline change):
merge → Build (unchanged) → **deploy to staging automatically** → automated
smoke test on staging → manual approval → production. Staging always runs
the exact images production will get.

### Keeping production data out (technical, not just a rule)

- The non-prod box has **its own IAM role** with an **explicit deny** on the
  production backup bucket (`arcus-servicedesk-backups-*`), the production
  settings path (`/arcus-servicedesk/prod/*`) and the production server. A
  deny cannot be overridden by an allow added later by mistake.
- Its settings live under a different path (`/arcus-servicedesk/staging/*`,
  `/arcus-servicedesk/demo/*`) with **different secrets** (database
  passwords, session secret, iTop admin): a production backup restored there
  would not even open with the right keys.
- Its own security group; no network route to the production server
  (CloudFront to each box only, as today).
- Its own backup bucket (or none: staging and demo data is disposable).
- Mail from staging/demo goes to a test mailbox only (`SMTP_HOST` set to a
  sink), so no customer is ever emailed from them.
- **Written rule** (to be copied into the security policy when it is
  approved; until then this section is the rule): production data is never
  restored, exported or copied into any non-production environment,
  including developer PCs. When a production problem needs real data to
  reproduce, it is investigated on production with the incident process, or
  with data rebuilt by hand without personal information.

### What building it would involve (when approved)

1. Terraform `deploy/aws/terraform/nonprod.tf`, behind
   `nonprod_enabled = false` by default: the EC2 box, its role with the
   denies, security group, two CloudFront distributions, the start/stop
   schedule (EventBridge Scheduler), SSM paths.
2. A small deploy script for the two stacks (same compose file,
   `--project-name staging` / `demo`, different ports behind the box's
   nginx).
3. Demo reset job (nightly reseed).
4. Optional: the pipeline stage "deploy to staging, smoke test" before the
   production approval.

Each of these needs its own yes, and `terraform apply` a separate yes.

## 4. What is built (not applied)

`deploy/aws/terraform/nonprod.tf`, all behind `nonprod_enabled = false`:

| Piece | What |
|---|---|
| Server | `arcus-servicedesk-nonprod`, `t3.large`, 80 GB encrypted disk, Ubuntu 24.04, no SSH (Session Manager), first boot `nonprod-user-data.sh` |
| Two stacks | `staging` (port 8088) and `demo` (port 8089), each in `/opt/arcus-<stack>` as its own compose project; deployed with the same `deploy.sh` as production (`ARCUS_STACK`, `BACKUP_BUCKET=none`) |
| Addresses | two CloudFront distributions (`terraform output nonprod_urls`); after each start the server points them at its new address (`arcus-cdn-origin`, a few minutes) |
| Settings | `/arcus-servicedesk/staging/*` and `/arcus-servicedesk/demo/*`, created with `init-settings.ps1 -Path …` (fresh secrets, never production's) |
| Production data kept out | the server's role **denies** production's backup bucket, production settings, the monitoring login, commands on the production server, and KMS signing |
| Schedule | stopped every day at 20:00 UAE (`nonprod_stop_time`); with `nonprod_weekday_hours = true` also started 07:00 Monday to Friday |
| Not built | the pipeline stage "deploy to staging, then smoke test, before the production approval"; the nightly demo reset; mail sink (set `SMTP_HOST` of staging/demo to a test mailbox by hand) |

How to switch it on, deploy a stack and load demo data:
`deploy/aws/README.md`, "Staging and demo (non-production)".

## 5. Azure IRAOPS

IRAOPS is a separate customer installation; it does **not** need its own
staging/demo if it runs the same images that passed Intertec's staging. What
it needs:

- Decide whether IRAOPS **is** a demo environment for now (then label it so,
  and plan a clean production when the licence is issued), or a production
  (then remove the demo data before real use).
- The same written rule on production data.
- If a separate Azure staging is ever wanted (e.g. a customer insists on
  UAE-resident testing), a scheduled `Standard_D2s_v5`-class VM would cost
  roughly USD 35–45/month on the same on/off schedule.
