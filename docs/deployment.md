# Deploying to a server

The platform and its own iTop 3.4 run together on one server, from
`docker/docker-compose.prod.yml`. iTop is a fresh install of this repository's
`iTop/` that starts empty; nobody uses iTop's screens, and all starting data
is entered through the platform. iTop stays the system of record.

```
browser ──HTTPS──> TLS proxy ──> web (nginx :80) ──/api/──> bff (Node :4000) ──> itop (Apache: rest.php, export-v2.php, import.php)
                                   │ static SPA                 │                     │
                                   └ /healthz                   └──── db (MySQL 8.4: itop, arcus_bff) ───┘
                                                       itop-cron: iTop's background jobs    backup: daily dumps
```

| Service | Image | What it does |
| --- | --- | --- |
| **web** | `frontend/Dockerfile` | The Vite build served by nginx (SPA fallback, `immutable` caching for `/assets/`, `no-cache` for `index.html`). Proxies `/api/` to the BFF, so page and API share one origin and the session cookie stays first-party (`SameSite=Lax`, `HttpOnly`). The only service with a published port. |
| **bff** | `backend/Dockerfile` | `node dist/index.js` as the unprivileged `node` user, with the compiled CMDB schema baked in at `/app/cmdb-schema/`. Not published; only `web` reaches it. |
| **itop** | `docker/itop-prod/Dockerfile` | PHP 8.4 + Apache with `iTop/` baked in (no bind mount). Apache answers only `/webservices/rest.php`, `export-v2.php` and `import.php`, the three calls the BFF makes; the console, the portal, `setup/` and `cron.php` over HTTP answer 403. What the installer writes is in volumes: `itop-conf` (`conf/`), `itop-data` (`data/`), `itop-env` (`env-production/`, the compiled data model), `itop-log`. |
| **itop-cron** | same image | Runs `webservices/cron.php` in a loop (it runs for up to 10 minutes, then restarts): SLA/stopwatch thresholds (TTO/TTR escalations), queued email, newsroom (the bell), log rotation. As the service account. |
| **db** | `mysql:8.4.13` | iTop's database and the BFF's sessions database, each with a user of its own, created on first start by `docker/mysql-init/01-databases.sh`. Optional: see "Using an existing MySQL". |
| **backup** | `mysql:8.4.13` | Every day at `BACKUP_TIME`: dumps of both databases plus iTop's `conf/`, `data/`, `env-production/`, into `BACKUP_DIR` on the host. |

Networks: `front` (web, bff), `itop` (bff, itop, itop-cron, db, backup;
`internal`: no route out, nothing can be published on it) and `egress` (itop,
itop-cron, backup: outbound only, for SMTP and an external MySQL). iTop has
no published port at all.

Files: `docker/docker-compose.prod.yml`, `docker/prod.env.example` (compose
values and the BFF), `docker/itop.env.example` (iTop, MySQL, backups),
`docker/itop-prod/` (iTop image, Apache rules, `itop-setup`, `itop-cron`),
`docker/mysql-init/`, `docker/backup/`, `docker/docker-compose.prod.itop-admin.yml`
(emergency console), `docker/docker-compose.prod.localtest.yml` (trying it on
a workstation), `backend/Dockerfile`, `frontend/Dockerfile`,
`frontend/nginx/default.conf.template`.

## From nothing to a working platform

### 1. The server

- Linux with Docker Engine and Docker Compose **2.24 or later**
  (`docker compose version`), git, and about 4 GB of RAM and 20 GB of disk.
  (Docker Desktop on Windows works too; that is how this was verified.)
- A DNS name for the app (`helpdesk.example.com`) and a TLS proxy in front of
  port 8088 (IIS/ARR, nginx, Caddy, a load balancer).
- An SMTP account for outgoing mail (Microsoft 365: `smtp.office365.com:587`).
- Outbound access to Docker Hub for the base images, or a mirror.

### 2. The code and the settings

```bash
git clone https://github.com/IntertecAitools/ARCUS-Itop.git /opt/arcus
cd /opt/arcus
cp docker/prod.env.example docker/prod.env
cp docker/itop.env.example docker/itop.env
chmod 600 docker/prod.env docker/itop.env
```

Both files are gitignored. Generate the secrets (each one different):

```bash
openssl rand -base64 48    # SESSION_SECRET
openssl rand -hex 24       # ITOP_PASSWORD, SESSION_DB_PASSWORD, MYSQL_ROOT_PASSWORD, ITOP_DB_PASSWORD
```

At least, before the first start:

| File | Setting | Value |
| --- | --- | --- |
| `prod.env` | `ITOP_PASSWORD` | the service account's password (`itop-setup` creates the account) |
| `prod.env` | `ITOP_TIMEZONE` | `UTC` (the default for new installs, ARC-16; users still see their own zone). iTop is set to it at install and the BFF reads iTop's times in it; decide it once. **Existing installs: pin your current zone before upgrading** (`docs/operations/timezone-utc.md`) |
| `prod.env` | `SESSION_SECRET`, `SESSION_DB_PASSWORD` | generated |
| `prod.env` | `CORS_ORIGINS`, `APP_BASE_URL` | `https://helpdesk.example.com` |
| `prod.env` | `SMTP_*`, `MAIL_FROM`, `NOTIFICATION_FROM` | the mail account (password resets) |
| `itop.env` | `MYSQL_ROOT_PASSWORD`, `ITOP_DB_PASSWORD` | generated |
| `itop.env` | `ITOP_ADMIN_USER`, `ITOP_ADMIN_PASSWORD` | the first administrator, who signs in to the platform and creates everyone else |
| `itop.env` | `ITOP_SMTP_*`, `ITOP_MAIL_FROM_*` | the mail account (ticket notifications, sent by iTop) |

Leave `ITOP_BASE_URL=http://itop`, `SESSION_DB_HOST=db`, `ITOP_DB_HOST=db` and
`COMPOSE_PROFILES=bundled-db` as they are for the bundled MySQL. A value
containing `$` must be in single quotes. The rest of `prod.env` is explained in
"Production settings checklist" below.

### 3. Build and start

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d --build
```

`--env-file` supplies the compose-level values; the same `prod.env` is the
BFF's environment and `itop.env` is iTop's. (Other file names: set
`ARCUS_ENV_FILE` / `ITOP_ENV_FILE`, relative to `docker/`, in the shell too.)
The first build takes several minutes. MySQL creates both databases on its
first start. `bff` becomes healthy; `web` stays unhealthy until iTop is
installed (its check signs in to iTop as the service account), and
`itop-cron` logs "iTop is not installed yet".

### 4. Install iTop (once)

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec -u www-data itop itop-setup
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env restart itop itop-cron
```

`itop-setup` (`docker/itop-prod/itop-setup.sh`), in about five minutes:

1. Runs iTop's unattended install (`setup/unattended-install`) from
   `docker/itop-prod/install.xml.tpl`, filled from `itop.env`: the empty
   database `ITOP_DB_NAME`, the administrator `ITOP_ADMIN_USER`,
   `ITOP_APP_ROOT_URL`, and the same 46 modules as the local install: CMDB,
   ITIL user requests and incidents, service management, changes, problems,
   known errors, FAQ, the portal base. No sample data. **Plus the platform's
   iTop extensions**, baked into the image from `itop-extensions/`:
   `arcus-incident-extras` (pending reason, next-action date, major
   incidents), `arcus-problem-rca` (root cause fields), `arcus-change-cab`
   (CAB decisions, plan rules), `arcus-ticket-dispatch` (dispatch to a team),
   Combodo's business hours (`combodo-sla-computation`,
   `combodo-coverage-windows-computation`) and Combodo's approvals
   (`approval-base`, `combodo-approval-extended`, `itop-approval-portal`).
   The install runs in three passes, because iTop 3.4 can't install the
   approval modules in one; this is why it takes a few minutes longer.
2. Runs `docker/itop-prod/configure.php`, which sets in iTop's
   `config-itop.php` the `timezone` (`ITOP_TIMEZONE`), the SMTP settings
   (`ITOP_SMTP_*`, `email_transport = SMTP`), the sender
   (`ITOP_MAIL_FROM_*`) and queued sending (`email_asynchronous`, delivered by
   `itop-cron`); then creates the service account `ITOP_USER` with
   **Administrator + REST Services User** and gives the administrator
   **REST Services User** too. iTop's REST API cannot give REST Services User
   to an account that lacks it (`backend/README.md`, "iTop accounts the BFF
   needs"), which is why this runs inside the container.

`itop-cron` holds off until `itop-setup` has finished (it writes
`data/arcus-setup.done`; a cron run during the setup can read iTop's caches
half-written), and pauses again whenever `itop-setup` runs.

`itop-setup` is safe to run again: on an installed iTop it only re-applies
step 2, so after changing the time zone, mail settings or `ITOP_PASSWORD`,
run it again and restart `itop itop-cron bff`.

### Operator commands in the BFF container

One-off commands ship with the BFF image (`backend/src/cli/`), run with
the same settings as the BFF:

```bash
# Approval notifications (approver email, bell entry, approved/rejected mails).
# Once per iTop, and again after changing APP_BASE_URL or the sender.
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec bff node dist/cli/approvals-setup.js

# Tenants (TENANCY=on): list, add or change a customer, enable / disable.
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec bff node dist/cli/tenants.js list
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec bff node dist/cli/tenants.js set acme --name "Acme" --domain acme.servicedesk.example.com --org 12 --org 13
```

Data rights (`dist/cli/data.js`): retention, a customer's full export, and
the contract-end deletion with its certificate. Run with `run --rm -v
/opt/arcus/exports:/exports bff node dist/cli/data.js ...` so the files land
on the host. Procedures: `docs/operations/data-retention.md`,
`data-export.md`, `contract-end.md`; a person's data (export, correction,
erasure) is under `/api/admin/data-subjects`, `data-subject-requests.md`.

Check:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env ps   # everything healthy (itop-cron has no check)
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env logs --tail 20 itop-cron
```

`web` turns healthy within a minute (or `docker compose … restart web`).
Then run the smoke test, the last step of every install and update
(INS-07); it must end with `0 failed`:

```bash
bash deploy/smoke/post-deploy-smoke.sh --url http://127.0.0.1:8088 \
  --bff-container "$(docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env ps -q bff)" \
  --log backups/smoke.log
```

It checks, read-only: nginx (`/healthz`), the app page and `/config.js`, the
API through nginx (no 5xx), and inside the BFF `/health` and
`/health/upstream` (the BFF signs in to iTop). Exit 1 on any failure; each
line is also appended to the log file. The AWS deploy runs it after every
release and fails (rolls back) when it fails.

### 5. The TLS proxy

Serve `https://helpdesk.example.com` from `127.0.0.1:8088` (`WEB_BIND`:
`WEB_PORT`). The proxy must **replace** `X-Forwarded-For` with the client
address and set `X-Forwarded-Proto https`; allow request bodies of 33 MB.
nginx:

```nginx
server {
  listen 443 ssl;
  server_name helpdesk.example.com;
  # ssl_certificate ...;
  client_max_body_size 33m;
  location / {
    proxy_pass http://127.0.0.1:8088;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 120s;
  }
}
```

Nothing for iTop: it is never published.

### 6. First sign-in and the starting data

**The baseline configuration.** A fresh installation can start from the
shipped baseline instead of typing the catalogue and SLAs in: a priority
matrix, two SLA templates (Standard and Premium, TTO and TTR for P1–P4,
incidents and requests), a service family with five services and their
request types, a support contract tying each service to its SLA, help
articles (getting started, accounts, known issues) and four bilingual
(English and Arabic) notification rules, every text with its Arabic version.
Set `BASELINE_ON_START=on` in `prod.env` (and `ITOP_DEFAULT_ORG_ID` when
there is more than one organisation) to apply it at start, or run it once:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec bff node dist/cli/baseline.js apply
```

It is safe to repeat: only what is missing is created, and records an
administrator renamed are not brought back. Notification rules need
`NOTIFICATION_FROM` and `APP_BASE_URL`; without them the rest is applied and
the command says so. For the UAE or KSA, add the working week and public
holidays under Administration → Business hours (presets and "Add UAE/KSA
public holidays"). Then rename the organisation and add people as below.

Open `https://helpdesk.example.com` and sign in as `ITOP_ADMIN_USER`. Then
enter the starting data in the platform, in this order (each step uses the
ones before it). Each type is a list in the sidebar's module groups (named
below), with **New** for one record and **Import** for a CSV file (map its
columns, run it as a simulation first, then for real).

- [ ] **Your organisation.** The install made one placeholder,
      "My Company/Department" (code `SOMECODE`): rename it under Data
      administration → Organizations rather than adding a second one. Add
      customer organisations (departments, client companies) if tickets are
      raised for more than one. With more than one organisation, set
      `ITOP_DEFAULT_ORG_ID` in `prod.env` to the main one's id (the number in
      its record's address), then `up -d bff`: new records need an
      organisation and the BFF will not guess among several.
- [ ] **The administrator's own contact.** The install linked
      `ITOP_ADMIN_USER` to a person called "My first name My last name": put
      the real name and email on it (Contacts), so notifications reach them.
- [ ] **Locations** (optional), Configuration management → Locations.
- [ ] **Teams** (Contacts, type Team): the support groups tickets are
      assigned to, each in its organisation, with its members.
- [ ] **People** (Contacts, type Person): staff and the people who raise
      tickets, with email addresses (notifications go there). Import is the
      quickest for many.
- [ ] **Delivery models** (Service management): which teams deliver services
      for a customer organisation; set it on the customer organisation.
- [ ] **Accounts** (Administration → **Users**): one per person who signs in.
      Staff get their profiles (Service Desk Agent, Support Agent, …) and REST
      Services User automatically; end users get Portal user. Nobody needs
      iTop's console.
- [ ] **Services**: service families, services and subcategories (the
      catalogue people pick from when raising a request).
- [ ] **SLTs and SLAs**: an SLT is one target (TTO or TTR, a priority, a
      request type, a value in minutes/hours/days); an SLA groups SLTs.
- [ ] **Customer contracts**: for each customer organisation, its services
      with the SLA that applies. Without a contract, a ticket on a service has
      no SLA deadlines and the portal offers no services to that organisation.
- [ ] **CIs** (optional): servers, applications, … under Configuration
      management, imported from CSV where you have inventories.
- [ ] **Notification rules** (Administration → Notifications): who gets an
      email (and a bell notification) when a ticket is created, assigned,
      resolved, or reaches 75%/100% of its SLA.
- [ ] **A test ticket**: raise one on a service with a contract, check its TTO
      and TTR deadlines, assign it, resolve it, and check the emails.

## iTop in this stack

### Locked down

- iTop has no published port and sits on the internal network `itop`; the
  BFF reaches it as `http://itop` (`ITOP_BASE_URL`).
- On top of that, Apache in the iTop image (`docker/itop-prod/apache.conf`)
  serves only `/webservices/rest.php`, `/webservices/export-v2.php` and
  `/webservices/import.php`. Anything else, including iTop's login page,
  `pages/`, the portal, `setup/` and `webservices/cron.php`, answers 403.
- The code in the image belongs to root and is read-only for Apache; only
  `conf/`, `data/`, `env-production/` and `log/` (volumes) are writable.
  `config-itop.php` is read-only (0440).
- `ITOP_APP_ROOT_URL` is iTop's own idea of its address. Links in
  notifications point at the platform (`APP_BASE_URL`), never at iTop, so the
  default (`http://localhost:8089/`, the emergency console below) is fine.

### Emergency access to iTop

Only for repairs nobody can do from the platform. Open the console on the
server's loopback address and reach it through an SSH tunnel:

```bash
docker compose -f docker/docker-compose.prod.yml -f docker/docker-compose.prod.itop-admin.yml --env-file docker/prod.env up -d itop
ssh -L 8089:127.0.0.1:8089 you@server     # from your machine; then open http://localhost:8089/
```

Sign in as `ITOP_ADMIN_USER`. Close it again by starting iTop without the
extra file:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d itop
```

If a tunnel is not possible, publish it through the TLS proxy on a separate
name, restricted to the admins' addresses, and remove the rule afterwards:

```nginx
server {
  listen 443 ssl;
  server_name itop-admin.internal.example.com;
  allow 10.1.2.0/24;    # the admins' network
  deny all;
  location / {
    proxy_pass http://127.0.0.1:8089;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```

iTop builds its links and redirects from `app_root_url` (set at install from
`ITOP_APP_ROOT_URL`), so for this address change `app_root_url` in
`config-itop.php` to it (see "Changing iTop's configuration by hand") and
back afterwards.

### Background jobs (itop-cron)

iTop does time-based work only when `cron.php` runs: TTO/TTR thresholds (a
request still New when its TTO passes moves to "Escalated TTO"), sending
queued email, the newsroom (the bell), cleaning up old data. `itop-cron` runs
it continuously as the service account.

It does **not** close resolved tickets: iTop declares an `ev_autoclose`
stimulus but nothing in iTop ever applies it. The **bff** does that (next
section).

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env logs --tail 50 itop-cron
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec -u www-data itop-cron \
  itop-cron --status
```

The second lists every background task with its last run. Set
`ITOP_CRON_VERBOSE=1` in `itop.env` for a line per task in the logs.

### Closing resolved tickets (bff)

A resolved request or incident the customer neither confirms nor reopens
closes by itself: the bff checks every hour (`AUTO_CLOSE_CHECK_MINUTES` in
`prod.env`, default 60; 0 turns the check off) and closes, as the service
account, every ticket resolved longer ago than the customer's delay, with the
log note "Closed automatically after N days with no reply from the customer".
Two days before, the caller gets a reminder email through the bff's mail
settings (Microsoft 365 SMTP).

Administrators set it per customer under **Auto-close** in the frontend: on or
off, the delay (default 7 calendar days), requests and/or incidents (default
both), and the reminder (default on, 2 days before). **Run now** there checks
at once and lists what it closed. Each check's totals are in the bff's log:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env logs bff | grep auto-close
```

Run one bff only: two would both check, and a reminder could go twice.

### Scheduled report emails (bff)

Administrators define report schedules under **Scheduled reports** in the
frontend (stored per customer in the bff database, `bff_documents`, kind
`report-schedule`). The bff looks for due schedules every
`REPORT_SCHEDULES_CHECK_MINUTES` (default 5) and sends them through the same
mail settings as password reset (`SMTP_*`), as the service account, in the
background lane.

| Setting | Default | Meaning |
|---|---|---|
| `REPORT_SCHEDULES` | `auto` | `on`, `off`, or `auto` (on when `SMTP_HOST` is set). Off: schedules can still be edited and sent with **Send now**. |
| `REPORT_SCHEDULES_CHECK_MINUTES` | `5` | How often due schedules are looked for (1 to 1440). |
| `REPORT_TIMEZONE` | iTop's time zone | The time zone new schedules default to. |

A due schedule's next send is saved before it is emailed, so a restart never
sends the same slot twice. As with auto-close, run the scheduler on one bff
only (`REPORT_SCHEDULES=off` on the others): two bffs checking at the same
moment could both send.

### Changing iTop's configuration by hand

`itop-setup` covers time zone, mail and accounts. For anything else in
`config-itop.php`:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec -u www-data itop sh -c \
  'cd conf/production && chmod u+w config-itop.php && vi config-itop.php && chmod u-w config-itop.php && php -l config-itop.php'
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env restart itop itop-cron
```

### Using an existing MySQL

1. On that server, as an administrator (MySQL 8.0+ or MariaDB 10.6+):

   ```sql
   CREATE DATABASE itop CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'itop'@'%' IDENTIFIED BY '…';
   GRANT ALL PRIVILEGES ON itop.* TO 'itop'@'%';
   CREATE DATABASE arcus_bff CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'arcus_bff'@'%' IDENTIFIED BY '…';
   GRANT ALL PRIVILEGES ON arcus_bff.* TO 'arcus_bff'@'%';
   ```

   `max_allowed_packet` of at least 64M (attachments are stored in iTop's
   database).
2. `prod.env`: `COMPOSE_PROFILES=` (empty: no `db` service),
   `SESSION_DB_HOST` = that server. `itop.env`: `ITOP_DB_HOST` (and
   `ITOP_DB_PORT`) = that server; `MYSQL_ROOT_PASSWORD` is not used. A MySQL on
   the Docker host itself is `host.docker.internal`.
3. The backup job still works (it dumps with those same accounts).

## Backups

The `backup` service writes one folder per day, at `BACKUP_TIME` (container
clock, UTC unless `TZ` is set in `itop.env`), into `BACKUP_DIR` (`prod.env`,
default `backups/` at the repository root), and deletes folders older than
`BACKUP_RETENTION_DAYS` (35; `BACKUP_KEEP_DAYS` is the older name, still
read). The first backup of each month is also copied to
`BACKUP_ARCHIVE_DIR/monthly/` (`prod.env`, default `backups-archive/`) and
kept `BACKUP_MONTHLY_RETENTION_MONTHS` (12; 0 = none). Copy both folders off
the server. Retention design: `docs/operations/backup-immutable.md`, section 3.

```
backups/20261021T020000Z/
  itop.sql.gz         iTop's database: every ticket, CI, contact, account, attachment
  arcus_bff.sql.gz    the sessions database (losing it only signs people out)
  itop-files.tar.gz   iTop's conf/ (config-itop.php: passwords, the encryption key), data/, env-production/
```

The folder holds passwords (`config-itop.php`) and every record: keep it
readable by root only (it is created 0700) and **copy it off the server**
(the restore needs `itop.env` / `prod.env` too; keep them in your password
manager). A backup now:

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup backup
```

The dumps are consistent (`--single-transaction`) and taken while everything
runs. Check a backup (gzip, tar and a complete dump; the AWS deploy does this
after its pre-deploy backup and stops if it fails):

```bash
bash deploy/verify-backup.sh backups/20261021T020000Z    # or: --newest backups
```

**Point-in-time restore (to a minute).** With `BINLOG_SHIPPING=on` in
`itop.env` the backup job also copies MySQL's binary logs every 5 minutes
into `BACKUP_ARCHIVE_DIR/binlog/` and the dumps record their binlog position;
`deploy/dr/pitr-restore.sh --target "YYYY-MM-DD HH:MM"` (UTC) then restores
any minute of the last 7 days. Turning it on (one `GRANT` on an existing
install) and the procedure: `docs/operations/disaster-recovery.md`, section 8.
Bundled MySQL only.

### Restore

Onto the same server, or a new one set up with steps 1–3 above (same
`prod.env` and `itop.env`, no `itop-setup`):

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env stop itop itop-cron bff web
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup restore 20261021T020000Z
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d
```

`restore` drops and reloads both databases and replaces iTop's `conf/`,
`data/` and `env-production/` with the backup's. Without an argument it lists
the backups. Everyone has to sign in again only if the sessions database was
not restored or `SESSION_SECRET` differs.

## Health checks

| Check | Where | Means |
| --- | --- | --- |
| `GET /health` on the BFF | `bff` container health check | Process up, schema loaded. Does not touch iTop. |
| `GET /health/upstream` on the BFF | `web` container health check (`wget http://bff:4000/health/upstream`) | The BFF reached iTop and the service account signed in. 503 with `unauthorized` = wrong `ITOP_USER`/`ITOP_PASSWORD` or missing REST Services User (re-run `itop-setup`); `unreachable` = iTop down. |
| `GET /healthz` on web | `web` container health check | nginx is serving. |
| `rest.php` answers | `itop` container health check | Apache and PHP are up (not whether iTop is installed). |
| `mysqladmin ping` | `db` container health check | MySQL accepts connections. |

`docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env ps`
shows them; `web` unhealthy while `bff` is healthy means iTop is down or
refuses the service account (`docker compose … logs bff`). The BFF's health
endpoints are not proxied to the internet; point an external monitor at the
server and run `docker compose … exec web wget -qO- http://bff:4000/health/upstream`.

## Updating

```bash
git pull
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env run --rm backup backup
bash deploy/verify-backup.sh --newest backups      # stop here if it fails
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env up -d --build
bash deploy/smoke/post-deploy-smoke.sh --url http://127.0.0.1:8088 \
  --bff-container "$(docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env ps -q bff)"
```

Before the first update after the time-zone default changed to UTC, set
`ITOP_TIMEZONE` explicitly to the zone your install already uses
(`docs/operations/timezone-utc.md`).

Sessions live in MySQL, so a restart signs nobody out (unless
`SESSION_SECRET` changed). A new frontend is picked up on the next page load
because `index.html` is never cached.

When the update changes `iTop/` or `itop-extensions/` (a new iTop version,
an extension changed or added) the compiled data model in the `itop-env`
volume is out of date. Take a backup, then upgrade iTop's install. The
upgrade uses the same module list as the install
(`docker/itop-prod/install.xml.tpl`), so it keeps every extension: **an
upgrade that leaves an installed module out of that list uninstalls it**, so
a new extension is added to the list, and none is ever removed from it
without a migration plan.

```bash
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env exec -u www-data itop itop-setup --upgrade
docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env restart itop itop-cron
```

When iTop's data model changes, also refresh the schema
(`cmdb-schema/refresh-from-source.py`, see the main README) and rebuild the
BFF image: the schema is part of it. Base images are pinned
(`node:24.22.1-alpine3.24`, `nginx:1.30.7-alpine3.24`, `php:8.4-apache`,
`mysql:8.4.13`); override with `--build-arg NODE_IMAGE=…` / `NGINX_IMAGE=…` /
`PHP_IMAGE=…` and `MYSQL_IMAGE=…` in `prod.env` when updating them. Building
the images on their own (all from the repository root except the frontend):

```bash
docker build -f backend/Dockerfile -t arcus-bff .
docker build -f docker/itop-prod/Dockerfile -t arcus-itop .
docker build -t arcus-web frontend
```

## Uninstalling

Data and backups are **kept** unless you explicitly ask for them to go
(INS-10). `deploy/uninstall.sh` (run from the repository folder):

```bash
bash deploy/uninstall.sh --env-file docker/prod.env                 # containers and networks only
bash deploy/uninstall.sh --env-file docker/prod.env --remove-data   # + the volumes: every record
bash deploy/uninstall.sh --env-file docker/prod.env --remove-data --remove-backups   # + BACKUP_DIR, BACKUP_ARCHIVE_DIR
```

- **Default:** `docker compose down`. The named volumes (`db-data`,
  `itop-conf`, `itop-data`, `itop-env`, `itop-log`) and the backup folders
  stay. Reinstalling with the same `prod.env` / `itop.env` and `up -d`
  brings back everything as it was (no `itop-setup` install run: iTop is
  already installed in its volumes).
- **`--remove-data`** deletes the volumes (`down -v`) after you type the
  install name (the compose project, `arcus` unless `--project`/
  `COMPOSE_PROJECT_NAME` says otherwise). Any other answer removes nothing.
  Backups stay: a later install can restore them.
- **`--remove-backups`** is accepted only together with `--remove-data` and
  then also deletes `BACKUP_DIR` and `BACKUP_ARCHIVE_DIR` (read from the
  env file). Copies outside the server (S3, the customer's backup system)
  are never touched; contract-end deletion is `docs/operations/contract-end.md`.
- The env files (`docker/prod.env`, `docker/itop.env`) are not deleted;
  keep them with the backups, a restore needs them.

Tested by `deploy/test-uninstall-reinstall.sh` (throwaway compose project:
marker row survives the default uninstall and reinstall; `--remove-data`
leaves an empty database and the backups; wrong name refused).

### Security checks before a release

The AWS pipeline runs these on every release (`deploy/aws/README.md`,
"Security in the pipeline"); on another server, run them before starting new
images. Policy, thresholds and accepting a risk: `security/README.md`.

```bash
bash security/scan-source.sh                    # secrets, dependencies, IaC, static analysis
bash security/scan-image.sh arcus-bff arcus-bff # per image: report, SBOM, gate
bash security/scan-image.sh arcus-web arcus-web
bash security/scan-image.sh arcus-itop arcus-itop
bash security/sbom-source.sh                    # backend and frontend SBOMs
```

Each exits non-zero on a critical or high finding that is not accepted, and
writes its reports and CycloneDX SBOMs to `security-reports/`; keep them with
the release. The images install their base image's OS security fixes when
built; to rebuild the iTop image for newer ones while iTop is unchanged,
change the date in `docker/itop-prod/base-refresh`.

Images pushed to a registry can be signed and checked with your own cosign
key: `security/sign-image.sh <key> <image:tag>...` after pushing, and
`security/verify-image.sh <key.pub> <image:tag>...` before `up`.

## Trying it on a workstation

`docker/docker-compose.prod.localtest.yml` adds a Mailpit test mailbox that
iTop and the BFF send to. Use a project name and ports of its own so it does
not meet the development stack (`:8080`, `:4000`, `:5173`):

```bash
docker compose -p arcus-try -f docker/docker-compose.prod.yml -f docker/docker-compose.prod.localtest.yml --env-file docker/prod.local.env up -d --build
```

with, in the test `prod.env`: `WEB_PORT=8098`, `COOKIE_SECURE=false`,
`CORS_ORIGINS` / `APP_BASE_URL` `http://127.0.0.1:8098`, `SMTP_HOST=mailpit`,
`SMTP_PORT=1025`, `SMTP_REQUIRE_TLS=false`; in the test `itop.env`:
`ITOP_SMTP_HOST=mailpit`, `ITOP_SMTP_PORT=1025`, `ITOP_SMTP_ENCRYPTION=none`.
The inbox is on `http://127.0.0.1:8026`. `down -v` removes everything.

## Production settings checklist

Every BFF setting is read in `backend/src/config/env.ts`; the development
defaults are in `backend/.env.example`. In production, set these in
`docker/prod.env`; iTop's in `docker/itop.env`.

### Must change from the development defaults

- [ ] **HTTPS everywhere the browser goes.** Terminate TLS in front of `web`,
      redirect HTTP to HTTPS.
- [ ] **`COOKIE_SECURE=true`.** The session cookie is then sent only over
      HTTPS. Leave it `false` only for a plain-HTTP test on localhost.
- [ ] **`TRUST_PROXY`** (the compose file sets `2`): the BFF is always behind
      nginx and your TLS proxy, so it trusts exactly those two hops and reads
      the client address the TLS proxy saw from `X-Forwarded-For`. Client
      addresses rate-limit sign-ins and password-reset requests. With a
      different chain set it in `prod.env`: the number of proxies in front of
      the BFF, or their addresses/CIDRs (`10.0.0.0/8,172.16.0.0/12`). `true`
      trusts every hop and takes the left-most address, which the client
      chooses unless your TLS proxy **replaces** `X-Forwarded-For` (nginx:
      `proxy_set_header X-Forwarded-For $remote_addr;`); avoid it. The TLS
      proxy should also set `X-Forwarded-Proto https`.
- [ ] **`SESSION_STORE=mysql`** with:
  - `SESSION_SECRET`: at least 32 characters, `openssl rand -base64 48`. It
    encrypts each session (which carries the user's iTop password). Keep it
    out of the database's reach and out of git; changing it signs everyone
    out.
  - `SESSION_DB_HOST` (`db`, the bundled MySQL), `SESSION_DB_PORT` (3306),
    `SESSION_DB_USER`, `SESSION_DB_PASSWORD`, `SESSION_DB_NAME` (default
    `arcus_bff`). A database of its own, **not iTop's**; the bundled MySQL
    creates it and its user on first start (with an existing MySQL, create
    them first, see above). The BFF creates its tables (`bff_sessions`,
    `bff_password_resets`, `bff_mfa`, `bff_mfa_recovery`,
    `bff_sign_in_audit`) on start and refuses to start if the database
    cannot be reached.
  - `memory` would sign everyone out on every restart and allows only one BFF
    instance.
- [ ] **`APP_BASE_URL`**: the public address of the app, e.g.
      `https://helpdesk.example.com` (no trailing slash). Password-reset links
      and links in notification emails point here, never at iTop. Required
      once `SMTP_HOST` is set.
- [ ] **`CORS_ORIGINS`**: the same public origin
      (`https://helpdesk.example.com`), comma-separated if there are several.
      Writes (anything but GET/HEAD) carrying any other `Origin` are refused.
      Do not use `*` in production.
- [ ] **`ITOP_BASE_URL`**: `http://itop`, the iTop service on the internal
      network (no trailing slash; the BFF adds `/webservices/rest.php`).
- [ ] **`ITOP_TIMEZONE`**: `UTC` for a new install (the templates' default
      since ARC-16). `itop-setup` writes it into iTop's `config-itop.php`;
      iTop stores datetimes as local text in that zone, and the BFF converts
      them with the same value. Choose it before the first install; changing
      it later shifts every stored time. An install made before this default
      changed must set its current zone (e.g. `Europe/Paris`) explicitly
      before upgrading: `docs/operations/timezone-utc.md`.

### Sign-in: MFA, single sign-on, break-glass

Details and the Entra ID app registration IT must create:
`backend/README.md`, "Single sign-on and MFA".

- [ ] **`MFA_REQUIRED=staff`** (the default): agents and administrators
      give an authenticator code after their password.
- [ ] **A break-glass account** for when single sign-on is down: a UserLocal
      Administrator with a long random password, listed in
      `BREAK_GLASS_LOGINS`. Sign in with it once to enrol its authenticator,
      and keep the password and recovery codes somewhere safe and offline.
      Its every use is in the sign-in audit log
      (`GET /api/admin/sign-in-audit`).
- [ ] **Single sign-on** (when the Entra app registration exists):
      `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`,
      `OIDC_REDIRECT_URI` (exactly as registered), then
      `PASSWORD_SIGN_IN=portal` or `break-glass`. Note the client secret's
      expiry date: sign-in by SSO stops when it expires.
- [ ] **`ITOP_EXTERNAL_AUTH_HEADER`** for staff single sign-on. Re-run
      `itop-setup` after setting it: it turns on iTop's external login, reading
      that header. Staff accounts must then be **external** accounts (Users →
      type external, login = their Entra address). The header names a user to
      iTop with no password, so iTop must stay reachable only from the BFF
      ("Locked down" above), and your TLS proxy must strip an incoming
      `X-Arcus-Remote-User` (`proxy_set_header X-Arcus-Remote-User "";`, as
      the bundled `web` nginx does); close the emergency console (`:8089`) again as
      soon as the repair is done.

### The iTop service account (`ITOP_USER`, `ITOP_PASSWORD`)

- [ ] A dedicated iTop account (not a person's) with **Administrator** and
      **REST Services User** profiles. `itop-setup` creates it from these two
      values, and `itop-cron` runs iTop's background jobs as it. See
      `backend/README.md`, "iTop accounts the BFF needs".
- [ ] `secure_rest_services` is on by default in iTop, so without REST
      Services User every call fails (iTop code 1, the BFF answers 403;
      `/health/upstream` says `unauthorized`).
- [ ] Staff accounts get REST Services User automatically when created or
      saved from **Users** in the app.
- [ ] Use a long random password and rotate it like any service credential:
      change `ITOP_PASSWORD`, run `itop-setup` again, then
      `up -d bff itop itop-cron`.

### Mail

Two different senders; configure both.

- [ ] **The BFF** (password resets), in `prod.env`. Off until `SMTP_HOST` is set.
  - `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS, 465 implicit TLS),
    `SMTP_SECURE` (defaults from the port), `SMTP_USER`, `SMTP_PASSWORD`.
  - `SMTP_REQUIRE_TLS` stays at its default `true`; `false` is only for a
    local test mailbox.
  - `MAIL_FROM`: `"Label <address>"`, required with `SMTP_HOST`.
  - `PASSWORD_RESET_MINUTES` (default 30, 5–1440).
- [ ] **`NOTIFICATION_FROM`**: the sender written on notification rules made
      in the app (`"Label <address>"`; defaults to `MAIL_FROM`).
- [ ] **iTop** (ticket notifications), in `itop.env`, applied by `itop-setup`:
      `ITOP_SMTP_HOST`, `ITOP_SMTP_PORT`, `ITOP_SMTP_ENCRYPTION` (`tls`,
      `ssl`, `none`), `ITOP_SMTP_USER`, `ITOP_SMTP_PASSWORD`,
      `ITOP_MAIL_FROM_ADDRESS`, `ITOP_MAIL_FROM_LABEL`. Emails are queued and
      sent by `itop-cron` within a minute. Providers that require OAuth
      (`email_transport = SMTP_OAuth`) need a hand edit, see
      "Changing iTop's configuration by hand".

### Optional, with sensible defaults

| Setting | Default | Notes |
| --- | --- | --- |
| `ITOP_REST_VERSION` | `1.4` | Keep 1.4: pagination needs it. |
| `ITOP_TIMEOUT_MS` | `30000` | Per iTop call (1000–600000). nginx waits 120 s. |
| `ITOP_RETRIES` | `2` | Retries for transient upstream failures (0–10). |
| `ITOP_DEFAULT_COMMENT` | `via intertec-backend` | Tracking comment on writes, seen in iTop's history. |
| `ITOP_DEFAULT_ORG_ID` | resolved | Organisation for new records when the UI does not ask. Blank: the service account's organisation, else the only one; refuses to guess among several. |
| `LOOKUP_CACHE_TTL` | `60` | Seconds to cache picker lists; 0 disables. |
| `LOG_LEVEL` | `info` | Logs go to stdout as JSON (`docker compose logs`). Passwords and cookies are redacted. |
| `AUTH_REQUIRED` | `true` | **Never `false` in production.** |
| `SESSION_IDLE_MINUTES` | `60` | 5–1440. |
| `SESSION_MAX_HOURS` | `12` | 1–720. |
| `HOST`, `PORT` | `0.0.0.0`, `4000` | Fixed by the image and compose file. |
| `CMDB_SCHEMA_PATH`, `CMDB_NAVIGATION_PATH`, `CMDB_DASHBOARDS_PATH` | `/app/cmdb-schema/…` | Set by the image. Override only to mount a newer schema without rebuilding. |
| `BACKUP_DIR` (prod.env) | `../backups` | Host folder for backups, relative to `docker/`. |
| `BACKUP_TIME`, `BACKUP_RETENTION_DAYS` (itop.env; older name `BACKUP_KEEP_DAYS`) | `02:00`, `35` | Daily backup time (container clock) and retention. |
| `BACKUP_MONTHLY_RETENTION_MONTHS` (itop.env), `BACKUP_ARCHIVE_DIR` (prod.env) | `12`, `../backups-archive` | Monthly copies (first backup of each month) and where they, and shipped binlogs, are kept. |
| `BINLOG_SHIPPING`, `BINLOG_SHIP_INTERVAL_MINUTES`, `BINLOG_RETENTION_DAYS` (itop.env) | `off`, `5`, `7` | Point-in-time restore (`docs/operations/disaster-recovery.md`, section 8). |
| `MYSQL_SERVER_ID`, `MYSQL_BINLOG_EXPIRE_SECONDS` (prod.env) | `1`, `691200` (8 days) | Bundled MySQL's binary log. |
| `ITOP_APP_ROOT_URL` (itop.env) | `http://localhost:8089/` | iTop's own address; only the emergency console uses it. |
| `MYSQL_IMAGE` (prod.env) | `mysql:8.4.13` | The bundled MySQL and the backup job. |

Frontend values are compiled into the bundle, so they are build arguments
(set in `docker/prod.env`, applied on `--build`): `VITE_APP_NAME`,
`VITE_PLATFORM_NAME`, `VITE_DEFAULT_LOCALE`. `VITE_BFF_URL` is `/api` (same
origin) and `VITE_API_MODE` is `live`; do not change them for this layout.
The product's name is better set at run time (next section).

### The product's name

The same images run under any product name: the names are read when the
containers start, from `docker/prod.env`, not compiled in. Unset, everything
says Intertec Servicedesk, as it always has. Change them, then
`docker compose ... up -d` (no rebuild). No quotes or backslashes in them.

| Setting | Read by | Default | What it names |
| --- | --- | --- | --- |
| `APP_NAME` | web, BFF | `Intertec` (or `VITE_APP_NAME`) | The wordmark, the tab title, the landing page, the top of every email. |
| `PLATFORM_NAME` | web, BFF | `Servicedesk` (or `VITE_PLATFORM_NAME`) | The line under the wordmark, in emails too; empty for none. |
| `BRAND_MARK` | web, BFF | `intertec` | The built-in logo (in emails too) and favicon: `intertec` or `iraops`. |
| `COMPANY_NAME` | web, BFF | `Intertec` | The company that issues licences: the agreements, the licence page and its messages. |
| `PRODUCT_NAME` | BFF | `Arcus` | The product in the licence agreement and terms of service. |
| `PUBLIC_NAME` | BFF | `Servicedesk` | What messages call the system of record. |
| `MFA_ISSUER` | BFF | `<PRODUCT_NAME> Helpdesk` | The label in people's authenticator apps. Changing it later leaves the label of codes already set up as it was. |

IRAOPS sets `APP_NAME=IRAOPS`, `PLATFORM_NAME=` (empty), `COMPANY_NAME=IRAOPS`,
`BRAND_MARK=iraops`, `PRODUCT_NAME=IRAOPS`, `PUBLIC_NAME=IRAOPS`,
`MFA_ISSUER=IRAOPS`. A tenant's own branding (multi-customer mode) still
replaces the name and logo on its own address.

### Licensing (`LICENSING`)

Arcus checks a licence signed by Intertec (backend/README.md, "Licensing").
One setting turns it on, in steps, so nobody is locked out:

| `LICENSING` | Behaviour |
| --- | --- |
| `off` (default) | The licence module is not loaded. Nothing is checked or blocked; no licence routes. |
| `warn` | Every licence is checked and recorded, banners show, but nothing is blocked. What would have been refused is recorded once a day as a `would_refuse` licence event. |
| `enforce` | Read-only mode when a licence has ended past its grace or is not valid; edition gating (modules, platform routes and record classes the edition lacks answer 403 and leave the menus); limits (agents, agent sessions, CIs, AI actions, storage: new use pauses past the limit plus 10%). |

**Production stays at `off`** until every tenant, Intertec's own included,
has a licence installed. Then `warn` for about two weeks, reading the
licence events, then `enforce` with Commercial's agreement, through the
pipeline and its manual approval. Setting `warn` again blocks nothing.
A newly deployed customer installation starts at `enforce`.

The step-by-step for Intertec's own production is in `docs/licensing-go-live.md`.

| Setting | Default | Notes |
| --- | --- | --- |
| `LICENSING` | `off` | `off`, `warn` or `enforce`. In SSM with the other settings. |
| `LICENCE_SIGNER` | unset on the production image | The operator Licences page signs licences only when set: `kms`, with `LICENCE_KMS_KID`. The server may sign only after Terraform runs with `licence_server_signs = true` (off by default). Unset: the page lists and revokes, and the CLI issues. |
| `LICENCE_KEY_VAULT_KEY`, `LICENCE_KEY_VAULT_KID` | unset | With `LICENCE_SIGNER=keyvault`: sign in Azure Key Vault with the server's managed identity. The key's full address with its version, and the kid of its public key in `sdk/public-keys.ts` (`servicedesk-2026-1`). A new key version needs a new kid and a release first. |
| `LICENCE_CLUSTER_ID` | unset | Deployed in Kubernetes: the namespace UID, part of the licence binding. |
| `LICENCE_ACTIVATION_URL` | unset | Deployed, online: Intertec's activation address (https). Unset: activation requests are files. |
| `LICENCE_REVOCATION_URL` | unset | Deployed, online: Intertec's signed revocation list (https), fetched at start and daily. |
| `ARCUS_RELEASE_DATE` | the build day, set by the pipeline | This release's date (YYYY-MM-DD), baked into the image. Perpetual licences refuse releases dated after their maintenance ends. Empty: no check. |
| `LICENCE_INSTALLATION_KIND` | `production` on the production image | `production`, `nonprod` or `standby`. A non-production licence is refused on a `production` installation. |
| `LICENCE_ACTIVATION_SERVICE` | `off` | **Intertec's platform server only.** `on` answers installations' online activation (`POST /api/licence/activate`) for the orders in `LICENCE_ACTIVATION_ORDERS`, and enforces each order's installation count (LIC-08). Needs `LICENCE_SIGNER`. |
| `LICENCE_ACTIVATION_ORDERS` | `.licence-dev/activation-orders.json` | The orders waiting for activation (JSON, kept by the licence desk; read on every request, no restart). |

The licence tables (`bff_installation`, `bff_licences`,
`bff_licence_state`, `bff_licence_events`, `bff_usage_daily`, `bff_licence_rebind`) are created in the BFF database
on first start with `LICENSING` on; the installation's private report key
is sealed with `SESSION_SECRET`. With `TENANCY=on` each tenant has its own
licence, installed by a platform operator (`PLATFORM_LOGINS`); otherwise
the installation has one, installed by an administrator. Without one, a
deployed installation runs a 30-day evaluation from its first start.

### Tracing (`TRACING`)

Off by default. `TRACING=on` sends OpenTelemetry spans (one per API request,
one per engine call) to a collector at `OTEL_EXPORTER_OTLP_ENDPOINT`; every
answer then carries `x-trace-id`. No personal data is put on spans. All
settings, the collector and the dashboard: `docs/operations/tracing.md`.

### Network and host

The full port, DNS and certificate matrix for a customer installation is in
`docs/delivery/deployed/DEP-01-02-infrastructure-readiness.md` (section C).

- [ ] Only the TLS proxy is reachable from users; `web` binds to `127.0.0.1`
      by default (`WEB_BIND`). The BFF, iTop and MySQL are never published.
- [ ] The server can reach the SMTP server (iTop and the BFF both send).
- [ ] Uploads: attachments up to 32 MB and imports up to 10 MB pass through
      nginx (`client_max_body_size 33m`); raise the TLS proxy's limit to
      match.
- [ ] `BACKUP_DIR` is copied off the server every day.

## After the first start

1. `docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env ps`:
   everything `healthy`.
2. Open the public address, sign in as the administrator, open the dashboard.
3. With mail on, use "Forgot password?" once and check the link points at
   `APP_BASE_URL`.
4. Enter the starting data (step 6) and create the remaining accounts from
   **Users**; nobody needs iTop's console.
5. Take a backup (`run --rm backup backup`) and copy it off the server.
