# Setup, deployment and operations

**Audience:** engineers and operators (sections 2–9); managers and customers (At a glance) · **Last updated:** 2026-12-03 · **Based on commit** 711c578a

## At a glance

- **Three places run Arcus ITSM.** A developer's workstation (local development), Intertec's production on AWS, and the IRAOPS installation on Azure. All three run the same code; production and IRAOPS run the very same container images.
- **Four parts, always the same.** A web frontend (what people use), the BFF (our server, which holds every business rule), iTop (the system of record that stores the data, never shown to users) and MySQL (the database). The browser only ever talks to our frontend and the BFF; iTop is never published.
- **A developer can start in minutes.** The frontend runs on its own with built-in sample data (mock mode). Real data needs iTop in Docker, MySQL and the BFF; this takes about an hour the first time and a few seconds after that.
- **Releases are controlled.** Merging a change into `main` builds it, runs every test and security scan, and then waits for a person to press **Approve**. Only then is production updated. A failed update rolls itself back to the previous release.
- **Settings and secrets never live in the code.** On AWS they are in Systems Manager Parameter Store; on Azure in Key Vault; on a workstation in a local `.env` file that git ignores. Two small PowerShell scripts change a setting safely.
- **Backups run every day** (both databases and iTop's files) and are copied off the server: to S3 on AWS and to Azure Storage for IRAOPS, kept 90 days. Every release also takes a backup before it changes anything.
- **Upgrades are routine.** App changes deploy in about 2 minutes of downtime; a change to iTop or its extensions takes about 10–15 minutes, because iTop's own upgrade step runs.

| Piece | Status |
|---|---|
| Local development (Docker iTop, BFF, frontend, Mailpit, dev identity provider) | ✅ Built |
| Production on AWS (CodePipeline, manual approval, automatic rollback) | ✅ Built |
| IRAOPS on Azure (shared build, own approval, pull-based release agent) | ✅ Built |
| Daily backups with off-server copies; restore procedure | ✅ Built |
| Image signing in the pipeline | 🟡 Partly built: written and tested in CI, off until switched on in Terraform |
| Email to ticket from a real Microsoft 365 mailbox | ✅ Built; tested against a real mailbox through Microsoft Graph (IMAP only against Mailpit) |
| A custom domain name for production and IRAOPS | 🗺 Planned: both still use the cloud provider's address |

## Contents

1. [What runs where](#1-what-runs-where)
2. [Prerequisites](#2-prerequisites)
3. [Local development, step by step](#3-local-development-step-by-step)
4. [Optional local services](#4-optional-local-services)
5. [Production on AWS](#5-production-on-aws)
6. [IRAOPS on Azure](#6-iraops-on-azure)
7. [Backups and restore](#7-backups-and-restore)
8. [Upgrades](#8-upgrades)
9. [Configuration reference](#9-configuration-reference)
10. [Related documents](#related-documents)

---

## 1. What runs where

```mermaid
flowchart LR
  subgraph Local["Workstation (development)"]
    direction LR
    B1[Browser] --> F1["Vite dev server<br/>:5173"]
    F1 --> BFF1["BFF (Node)<br/>:4000"]
    BFF1 --> I1["iTop in Docker<br/>:8080"]
    I1 --> M1[("MySQL on the host<br/>itop_prod")]
    BFF1 -. optional .-> M1
  end
  subgraph Prod["Server (AWS EC2 or Azure VM)"]
    direction LR
    B2[Browser] --> CDN["CloudFront / Front Door<br/>HTTPS"]
    CDN --> W["web (nginx)<br/>:8088"]
    W -- "/api/" --> BFF2["bff<br/>:4000"]
    BFF2 --> I2["itop<br/>(no published port)"]
    I2 --> DB[("db: MySQL 8.4<br/>itop + arcus_bff")]
    BFF2 --> DB
  end
```

| Environment | Compose file | Who uses it | Details |
|---|---|---|---|
| Local development | `docker/docker-compose.local.yml` (iTop, its cron, Mailpit); the BFF and frontend run with `npm run dev` | engineers | section 3 |
| Production-like stack on a workstation | `docker/docker-compose.prod.yml` + `docker/docker-compose.prod.localtest.yml` | engineers testing a release | section 3.10 |
| Intertec production | `docker/docker-compose.prod.yml` on one EC2 server | Intertec and its customers | section 5, `deploy/aws/README.md` |
| IRAOPS | the same compose file + `deploy/azure/server/docker-compose.azure.yml` on one Azure VM | IRAOPS | section 6, `deploy/azure/README.md` |
| Any other server | `docker/docker-compose.prod.yml` | a customer installation | `docs/deployment.md` |

The production stack has six services (`docker/docker-compose.prod.yml`): **web** (nginx serving the built frontend and proxying `/api/`), **bff**, **itop** (Apache + PHP 8.4, answering only the three REST endpoints the BFF uses), **itop-cron** (iTop's background jobs), **db** (MySQL 8.4.13, optional) and **backup** (daily dumps). Only `web` has a published port. See [03-architecture.md](03-architecture.md) for why.

---

## 2. Prerequisites

| Tool | Version | Needed for | Source of the requirement |
|---|---|---|---|
| Git | any recent | everything | |
| Node.js and npm | 20.11 or later (CI and the images use Node 24) | the BFF and the frontend | `engines` in `backend/package.json` and `frontend/package.json`; `.github/workflows/ci.yml` |
| Docker Desktop (or Docker Engine) with Compose | Compose 2.24 or later | iTop locally; the production stack | `docs/deployment.md` ("The server"); the local compose file uses `env_file` with `required: false` |
| MySQL | 8.0 or later, on the host | iTop's database locally (and the BFF's session database, if you choose MySQL sessions) | `docker/docker-compose.local.yml` (reaches MySQL as `host.docker.internal`) |
| Python 3 | any recent | regenerating the iTop schema (`cmdb-schema/*.py`) | `cmdb-schema/` |
| PowerShell | 5.1 or 7 | the settings scripts in `deploy/aws/scripts/` and `deploy/azure/scripts/` | |
| AWS CLI, Azure CLI, Terraform | current | operating production and IRAOPS only | `deploy/aws/README.md`, `deploy/azure/README.md` |

Hardware for a full local stack: about 4 GB of free RAM for Docker and 20 GB of disk (the same as `docs/deployment.md` asks of a server).

> **Windows note.** Run the commands below from Git Bash or PowerShell at the repository root. Under Git Bash, prefix `docker exec` commands that pass Linux paths with `MSYS_NO_PATHCONV=1`, or Git Bash rewrites `/var/www/...` into a Windows path (`ops/itop/README.md`).

---

## 3. Local development, step by step

```mermaid
flowchart TD
  A["1. Build the iTop image<br/>(once)"] --> B["2. Copy iTop/ into the code volume<br/>(again after iTop/ changes)"]
  B --> C["3. Start iTop, its cron and Mailpit"]
  C --> D["4. First-time iTop setup<br/>(unattended install, once)"]
  D --> E["5. Give the service account<br/>REST Services User (once)"]
  E --> F["6. backend/.env, npm run dev<br/>check /health/upstream"]
  F --> G["7. frontend: npm run dev<br/>live or mock mode"]
```

You can skip straight to step 7 with `VITE_API_MODE=mock` to build screens without any backend (section 3.8).

### 3.1 MySQL on the host

Local iTop keeps its data in MySQL running on your machine (on Windows, as a service), in the database **`itop_prod`**. The iTop container reaches it as `host.docker.internal`. Create an empty `itop_prod` database (utf8mb4) before the first setup; the setup creates the tables.

If you want BFF sessions to survive restarts (section 3.7), also create a second, separate database for the BFF, by default `arcus_bff`. Never put BFF tables in iTop's database.

### 3.2 Build the iTop image and fill the code volume

Build the development image once (PHP 8.3 + Apache, with the PHP extensions, graphviz and the MySQL client iTop needs; `docker/Dockerfile`):

```bash
docker build -t itop-dev:php8.3 docker
```

Copy the repository's `iTop/` folder into the Docker volume `itop-local-code`. Repeat this whenever `iTop/` changes (it rarely does: `iTop/` is upstream code and is never edited):

```bash
docker compose -f docker/docker-compose.local.yml run --rm --no-deps -v "$PWD/iTop:/src:ro" itop-local bash -c "cd /src && tar --exclude=./.git -cf - . | tar -C /var/www/html -xf - && chown -R www-data:www-data /var/www/html"
```

> **Why a volume and not a folder?** Docker reads files from a Windows folder about 100 times slower than from a volume (measured: 120 iTop files in 9.7 s against 0.1 s). An iTop page opens thousands of files, so a bind-mounted iTop takes tens of seconds to a minute per page and the BFF times out. `docker/docker-compose.yml` is that slow variant: do not use it for day-to-day work. `docker/docker-compose.fast.yml` is an older volume-based variant that serves `C:\iTop\iTop`; prefer `docker-compose.local.yml`, which serves this repository's own copy.

### 3.3 Start iTop

```bash
docker compose -f docker/docker-compose.local.yml up -d
```

This starts three containers:

| Container | Port | What it is |
|---|---|---|
| `itop-local` | http://localhost:8080 | iTop 3.4 from the volume |
| `itop-local-cron` | — | iTop's background jobs (`cron.php`: SLA deadlines and escalations, queued email, the bell's newsroom), signed in as the account in `backend/.env` (`ITOP_USER` / `ITOP_PASSWORD`). Without it no SLA threshold ever fires and no iTop email leaves |
| `itop-mailpit` | SMTP `127.0.0.1:1025`, inbox http://localhost:8025 | a test mailbox that catches every email iTop and the BFF send (section 4.1) |

### 3.4 First-time iTop setup

Run iTop's unattended installer once, inside the container. The steps are in `backend/README.md` (the paragraph "Without a shared iTop, run one from this repository's own `iTop/` copy", in the Notifications section):

1. Make a response file from `docker/itop-add-incident.xml`, changing `<mode>` to `install` and `<url>` to `http://localhost:8080/`, with the database settings of your host MySQL (`itop_prod`). This selects the standard 46 modules: CMDB, ITIL user requests and incidents, changes, problems, known errors, FAQ and the portal base, without sample data.
2. Copy it into the container (for example as `/tmp/install.xml`) and run:

   ```bash
   docker exec -u www-data -w /var/www/html/setup/unattended-install itop-local php unattended-install.php --param-file=/tmp/install.xml
   ```

   ```bash
   docker restart itop-local
   ```

3. Check that iTop answers at http://localhost:8080. You never need iTop's screens after this; they are only a repair tool.

The response file holds a database password and the first administrator's password. Keep it out of git and delete it from the container afterwards. Never reuse the example values committed in `docker/itop-install-params.xml` and `docker/itop-install.xml` for anything but a throwaway local iTop.

**iTop extensions.** The copy in step 3.2 brings only `iTop/`. Several features need our iTop extensions (`itop-extensions/`: root-cause fields, incident holds and major incidents, CAB decisions, team dispatch) and Combodo's business-hours and approval modules. To use them locally, put each module folder into iTop's `extensions/` (owned by `www-data`) and run an unattended **upgrade** whose module list is the full one in `docker/itop-prod/install.xml.tpl` (the same 70 modules as `docker/itop-approvals-main-upgrade.xml`). The approval modules need three passes on iTop 3.4. The exact procedure, with its pitfalls, is in `backend/README.md` ("Installing the approval extension on an iTop", and the section of each extension). Back up first (section 7.5). The features built on our extensions and on the business-hours modules detect a missing module and answer HTTP 409 with `extension_missing` rather than failing; on an iTop without the approval modules, approvals do not work (see [14-debugging.md](14-debugging.md)).

If you would rather not do any of this by hand, use the production-like stack (section 3.10): its `itop-setup` installs every module and extension and creates the service account by itself.

### 3.5 The service account's profiles

The BFF signs in to iTop as a service account (`ITOP_USER`). It needs two iTop profiles:

| Profile | Why |
|---|---|
| **Administrator** | sign-in lookups, user administration, the end-user portal, password resets |
| **REST Services User** | iTop's REST API refuses every call without it (`secure_rest_services` is on by default) |

iTop's REST API cannot give REST Services User to an account that does not already have it, so this step happens **inside the container, once per iTop install**: a one-off PHP script that signs in as the account (`UserRights::Login(...)`) and creates a `URP_UserProfile` linking it to the REST Services User profile (`backend/README.md`, "iTop accounts the BFF needs", and step 3 of the local setup). The production image does exactly this in `docker/itop-prod/configure.php`, which is a working example.

Staff accounts created or saved from **Users** in the app get REST Services User automatically; end users (Portal user profile) never get it.

### 3.6 The backend

```bash
cd backend
```

```bash
cp .env.example .env
```

Edit `.env`: at least set `ITOP_USER` and `ITOP_PASSWORD` to the service account. The main settings:

| Setting | Local value | What it does |
|---|---|---|
| `ITOP_BASE_URL` | `http://localhost:8080` | iTop's address, no trailing slash; the BFF adds `/webservices/rest.php` |
| `ITOP_USER`, `ITOP_PASSWORD` | the service account | see section 3.5. Also used by `itop-local-cron` |
| `ITOP_TIMEZONE` | `Europe/Paris` (iTop's default) | must match `timezone` in iTop's `config-itop.php`; the BFF converts iTop's local times with it |
| `PORT`, `HOST` | `4000`, `127.0.0.1` | where the BFF listens |
| `CORS_ORIGINS` | the frontend origins, e.g. `http://localhost:5173` | writes from any other browser origin are refused |
| `SESSION_STORE` | `memory` | `memory`: a restart signs everyone out. `mysql`: sessions survive restarts (needs `SESSION_SECRET` and `SESSION_DB_*`) |
| `MFA_REQUIRED` | `staff` (default) | authenticator code for staff after a password; `off` is needed by scripted sign-ins (`api:check`, `e2e:live`) |
| `COOKIE_SECURE` | `false` | must be `true` behind HTTPS |
| `LOG_LEVEL` | `info` | `debug` for more detail (section on logs in [14-debugging.md](14-debugging.md)) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_REQUIRE_TLS`, `MAIL_FROM`, `APP_BASE_URL` | Mailpit: `127.0.0.1`, `1025`, `false`, a sender, `http://localhost:5173` | password-reset and notification email (off until `SMTP_HOST` is set) |

Every BFF setting is read in one file, `backend/src/config/env.ts`, which refuses to start with a clear message when a value is invalid. `backend/.env.example` documents each one. The full list is in section 9.

Install and start:

```bash
npm install
```

```bash
npm run dev
```

The BFF now runs on http://127.0.0.1:4000 in watch mode. Check it:

```bash
curl http://127.0.0.1:4000/health
```

```bash
curl http://127.0.0.1:4000/health/upstream
```

`/health` answers without iTop (process up, schema loaded). `/health/upstream` proves the BFF reached iTop and the service account signed in; `unauthorized` means wrong credentials or a missing REST Services User profile, `unreachable` means iTop is down. Then run the live checks (`npm run smoke`, `npm run api:check`; see [13-testing-qa.md](13-testing-qa.md)).

### 3.7 Sessions in MySQL (optional locally)

With `SESSION_STORE=memory` (the default) every BFF restart, including each file save in watch mode, signs everyone out. To avoid that:

| Setting | Value |
|---|---|
| `SESSION_STORE` | `mysql` |
| `SESSION_SECRET` | 32 characters or more, e.g. the output of `openssl rand -base64 48`. Encrypts each session (AES-256-GCM); changing it signs everyone out |
| `SESSION_DB_HOST`, `SESSION_DB_PORT` | `127.0.0.1`, `3306` |
| `SESSION_DB_USER`, `SESSION_DB_PASSWORD` | an account with rights on that database only |
| `SESSION_DB_NAME` | `arcus_bff` (create it first) |

The BFF creates its tables (`bff_sessions`, `bff_mfa`, `bff_sign_in_audit` and others) on start, and refuses to start if the database cannot be reached. MFA enrolments, tenants and licences also live in this database; with `memory` they are lost on restart.

### 3.8 The frontend: live and mock modes

```bash
cd frontend
```

```bash
cp .env.example .env
```

```bash
npm install
```

```bash
npm run dev
```

The app runs on http://localhost:5173.

| `VITE_API_MODE` | What you get | Needs |
|---|---|---|
| `live` (the default, and what `.env.example` sets) | real data through the BFF at `VITE_BFF_URL` (`http://localhost:4000/api`) | the BFF and iTop running |
| `mock` | every API call answered in the browser by MSW mock handlers (`frontend/src/mocks/`), with seeded sample data; any login works, and a login starting with `portal` is an end user | nothing else |

`live` is deliberately the default (`frontend/src/config/env.ts`): with no BFF you see errors at once, rather than sample data that looks real. Set `mock` on purpose when building a screen offline. Every new BFF endpoint gets a mock handler, so a screen is never blocked on the backend.

Other frontend settings (`VITE_APP_NAME`, `VITE_PLATFORM_NAME`, `VITE_DEFAULT_LOCALE`) are only defaults for development; in production the names are set when the containers start (section 9.3).

### 3.9 Starting and stopping everything

| What | Start | Stop |
|---|---|---|
| iTop, its cron and Mailpit | `docker compose -f docker/docker-compose.local.yml up -d` | `docker compose -f docker/docker-compose.local.yml down` |
| Only the cron | `docker compose -f docker/docker-compose.local.yml up -d itop-local-cron` | `docker compose -f docker/docker-compose.local.yml stop itop-local-cron` |
| The BFF | `npm run dev` in `backend/` | Ctrl+C |
| The frontend | `npm run dev` in `frontend/` | Ctrl+C |

`down` keeps the volume (the installed configuration and compiled data model). `down -v` deletes it, and you would have to copy the code and run the setup again; the data in MySQL is not touched either way.

**Several sessions at once.** When more than one person or tool works on the same machine, give each its own git worktree, branch and ports, and share only the local iTop on :8080. The scripts are built for that: the Playwright live journeys default to a BFF on :4600 and a frontend on :5673, and each live end-to-end script names the port its BFF should run on (for example `e2e:tenancy` on :4010, `e2e:changes` on :4020). Start an extra BFF on another port with `PORT=4600 npm run dev` (and add its frontend origin to `CORS_ORIGINS`).

### 3.10 Alternative: the production stack on a workstation

To try a release exactly as it ships (nginx, the BFF image, the locked-down iTop image with every extension, bundled MySQL, backups), run the production compose file with the local-test overlay, under its own project name and ports so it does not meet the development stack (`docs/deployment.md`, "Trying it on a workstation"):

```bash
docker compose -p arcus-try -f docker/docker-compose.prod.yml -f docker/docker-compose.prod.localtest.yml --env-file docker/prod.local.env up -d --build
```

Prepare `docker/prod.local.env` and the matching iTop file from `docker/prod.env.example` and `docker/itop.env.example` first (`WEB_PORT=8098`, `COOKIE_SECURE=false`, `CORS_ORIGINS` and `APP_BASE_URL` set to `http://127.0.0.1:8098`, mail to `mailpit:1025` without TLS). Then install iTop once:

```bash
docker compose -p arcus-try -f docker/docker-compose.prod.yml -f docker/docker-compose.prod.localtest.yml --env-file docker/prod.local.env exec -u www-data itop itop-setup
```

The app is on http://127.0.0.1:8098 and its test inbox on http://127.0.0.1:8026. `down -v` removes everything.

---

## 4. Optional local services

### 4.1 Mailpit, the test mailbox

Started by `docker/docker-compose.local.yml`. Every email lands at http://localhost:8025 and reaches nobody. Two senders must point at it:

- **The BFF** (password resets, notifications it sends, auto-close reminders, mail-intake acknowledgements), in `backend/.env`: `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_REQUIRE_TLS=false`, plus `MAIL_FROM` and `APP_BASE_URL`.
- **iTop** (ticket notifications), in `conf/production/config-itop.php` inside the container: `email_transport` `SMTP`, host `mailpit`, port `1025`, no encryption, and a default sender. The file is read-only: `chmod u+w`, edit, `chmod u-w`, then check it with `php -l` (`backend/README.md`, "Switching to the real mail server").

**Email to ticket, locally.** Set `MAIL_INTAKE_SOURCE=mailpit` and `MAIL_INTAKE_ADDRESS=support@arcus.test` in `backend/.env`, then send mail to that address through Mailpit's SMTP (`127.0.0.1:1025`). The BFF reads it through Mailpit's API and opens an incident.

### 4.2 The development identity provider (single sign-on)

```bash
npm run idp:dev
```

Run in `backend/`. It starts an OpenID Connect provider on http://127.0.0.1:3027 that signs in any email address, with a box to report MFA (`backend/scripts/dev-idp.mjs`). Its page lists the settings to point the BFF at it (`OIDC_ISSUER=http://127.0.0.1:3027`, `OIDC_ALLOW_HTTP=true`, a client id and redirect URI). `npm run e2e:sso` runs the whole sign-in suite against it with a BFF of its own on :3020.

Staff single sign-on against the local iTop also needs iTop's external login to read the header the BFF sends: one line in `config-itop.php` and `ITOP_EXTERNAL_AUTH_HEADER=X-Arcus-Remote-User` (`backend/README.md`, "Single sign-on and MFA", "Locally"). See [10-authentication-security.md](10-authentication-security.md) for the security conditions this setting carries.

### 4.3 Test tenants

```bash
npm run tenants -- seed-test
```

Creates two test customers (`mt-acme` on `acme.localhost`, `mt-globex` on `globex.localhost`) in the local iTop, for the multi-customer checks (`npm run e2e:tenancy`, `npm run e2e:tenant-admin`). Multi-customer mode needs `TENANCY=on` and `SESSION_STORE=mysql` (or `TENANTS_FILE`).

---

## 5. Production on AWS

Intertec's production runs on one EC2 server with Docker, behind CloudFront (HTTPS), in `us-east-1`. Everything is created by Terraform in `deploy/aws/terraform/` and named `arcus-servicedesk`; nothing else in the shared AWS account is touched. Full runbook: `deploy/aws/README.md`.

### 5.1 How a release flows

```mermaid
flowchart LR
  M["Merge a PR<br/>into main"] --> S["Source<br/>(GitHub)"]
  S --> B["Build (CodeBuild)<br/>scans · tests · 3 images → ECR<br/>SBOMs · release bundle → S3"]
  B --> A{"Approval<br/>email to approvers"}
  A -- Reject --> X["Nothing changes"]
  A -- Approve --> D["Deploy (SSM on the server)<br/>backup → pull → start<br/>→ iTop install/upgrade<br/>→ health check"]
  D -- unhealthy --> R["Automatic rollback<br/>to the previous release"]
```

| Stage | What happens | Defined in |
|---|---|---|
| Source | the merged commit on `main` | `deploy/aws/terraform/pipeline.tf` |
| Build | source scans (secrets, dependencies, infrastructure as code, static analysis); backend and frontend typecheck and unit tests on the images' Node; the `arcus-bff` and `arcus-web` images tagged with the commit, `arcus-itop` tagged with a hash of `iTop/`, `itop-extensions/` and its Dockerfile (an unchanged iTop is not rebuilt); every image scanned before it is pushed; SBOMs; images signed when signing is on; a release bundle (compose file, backup and MySQL scripts, server scripts) to S3 | `deploy/aws/buildspec-build.yml` |
| Approval | an email to the approvers; a person checks the commit and presses **Approve** or **Reject** | `pipeline.tf` |
| Deploy | CodeBuild runs `deploy/aws/server/deploy.sh` on the server through SSM Run Command | `deploy/aws/buildspec-deploy.yml`, `deploy/aws/pipeline/run-deploy.sh` |

What `deploy.sh` does, in order: writes `prod.env` and `itop.env` from Parameter Store (mode 600); backs up the running release and copies the backup to S3; pulls the images and checks their signatures when signing is on; starts the new release; installs iTop on the first deploy, runs iTop's upgrade when the iTop image changed, or re-applies iTop's settings otherwise; waits until `web` is healthy (nginx → BFF → iTop sign-in); turns on approval notifications once; on any failure after the images are pulled, starts the previous release again and fails the stage.

Timings (`deploy/aws/README.md`): build 10–15 minutes (longer when iTop changed); about 2 minutes of downtime, about 10 when iTop or its extensions changed.

**Rolling back on purpose:** CodePipeline → the pipeline → History → an earlier successful run → **Rollback**. It redeploys that run's images; nothing is rebuilt. An iTop upgrade only goes forward: undoing one means restoring the backup taken just before it (section 7).

Approvers need an AWS console login allowed to approve (`codepipeline:PutApprovalResult` on this pipeline).

### 5.2 Where things are

| What | Where |
|---|---|
| The app | `terraform output app_url` in `deploy/aws/terraform` (a CloudFront address until a domain is added) |
| Pipeline | CodePipeline → `arcus-servicedesk-prod` |
| Server | EC2 → `arcus-servicedesk-server`. No SSH: Connect → **Session Manager** |
| Settings and secrets | Systems Manager → Parameter Store → `/arcus-servicedesk/prod/prod-env/*` (the BFF and compose values) and `/arcus-servicedesk/prod/itop-env/*` (iTop, MySQL, backups). Secrets are SecureString |
| Deploy logs | CloudWatch Logs → `/arcus-servicedesk/deploy`, and the Deploy stage's CodeBuild log |
| Backups | S3 bucket `arcus-servicedesk-backups-<account id>`, folder `daily/` (90 days), plus daily disk snapshots (14 kept) |
| Images | ECR `arcus-servicedesk/arcus-bff`, `arcus-web`, `arcus-itop` |
| Scan reports and SBOMs | the pipeline bucket, `bundles/<APP_TAG>/security/` (180 days) |

### 5.3 Changing a setting

Settings are in Parameter Store, never in the repository. Set one with the script, then press **Release change** on the pipeline (or wait for the next deploy), because the server rewrites its env files on every deploy:

```powershell
.\deploy\aws\scripts\set-setting.ps1 prod-env SMTP_HOST -Value smtp.office365.com
```

```powershell
.\deploy\aws\scripts\set-setting.ps1 prod-env SMTP_PASSWORD -Secret
```

```powershell
.\deploy\aws\scripts\set-setting.ps1 prod-env SMTP_HOST -Remove
```

`-Secret` asks for the value at a hidden prompt and stores it as a SecureString; it never appears on the command line. Quotes and line breaks are refused. The first argument is `prod-env` (names from `docker/prod.env.example`) or `itop-env` (names from `docker/itop.env.example`). Releasing the same commit again reuses the images already in ECR, so a settings-only release is quick.

`deploy/aws/scripts/init-settings.ps1` creates the whole set once, before the first deploy, generating every password and secret; it leaves existing settings alone, so running it again only adds what is missing. `deploy/aws/scripts/bootstrap-state.ps1` creates Terraform's state bucket. Building the environment from nothing is described in `deploy/aws/README.md`, "Building it from nothing".

Mail, a custom domain and image signing each have their own short procedure in `deploy/aws/README.md`.

---

## 6. IRAOPS on Azure

IRAOPS is a second, independent installation of the same product under the name IRAOPS, on one Azure VM with Docker behind Azure Front Door, in UAE North. It has its own databases, secrets and backups; nothing is shared with Intertec's production. Full runbook: `deploy/azure/README.md`.

### 6.1 One build, two approvals

```mermaid
flowchart LR
  M[Merge to main] --> B["Intertec Build<br/>(tests, scans, images → ECR)"]
  B --> A1{"Approval<br/>Intertec"} --> P1["Intertec production (AWS)"]
  B --> W["iraops-release:<br/>WaitForBuild"]
  W --> A2{"Approval<br/>ReleaseToIRAOPS"}
  A2 --> C["release.json in the<br/>release-control bucket"]
  C -. "polled every minute" .-> RA["Release agent<br/>on the Azure VM"]
  RA --> D["deploy.sh: backup → pull<br/>→ start → iTop → health<br/>→ rollback on failure"]
  D -- status and log --> C
```

- A merge to `main` is built and tested **once**, by the Intertec pipeline. The `iraops-release` pipeline (AWS CodePipeline, `us-east-1`) waits for that build, then asks its own approvers. Approving one installation never releases the other.
- **Nothing reaches into the VM.** A systemd timer runs the **release agent** (`deploy/azure/server/release-agent.sh`) every minute. It reads the release-control bucket in AWS and, when a new approved release is there, runs `deploy/azure/server/deploy.sh` (the same steps as Intertec's) and writes back a status and the log. The pipeline's Release step waits for that result.
- **No stored AWS keys.** The VM's Azure managed identity gets a token that AWS exchanges for the role `iraops-azure-server` (`deploy/azure/aws/main.tf`). It may pull the three images, read and answer release control, and sign licences with the licence key.
- **Front Door** forwards to the VM's port 8088; the VM's network security group admits only Front Door, and port 22 is closed.
- **Names.** `deploy/azure/server/names.env` sets the product's names (`APP_NAME`, `COMPANY_NAME`, `PRODUCT_NAME`, `PUBLIC_NAME`, `BRAND_MARK`, `MFA_ISSUER`) to IRAOPS. The images are identical to Intertec's.

### 6.2 Where things are

| What | Where |
|---|---|
| The app | `terraform -chdir=deploy/azure/terraform output app_url` (an `*.azurefd.net` address until a domain is added) |
| Release pipeline | AWS CodePipeline → `iraops-release` |
| Server | resource group `iraops-prod` → VM `iraops-server`. No SSH: **Run command**, or `az vm run-command invoke` |
| Settings and secrets | Key Vault `iraops-kv-*`: secrets `prod--*` (become `prod.env`) and `itop--*` (become `itop.env`); `-` replaces `_` in names. Reachable only from the server and the operators' addresses |
| Deploy logs | the pipeline's Release step; on the server `/opt/arcus/state/last-release.log` |
| Backups | storage account `iraopsbackups*`, container `daily` (90 days); daily VM backups in `iraops-backup-vault` (14 kept) |

### 6.3 Changing a setting

```powershell
.\deploy\azure\scripts\set-setting.ps1 -KeyVault <vault> prod SMTP_HOST -Value smtp.office365.com
```

```powershell
.\deploy\azure\scripts\set-setting.ps1 -KeyVault <vault> prod SMTP_PASSWORD -Secret
```

Then **Release change** on `iraops-release` and approve. The file argument is `prod` or `itop` (instead of AWS's `prod-env` / `itop-env`). An empty value is written as `-Value -`. `-Remove` soft-deletes the secret (Key Vault keeps it 90 days).

Running a command on the VM (for example the tenant tools):

```powershell
az vm run-command invoke -g iraops-prod -n iraops-server --command-id RunShellScript --scripts "docker ps"
```

---

## 7. Backups and restore

### 7.1 What a backup holds

The `backup` service (`docker/backup/`) writes one folder per run, named by its UTC time stamp:

| File | Holds |
|---|---|
| `itop.sql.gz` | iTop's database: every ticket, CI, contact, account and attachment |
| `arcus_bff.sql.gz` | the BFF's database: sessions, MFA enrolments, sign-in audit, tenants, licences (losing sessions only signs people out) |
| `itop-files.tar.gz` | iTop's `conf/` (including `config-itop.php` with its passwords and encryption key), `data/` and `env-production/` (the compiled data model, so a restore needs no setup run) |

Dumps are consistent (`--single-transaction`) and taken while everything runs. The folder holds passwords and every record: it is created readable by root only, and must be copied off the server.

### 7.2 When backups run

| Trigger | Where | Kept |
|---|---|---|
| Daily at `BACKUP_TIME` (default `02:00`, container clock, UTC unless `TZ` is set) | every production stack (`docker/backup/loop.sh`) | `BACKUP_KEEP_DAYS` on the server (default 14) |
| Before every deploy | AWS and Azure `deploy.sh` | same |
| Off-server copy | AWS: S3 `…-backups-<account id>/daily/`; Azure: Storage container `daily` | 90 days |
| Whole-disk snapshots | AWS: daily snapshots (14); Azure: VM backups in the vault (14) | 14 |

Take one now on any production stack:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup backup
```

### 7.3 Restore on a plain server

Onto the same server, or a new one set up with the same `prod.env` and `itop.env` (no `itop-setup`):

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env stop itop itop-cron bff web
```

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup restore 20261021T020000Z
```

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d
```

`restore` with no argument lists the backups. It drops and reloads both databases and replaces iTop's `conf/`, `data/` and `env-production/`. People have to sign in again only if the sessions database was not restored or `SESSION_SECRET` differs.

### 7.4 Restore on AWS or Azure

On the server (AWS: Session Manager, `sudo -i`; Azure: Run command, as root), the release folder and image tags come from `/opt/arcus/state/`, and the compose command needs the registry and env-file variables set first. Both READMEs give the exact block ("Restoring a backup" in `deploy/aws/README.md` and `deploy/azure/README.md`). A backup older than the server's own copy is fetched first: from S3 with `aws s3 sync`, or from Azure Storage with `azcopy` signed in as the VM's managed identity.

### 7.5 The local development iTop

The local stack has no backup service. Before any iTop setup or upgrade (for example adding an extension), dump `itop_prod` and keep iTop's configuration, as `ops/itop/README.md` shows:

```bash
mysqldump -h 127.0.0.1 -u root --single-transaction --routines --triggers --databases itop_prod > backups/itop-pre-<change>.sql
```

Also copy `conf/production/` out of the container. A failed setup pass leaves iTop in maintenance mode; delete `data/.maintenance` and `data/.readonly` before the next attempt.

### 7.6 Uninstalling

Uninstalling keeps the data and the backups unless the operator explicitly asks otherwise. `deploy/uninstall.sh` removes the containers only; the database and the engine's files stay in their volumes, so reinstalling with the same settings brings everything back. `--remove-data` deletes the database as well, after the operator types the install name to confirm; the backups still stay. Only `--remove-data --remove-backups` together also delete the backup folders on the server; copies kept elsewhere are never touched. Steps and options: `docs/deployment.md`, "Uninstalling".

---

## 8. Upgrades

### 8.1 Application changes

Merge to `main` and approve the release (sections 5 and 6). Sessions live in MySQL in production, so a restart signs nobody out (unless `SESSION_SECRET` changed). A new frontend is picked up on the next page load because `index.html` is never cached.

On a server without the pipeline:

```bash
git pull
```

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup backup
```

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d --build
```

### 8.2 iTop or extension changes

A change to `iTop/` or `itop-extensions/` makes the compiled data model out of date. The pipeline notices (the iTop image tag changes) and runs `itop-setup --upgrade` after taking a backup. By hand:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec -u www-data itop itop-setup --upgrade
```

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env restart itop itop-cron
```

**The rule that protects data:** the upgrade uses the module list in `docker/itop-prod/install.xml.tpl`. An upgrade that leaves an installed module out of that list **uninstalls it**. So a new extension is added to the list, and none is ever removed without a migration plan. Never select iTop's "alternative" modules (`itop-change-mgmt`, `itop-request-mgmt`, `itop-service-mgmt-provider`): they replace modules that hold data (`ops/itop/README.md`).

Adding an iTop module step by step (back up, check it is additive, build the response file from `priv_module_install`, run the installer, fix file ownership, republish the schema, verify): `ops/itop/README.md`.

### 8.3 The iTop schema the BFF reads

The BFF reads iTop's data model from `cmdb-schema/cmdb-schema.json` (146 classes), loaded once at start, not from iTop. After a data-model change:

```bash
python cmdb-schema/extract-schema.py
```

Then restart the BFF (and rebuild its image: the schema is baked in), and check that `schemaClasses` in `GET /health` grew. `cmdb-schema/refresh-from-source.py` fills lifecycle and link data from the vendored source when a compiled iTop is not at hand. A field that an extension deletes must also leave the schema; `backend/test/schema-extensions.test.ts` fails the unit tests when it does not.

### 8.4 Base images and tools

| What | Pinned in | How to update |
|---|---|---|
| Node, nginx, PHP base images | `deploy/aws/buildspec-build.yml` and `.github/workflows/ci.yml` (keep both in step); defaults in the Dockerfiles | change the tag; the images install their base image's OS security fixes when built |
| A fresh iTop base image while iTop is unchanged | `docker/itop-prod/base-refresh` (a date) | change the date: the image is rebuilt and the next deploy runs iTop's upgrade step |
| MySQL | `MYSQL_IMAGE` (default `mysql:8.4.13`) | set in `prod.env` |
| Security tools (Trivy, gitleaks, Semgrep, cosign) | `security/versions.env`, with checksums | pick a release at least two weeks old, change version and checksum together |

### 8.5 Licensing switch

Licence checking is turned on in steps (`LICENSING=off` → `warn` → `enforce`), through the pipeline and its approval. The runbook for Intertec's own production is `docs/licensing-go-live.md`; the settings are in `docs/deployment.md`, "Licensing".

---

## 9. Configuration reference

### 9.1 Where settings live

| File or store | Holds | Committed? |
|---|---|---|
| `backend/.env.example` → `backend/.env` | every BFF setting for development, with comments | the example only |
| `backend/src/config/env.ts` | the only code that reads environment variables: names, defaults, allowed ranges | yes |
| `frontend/.env.example` → `frontend/.env` | `VITE_API_MODE`, `VITE_BFF_URL`, `VITE_APP_NAME`, `VITE_PLATFORM_NAME`, `VITE_DEFAULT_LOCALE` | the example only |
| `docker/prod.env.example` → `prod.env` | compose values and the BFF's production environment | the example only |
| `docker/itop.env.example` → `itop.env` | iTop, MySQL, mail sent by iTop, backups | the example only |
| AWS Parameter Store `/arcus-servicedesk/prod/{prod-env,itop-env}/*` | Intertec production's `prod.env` and `itop.env` | no |
| Azure Key Vault `iraops-kv-*` (`prod--*`, `itop--*`) | IRAOPS's `prod.env` and `itop.env` | no |
| `deploy/azure/server/names.env` | IRAOPS's product names | yes (no secrets) |

The production settings checklist, with every value that must change from the development defaults, is in `docs/deployment.md`, "Production settings checklist".

### 9.2 BFF settings by group

| Group | Settings | Notes |
|---|---|---|
| iTop connection | `ITOP_BASE_URL`, `ITOP_USER`, `ITOP_PASSWORD`, `ITOP_REST_VERSION` (keep `1.4`), `ITOP_TIMEOUT_MS` (30000), `ITOP_RETRIES` (2), `ITOP_TIMEZONE`, `ITOP_DEFAULT_COMMENT`, `ITOP_DEFAULT_ORG_ID` | retries apply to reads only, never to writes |
| Server | `HOST`, `PORT`, `LOG_LEVEL`, `TRUST_PROXY`, `CORS_ORIGINS` | `TRUST_PROXY` is the number of proxies in front of the BFF (production compose: `2`) |
| Sessions | `AUTH_REQUIRED` (never `false` in production), `SESSION_STORE`, `SESSION_SECRET`, `SESSION_DB_*`, `SESSION_IDLE_MINUTES` (60), `SESSION_MAX_HOURS` (12), `COOKIE_SECURE` | |
| Sign-in | `MFA_REQUIRED`, `MFA_ISSUER`, `PASSWORD_SIGN_IN`, `BREAK_GLASS_LOGINS`, `OIDC_*`, `SSO_MFA`, `ITOP_EXTERNAL_AUTH_HEADER` | see [10-authentication-security.md](10-authentication-security.md) |
| Mail out | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `NOTIFICATION_FROM`, `APP_BASE_URL`, `PASSWORD_RESET_MINUTES` | mail is off until `SMTP_HOST` is set |
| Email to ticket | `MAIL_INTAKE_SOURCE` (`imap`, `mailpit`, `off`), `MAIL_INTAKE_ADDRESS`, `MAIL_INTAKE_INTERVAL_SECONDS`, `MAIL_INTAKE_IMAP_*`, `MAIL_INTAKE_OAUTH_*`, `MAIL_INTAKE_ORG_ID`, `MAIL_INTAKE_UNKNOWN_SENDERS`, `MAIL_INTAKE_ACK` | see [12-integrations.md](12-integrations.md) |
| Customers | `TENANCY`, `TENANTS_FILE`, `PLATFORM_LOGINS`, `SELF_REGISTRATION` | `TENANCY=on` needs `SESSION_STORE=mysql` or `TENANTS_FILE` |
| Background work | `AUTO_CLOSE_CHECK_MINUTES` (60; 0 turns it off), `LOOKUP_CACHE_TTL` (60 s) | run one BFF only while auto-close is on |
| AI root-cause drafts | `RCA_AI`, `RCA_AI_PROVIDER`, `RCA_AI_MODEL`, `ANTHROPIC_API_KEY`, `AWS_REGION`, `AWS_BEARER_TOKEN_BEDROCK`, `BEDROCK_MODEL_ID`, `RCA_LOOKBACK_HOURS`, `RCA_AI_PRIVATE_LOGS`, `RCA_AI_DISABLED_TENANTS` | see [06-agents.md](06-agents.md) |
| Licensing | `LICENSING`, `LICENCE_SIGNER`, `LICENCE_KMS_*`, `LICENCE_INSTALLATION_KIND`, `LICENCE_ACTIVATION_URL`, `LICENCE_REVOCATION_URL`, `ARCUS_RELEASE_DATE` | `docs/deployment.md`, "Licensing" |
| Schema files | `CMDB_SCHEMA_PATH`, `CMDB_NAVIGATION_PATH`, `CMDB_DASHBOARDS_PATH` | set by the image in production |

### 9.3 The product's names

The same images run under any name; names are read when the containers start, not compiled in. Change them in `prod.env` (or Parameter Store / Key Vault) and restart; no rebuild.

| Setting | Read by | Default | Names |
|---|---|---|---|
| `APP_NAME` | web | `Intertec` | the wordmark, the tab title, the landing page |
| `PLATFORM_NAME` | web | `Servicedesk` | the line under the wordmark (empty for none) |
| `BRAND_MARK` | web | `intertec` | the built-in logo: `intertec` or `iraops` |
| `COMPANY_NAME` | web, BFF | `Intertec` | the company that issues licences |
| `PRODUCT_NAME` | BFF | `Arcus` | the product in the licence agreement and terms |
| `PUBLIC_NAME` | BFF | `Servicedesk` | what messages call the system of record |
| `MFA_ISSUER` | BFF | `<PRODUCT_NAME> Helpdesk` | the label in authenticator apps |

A customer's own branding in multi-customer mode still replaces the name and logo on its own address.

---

## Related documents

- [01-product.md](01-product.md) — what Arcus ITSM is and who it is for
- [03-architecture.md](03-architecture.md) — the parts and how they talk to each other
- [04-database.md](04-database.md) — iTop's database and the BFF's own tables
- [05-api.md](05-api.md) — the BFF's HTTP API, including the health endpoints
- [07-project-implementation.md](07-project-implementation.md) — rolling Arcus ITSM out for a customer
- [10-authentication-security.md](10-authentication-security.md) — sign-in, MFA, single sign-on, secrets
- [12-integrations.md](12-integrations.md) — mail, single sign-on and AI providers
- [13-testing-qa.md](13-testing-qa.md) — how to test a change and a release
- [14-debugging.md](14-debugging.md) — logs, health checks and a troubleshooting table
- Exhaustive detail: `backend/README.md`, `frontend/README.md`, `docs/deployment.md`, `deploy/aws/README.md`, `deploy/azure/README.md`, `ops/itop/README.md`, `security/README.md`
