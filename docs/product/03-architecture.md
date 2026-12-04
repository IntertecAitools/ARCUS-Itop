# Arcus ITSM — Architecture

**Audience:** management and customers (At a glance); engineers and architects (everything after it) · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **Three layers, one owner of the data.** People use the Arcus ITSM web app. The app talks only to our own server layer, the **BFF** ("backend for frontend"). The BFF talks to **iTop**, an established open-source ITSM engine that stores every ticket, configuration item, contact and contract in a MySQL database. Users never see or sign in to iTop; it is the hidden system of record.
- **Why build it this way.** iTop gives us a proven, audited data model and workflow engine (tickets, CMDB, SLAs, approvals). The BFF gives us a modern, fast, branded experience, our own rules (dispatch, change governance, AI help), and a place to add what iTop lacks — without ever changing iTop's code.
- **Every action runs as the real person.** When an agent edits a ticket, the BFF calls iTop with that agent's own account, so iTop's permissions apply and its history shows who did what.
- **Security in layers.** Sign-in (password, Microsoft single sign-on, authenticator-app MFA), sessions held server-side, an allow-list of web origins, strict response headers, and one central place that keeps each customer's data separate when several customers share a platform.
- **Two live installations, one code base.** *Intertec production* runs on AWS (us-east-1) behind CloudFront. *IRAOPS* runs the same images on Azure UAE North behind Azure Front Door, with its own data, secrets and backups. Product names and branding are settings, not code.
- **Controlled releases.** Every change is built, tested and security-scanned once, then each installation deploys it only after a person approves. A failed deploy rolls itself back.
- **Sized from measurements.** With 50,000 tickets and 10,000 CIs loaded, lists and records answer in 0.1–0.45 s and the dashboard in 1–2.5 s. One 4-vCPU / 8 GB server is the recommendation for about 500 users.
- **Licensing built in.** Editions (Essentials, Professional, Enterprise), seat and usage limits, and a read-only mode are enforced by the BFF when licensing is switched on; licences are signed with a key held in AWS KMS.

## Contents

1. [System context](#1-system-context)
2. [Containers](#2-containers)
3. [The request path](#3-the-request-path)
4. [Inside the BFF](#4-inside-the-bff)
5. [Inside the frontend](#5-inside-the-frontend)
6. [Cross-cutting concerns](#6-cross-cutting-concerns)
7. [Deployment topologies](#7-deployment-topologies)
8. [Performance and scaling](#8-performance-and-scaling)
9. [Architecture decision log](#9-architecture-decision-log)
10. [Status of architecture-level capabilities](#10-status-of-architecture-level-capabilities)
11. [Related documents](#related-documents)

---

## 1. System context

Who uses the system and which outside systems it talks to (C4 level 1).

```mermaid
flowchart TB
  subgraph People
    agent["Service desk staff<br/>(agents, managers, administrators)"]
    requester["End users<br/>(self-service portal)"]
    operator["Platform operator<br/>(tenants, licence desk)"]
  end

  arcus["Arcus ITSM<br/>web app + BFF + iTop + MySQL"]

  subgraph External["External systems"]
    idp["Identity provider<br/>OIDC, e.g. Microsoft Entra ID"]
    m365["Microsoft 365<br/>IMAP mailbox + SMTP"]
    ai["Claude<br/>Anthropic API or Amazon Bedrock"]
    kms["AWS KMS<br/>licence signing key"]
    lic["Intertec licence service<br/>activation + revocation list (optional)"]
  end

  agent -->|HTTPS| arcus
  requester -->|HTTPS| arcus
  operator -->|HTTPS| arcus
  arcus -->|"OIDC code flow + PKCE"| idp
  arcus -->|"IMAP (OAuth) in, SMTP out"| m365
  arcus -->|"HTTPS, RCA draft"| ai
  arcus -->|"kms:Sign"| kms
  arcus -.->|"HTTPS, when configured"| lic
```

Every integration is described in [12-integrations.md](12-integrations.md).

## 2. Containers

The deployable parts (C4 level 2). Each installation runs all of them on one host with Docker Compose (`docker/docker-compose.prod.yml`).

```mermaid
flowchart LR
  browser["Browser<br/>React 19 SPA"]

  subgraph Host["One server (Docker Compose)"]
    direction LR
    web["web<br/>nginx: static app + /api proxy<br/>port 8088"]
    bff["bff<br/>Node.js + Fastify (TypeScript)<br/>port 4000"]
    itop["itop<br/>Apache + PHP 8.4, iTop 3.4<br/>webservices/rest.php"]
    cron["itop-cron<br/>iTop background jobs"]
    db[("db<br/>MySQL 8.4<br/>itop + arcus_bff")]
    backup["backup<br/>nightly dumps + files"]
  end

  browser -->|"HTTPS via CDN"| web
  web -->|"/api/* HTTP"| bff
  bff -->|"form POST, JSON"| itop
  bff -->|"mysql2 (BFF tables)"| db
  itop --> db
  cron --> db
  backup --> db
```

| Container | Image | What it does | Source |
|---|---|---|---|
| `web` | `arcus-web` | Serves the built SPA, proxies `/api/` to the BFF (120 s; 300 s for export/import), adds the page security headers (CSP, frame denial), answers `/config.js` with the installation's names at start-up, strips any incoming `X-Arcus-Remote-User` header | `frontend/Dockerfile`, `frontend/nginx/default.conf.template` |
| `bff` | `arcus-bff` | The only API the browser uses: sign-in, sessions, authorisation, tenancy, licensing, business rules, translation to and from iTop | `backend/` |
| `itop` | `arcus-itop` | iTop 3.4 with our extensions compiled in; reachable only on the internal `itop` network | `docker/itop-prod/`, `itop-extensions/` |
| `itop-cron` | `arcus-itop` | Runs iTop's `cron.php` in a loop: SLA stopwatches, escalations, queued email, approval timeouts | `docker/itop-prod/itop-cron.sh` |
| `db` | `mysql:8.4.13` | iTop's database and the BFF's `arcus_bff` database (compose profile `bundled-db`; an existing MySQL can be used instead) | `docker/mysql-init/01-databases.sh` |
| `backup` | `mysql:8.4.13` | Nightly dump of both databases plus iTop's `conf/`, `data/`, `env-production/` | `docker/backup/` |

Networks: `front` (web ↔ bff, with outbound access), `itop` (internal only: bff, itop, cron, db, backup) and `egress` (iTop and backup outbound, e.g. iTop's SMTP). iTop has no published port in production; administrators reach it only through the emergency path in [docs/deployment.md, "Emergency access to iTop"](../deployment.md#emergency-access-to-itop).

## 3. The request path

A signed-in agent opens an incident. The same path serves every screen.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (SPA)
  participant N as nginx (web)
  participant F as BFF (Fastify)
  participant S as Session store (MySQL arcus_bff)
  participant T as TenantScopedClient
  participant I as iTop rest.php
  participant M as MySQL (itop)

  B->>N: GET /api/incidents/42 (cookie intertec_sid)
  N->>F: proxy /api/* (X-Forwarded-For, Host)
  F->>F: CORS hook, request id
  F->>S: look up hashed session id
  S-->>F: sealed caller (decrypted in memory)
  F->>F: resolve tenant from host + user
  F->>F: guard: signed in? staff? admin path? origin on writes?
  F->>F: licence gates (feature, read-only, limits) when LICENSING is on
  F->>F: zod-validate params, call IncidentsService
  F->>T: core/get Incident key 42
  T->>T: rewrite key as OQL limited to tenant orgs
  T->>I: POST form: version, auth_user/auth_pwd of the agent, json_data
  I->>M: SQL (iTop ORM, user's profiles applied)
  M-->>I: rows
  I-->>T: HTTP 200 {code: 0, objects: {...}}
  T-->>F: normalised rows
  F->>F: map to DTO (no iTop codes), convert datetimes to ISO instants
  F-->>N: 200 JSON, Cache-Control no-store, strict headers
  N-->>B: 200 JSON
  B->>B: TanStack Query caches 30 s, renders
```

Points worth knowing:

- iTop answers almost everything with HTTP 200 and puts the outcome in a `code` field. The BFF turns that into real HTTP statuses (`backend/src/itop/codes.ts`, `backend/src/itop/client.ts`, `resultToAppError`).
- Reads (`core/get`, `core/get_related`, `core/check_credentials`, `list_operations`) are retried up to `ITOP_RETRIES` (default 2) on transport faults with exponential back-off; writes are never retried, because iTop may already have committed them.
- Every call has a timeout (`ITOP_TIMEOUT_MS`, default 30 s; export, import and synchro scripts 300 s).
- iTop cannot sort or report totals cleanly over REST; the BFF counts, pages from the end for "newest first" views, and sorts up to 2,000 rows in memory ([backend/README.md, "What this layer is actually for"](../../backend/README.md#what-this-layer-is-actually-for)).

## 4. Inside the BFF

### 4.1 Layout

| Folder | Role | Key files |
|---|---|---|
| `backend/src/index.ts`, `app.ts` | Process start, Fastify set-up, hook and route registration, error handler | `app.ts` (`buildApp`) |
| `backend/src/config/` | **The only place that reads environment variables** (`env.ts`), and the backend **module registry** (`modules.ts`) | `env.ts`, `modules.ts` |
| `backend/src/core/` | Framework-level concerns: request context, errors, CORS, security headers, validation helpers, rate limiter, public wording | `request-context.ts`, `errors.ts`, `cors.ts`, `security-headers.ts`, `validate.ts`, `rate-limiter.ts`, `public-text.ts` |
| `backend/src/itop/` | The iTop REST client and iTop-specific helpers: result codes, normalisation, safe OQL building | `client.ts`, `codes.ts`, `normalize.ts`, `oql.ts` |
| `backend/src/schema/` | Loads the extracted iTop data model (`cmdb-schema/cmdb-schema.json`) at boot, applies corrections, answers "which fields, which states, which transitions" | `load.ts` |
| `backend/src/platform/` | Always-on infrastructure that every module builds on: auth and sessions, tenancy, licensing, generic objects, lookups, history, transfer (export/import), saved queries, dashboards, navigation, portal, approvals, inbox, admin (users, notifications, audit), health, meta | one folder per area |
| `backend/src/modules/` | Business modules, one folder per domain, each with `*.routes.ts`, `*.service.ts`, `*.schemas.ts`, `*.types.ts`, `index.ts` | 15 registered modules plus `attachments` (registered by `app.ts`) |
| `backend/src/shared/` | Helpers shared by several modules: iTop time conversion, ticket mapping, write validation, stimulus rights, relations (impact graph), the small document store | `itop-time.ts`, `doc-store.ts`, `relations.service.ts` |
| `backend/src/cli/` | Operator commands run inside the container: tenants, licences, approvals set-up | `tenants.ts`, `licence.ts`, `approvals-setup.ts` |

### 4.2 Services wiring (`backend/src/services.ts`)

`buildServices(config)` builds every service once, at start-up, and hands the result to the routes. It is plain dependency injection: tests pass in stand-ins for the iTop client, the stores, the mailer, the mail source and the AI model.

```mermaid
flowchart TB
  cfg["Config (config/env.ts)"] --> build["buildServices()"]
  build --> schema["CmdbSchema<br/>(cmdb-schema.json)"]
  build --> raw["ItopClient<br/>(rest.php + scripts)"]
  raw --> scoped["TenantScopedClient<br/>every iTop call passes here"]
  build --> stores{"SESSION_STORE"}
  stores -->|memory| mem["Memory stores<br/>(one instance, lost on restart)"]
  stores -->|mysql| pool["mysql2 pool (10 conns)<br/>arcus_bff tables"]
  scoped --> objects["ObjectsService<br/>generic CRUD, stimuli, links"]
  objects -.->|"create listeners"| dispatch["DispatchService<br/>assignment rules"]
  objects -.->|"create listeners"| knowledge["KnowledgeService<br/>drafts for FAQs"]
  objects -.->|"transition guards"| changes["ChangesService<br/>plan, risk, CAB gates"]
  scoped --> modules["Module services<br/>incidents, problems, SLA, ..."]
  pool --> modules
  build --> lic["LicenceService<br/>(LICENSING warn or enforce)"]
```

Three wiring patterns matter:

- **One iTop client for everyone.** `services.ts` wraps the raw `ItopClient` in `TenantScopedClient` and gives only the wrapped client to services, so no service can bypass tenancy (`backend/src/platform/tenancy/scoped-client.ts`).
- **Listeners and guards on generic writes.** Rules that must apply however a record is changed are attached to `ObjectsService`: new tickets meet the assignment rules (`dispatch.route`), new FAQs and known errors start as drafts (`knowledge.onCreate`), and every change transition meets the plan, risk and CAB rules (`changes.guardTransition`). A change made from the generic record screen therefore obeys the same rules as one made from the change screen.
- **Memory or MySQL for the BFF's own data.** Each store (sessions, MFA, preferences, tenants, rules, drafts, worklogs, licences...) has a memory implementation and a MySQL implementation; `SESSION_STORE=mysql` selects MySQL for all of them, sharing one pool. See [04-database.md](04-database.md#3-the-bffs-own-tables).

### 4.3 Module registry

`backend/src/config/modules.ts` lists the business modules; `app.ts` registers them in a loop and never names one. The rule (also in the frontend): **a module is registered only once it is built**, so `GET /api/meta/modules` is an honest list of what the product does. Each module names the licence feature that unlocks it.

| Module id | Base path | Licence feature | Purpose |
|---|---|---|---|
| `auto-close` | `/api/admin/auto-close` | `service_desk` | Resolved incidents and requests close by themselves after a delay, with a reminder first |
| `business-hours` | `/api/admin/business-hours` | `service_levels` | Coverage windows, holiday calendars, which window each contracted service uses |
| `service-levels` | `/api/admin/service-levels` | `service_levels` | SLTs (TTO/TTR targets), SLAs, customer contracts and their services |
| `changes` | `/api/changes` | `change` | Plans, CAB decisions, change calendar, blackout windows, risk questionnaire, post-implementation reviews |
| `dashboard` | `/api/dashboard` | `service_desk` | KPIs, trends and queues for the agent home screen |
| `data-import` | `/api/admin/data-import` | `import_export` | Import wizard (CSV/Excel, previewed) and iTop Data Synchro sources |
| `directory` | `/api/directory` | `service_desk` | Organisations, people and teams |
| `dispatch` | `/api/dispatch` | `service_desk` | Team queues, "Take it", assignment rules |
| `incidents` | `/api/incidents` | `service_desk` | Incidents, major incidents, parent/child, stakeholder updates |
| `knowledge` | `/api/knowledge` | `knowledge` | Article workflow (draft, review, publish, retire) and feedback |
| `mail-intake` | `/api/admin/mail-intake` | `service_desk` | Email to ticket from the support mailbox |
| `problems` | `/api/problems` | `problem` | Root-cause analysis, evidence, AI draft, known errors, trends |
| `request-forms` | `/api/request-forms` | `approvals_forms` | Extra questions per catalogue item |
| `sla` | `/api/sla` | `service_levels` | Open tickets by SLA state |
| `ticket-handling` | `/api/ticket-handling` | `service_desk` | Priority override, duplicates, cancel, worklogs, form drafts |

`assertNoDuplicatePaths()` fails the start if two modules claim one base path. The full route list is in [05-api.md](05-api.md).

### 4.4 The request pipeline

Fastify hooks, in the order they run for an `/api` request (`backend/src/app.ts`):

| Stage | Hook | What it does | Source |
|---|---|---|---|
| 1 | `onRequest` | CORS: echoes an allow-listed `Origin` with credentials; answers `OPTIONS` | `core/cors.ts` |
| 2 | `onRequest` | Sign-in guard: reads the `intertec_sid` cookie, loads the session, resolves the tenant, binds caller and tenant to the request (AsyncLocalStorage), refuses unauthenticated, portal-to-staff, non-admin-to-`/api/admin/`, and cross-origin writes | `platform/auth/auth.routes.ts` |
| 3 | `onRequest` + `preHandler` | Licence feature gate (edition), read-only guard, usage limits — only when `LICENSING` is `warn` or `enforce` | `platform/licensing/licence.guard.ts`, `usage.guard.ts` |
| 4 | handler | zod validation (`core/validate.ts`), then the module service | `modules/*`, `platform/*` |
| 5 | `onSend` | Security headers on every response: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `CSP: default-src 'none'; sandbox`, `Cache-Control: no-store` unless set | `core/security-headers.ts` |
| 6 | `onResponse` | Break-glass sessions: every request written to the sign-in audit log; licence usage counted | `auth.routes.ts`, `usage.guard.ts` |
| — | error handler | Maps `AppError` to status and the `{ error: { code, message } }` envelope; hides internals on 5xx | `app.ts` |

The guard decides on the **registered route** (`request.routeOptions.url`), never the raw URL, so percent-encoded paths cannot slip past the `/api/admin/` check.

## 5. Inside the frontend

| Part | Where | Notes |
|---|---|---|
| Stack | `frontend/package.json` | React 19, TypeScript, Vite, React Router 7, TanStack Query 5 and Table 8, react-hook-form + zod, zustand, i18next, Tailwind CSS 4, Recharts, lucide icons, jsPDF |
| Features | `frontend/src/features/<feature>/` | 35 feature folders (incidents, changes, problems, portal, licensing, tenant-admin, ...). Each has `api/` (query hooks), `components/`, `pages/`, `types.ts` (mirrors the BFF DTOs) and `index.ts` (public API) |
| Module registry | `frontend/src/config/modules.ts` | Single source for the sidebar, the route table and the Ctrl-K palette; entries carry the licence feature so gated modules disappear. Same "only once built" rule as the BFF |
| API client | `frontend/src/lib/api-client/client.ts` | `fetch` with `credentials: "include"`, JSON in and out, a separate binary path for uploads and downloads, `ApiError` built from the BFF's `{ error: { code, message, details } }`, a session-expired event on any 401 outside `/auth/` |
| Server state | `frontend/src/lib/query/queryClient.ts` | TanStack Query: `staleTime` 30 s, `gcTime` 5 min, refetch on focus, no retry on 4xx, no mutation retry |
| Client state | `frontend/src/stores/` | zustand: session and UI state |
| Mocks | `frontend/src/mocks/` | MSW handlers for every BFF area, so a screen can be built without the BFF or iTop (`VITE_API_MODE=mock`; the default is `live`) |
| Languages | `frontend/src/lib/i18n/locales/` | English and Arabic (right-to-left); the choice is stored by the BFF (`PUT /api/auth/language`) |
| Names and branding | `frontend/src/config/env.ts`, `/config.js` | One build runs under any name: nginx answers `/config.js` from `APP_NAME`, `PLATFORM_NAME`, `COMPANY_NAME`, `BRAND_MARK`; per-tenant logo and accent colour come from `GET /api/branding` |

The non-negotiable rule: **no iTop concepts in the frontend** — no OQL, no `org_id`, no iTop status codes. The BFF translates, and `frontend/src/lib/api-client/architecture.test.ts` guards the boundary.

## 6. Cross-cutting concerns

### 6.1 Request context and caller identity

`backend/src/core/request-context.ts` keeps, per request, the **caller** and the **tenant** in Node's `AsyncLocalStorage`. Any code, however deep, reads them with `currentCaller()` and `currentTenant()`.

| Caller kind | Who | How their iTop calls are made |
|---|---|---|
| `staff`, password sign-in | Agents, managers, administrators | With their own iTop login and password (`auth_user`/`auth_pwd`), held only in the server-side session. iTop applies their profiles and records their name in history |
| `staff`, single sign-on | Same, signed in through the IdP | No password exists; calls carry the login in the header named by `ITOP_EXTERNAL_AUTH_HEADER`, which iTop's "external" login trusts. nginx strips that header from browser requests |
| `portal` | End users | iTop's REST API refuses portal users, so the self-service API (`/api/portal/*`) runs as the BFF's service account (`runAsServiceAccount`) and is itself the access control: it scopes every read and write to the caller's own requests and organisation |
| service account | Background jobs (mail intake, auto-close), sign-in look-ups | `ITOP_USER`, which needs the Administrator and REST Services User profiles |

With `AUTH_REQUIRED=true` (the default), the iTop client refuses to fall back to the service account for an unmarked call with no staff caller (`credentialsFor` in `itop/client.ts`), so a routing mistake cannot hand an end user administrator rights.

### 6.2 Sessions

- Cookie `intertec_sid`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `COOKIE_SECURE=true` (`platform/auth/sign-in.flow.ts`). A new id is issued once sign-in completes (including MFA).
- Idle timeout `SESSION_IDLE_MINUTES` (default 60), absolute lifetime `SESSION_MAX_HOURS` (default 12). A sweeper removes expired sessions every 5 minutes.
- `SESSION_STORE=memory` (default) allows one BFF instance and loses sessions on restart; `SESSION_STORE=mysql` stores them in `bff_sessions`, keyed by a SHA-256 hash of the id, the content sealed with AES-256-GCM using a key derived from `SESSION_SECRET` (at least 32 characters). Production uses `mysql`.
- A sign-in waiting for its authenticator code is a "pending" session for up to 10 minutes and may reach only `/api/auth/mfa/*`.

Details of sign-in, SSO and MFA: [10-authentication-security.md](10-authentication-security.md).

### 6.3 Caching

| What | Where | Lifetime |
|---|---|---|
| iTop data model | Loaded from `cmdb-schema/cmdb-schema.json` once at start | Process lifetime (refresh with `npm run schema:pull` and a redeploy) |
| Picker look-ups | `platform/lookups/lookups.service.ts` | `LOOKUP_CACHE_TTL` seconds (default 60; 0 disables) |
| Tenant list | `platform/tenancy/tenant.store.ts` | 30 s |
| Licence status per scope | `platform/licensing/licence.service.ts` | Refreshed every 60 s |
| Service-account contact and default organisation | `shared/current-contact.ts`, `shared/default-organization.ts` | Process lifetime |
| API responses | — | Never cached: `Cache-Control: no-store` (responses are per user) |
| Browser data | TanStack Query | Fresh 30 s, kept 5 min |
| Static assets | nginx and the CDN | `/assets/*` one year, immutable (hashed file names) |

### 6.4 Error model

All errors leave the BFF as `{ "error": { "code", "message", "itopCode"?, "details"? } }` with a meaningful HTTP status (`backend/src/core/errors.ts`). iTop's own refusals keep iTop's wording, with "iTop" replaced by the product's public name (`core/public-text.ts`, `PUBLIC_NAME`); for 5xx the client gets a generic message while the full error is logged. The code list is in [05-api.md, "Errors"](05-api.md#errors).

### 6.5 Multi-tenancy

With `TENANCY=on`, one platform serves several customers ("tenants"), each owning a set of iTop organisations (`bff_tenants`, `bff_tenant_orgs`).

```mermaid
flowchart LR
  req["Request<br/>host + session"] --> resolve["TenantResolver<br/>platform/tenancy/resolve.ts"]
  resolve -->|"tenant domain or user's tenant"| bound["Tenant bound to request"]
  resolve -->|"platform operator on platform host"| unscoped["Unscoped"]
  resolve -->|"user of another tenant"| refused["Refused"]
  bound --> client["TenantScopedClient"]
  client -->|"reads: key rewritten as OQL limited to tenant orgs"| itop["iTop"]
  client -->|"writes: target must be in tenant, org and keys checked"| itop
  client -->|"impact graph: other tenants cut out"| itop
  client -->|"exports: OQL scoped, imports: only as a tenant-limited user"| itop
```

- The tenant comes from the host name (a tenant's own domain, `bff_tenant_domains`) or, on the shared address, from the signed-in user's organisation. `PLATFORM_LOGINS` are operator accounts, unscoped on the platform's own address.
- Enforcement happens in **one** place, `TenantScopedClient`; `runUnscoped()` marks the few deliberate exceptions (finding the account behind a sign-in).
- iTop's own "allowed organisations" on each user account still apply underneath, as a second line.
- Tenants keep their own BFF settings rows (`tenant_id` columns): assignment rules, change rules, documents, drafts, worklogs, licences.

[backend/README.md, "Multi-tenancy"](../../backend/README.md#multi-tenancy) has the operator commands.

### 6.6 Branding and product names

| Setting | Where | Effect |
|---|---|---|
| `PRODUCT_NAME`, `COMPANY_NAME` | BFF | Names in agreements, licence messages, the authenticator-app label (`MFA_ISSUER` default) |
| `PUBLIC_NAME` | BFF | Replaces "iTop" in any message passed to users (default "Servicedesk") |
| `APP_NAME`, `PLATFORM_NAME`, `COMPANY_NAME`, `BRAND_MARK` | `web` container | The app's name, subtitle and built-in logo, served in `/config.js` |
| Per-tenant product name, accent colour, logo | `bff_tenant_branding` | Served by `GET /api/branding` before sign-in, edited by the tenant administrator |

IRAOPS's names come from `deploy/azure/server/names.env`; the images are identical to Intertec's.

### 6.7 Licensing gates

`LICENSING=off` (the default) does not load the licence module at all. `warn` checks everything and records "would refuse" events without blocking; `enforce` blocks.

```mermaid
flowchart TB
  r["Staff request"] --> f{"Feature in edition?<br/>module feature, ROUTE_FEATURES, or the class's feature"}
  f -->|no| e1["403 LICENCE_FEATURE"]
  f -->|yes| w{"Write while licence is read-only?"}
  w -->|yes| e2["403 LICENCE_READ_ONLY"]
  w -->|no| l{"Grows a limit?<br/>CIs, AI drafts, storage"}
  l -->|"over limit + 10%"| e3["403 LICENCE_LIMIT"]
  l -->|ok| ok["Handler"]
```

Requesters (the portal) are never gated, an administrator can always export, and reads always pass. Features per edition and limits are in `backend/src/platform/licensing/editions.ts`; operations are in [backend/README.md, "Licensing"](../../backend/README.md#licensing) and [docs/licensing-go-live.md](../licensing-go-live.md).

### 6.8 Background jobs and pollers

| Job | Runs in | Interval | What it does | Failure behaviour |
|---|---|---|---|---|
| Mail intake | BFF (`modules/mail-intake`) | `MAIL_INTAKE_INTERVAL_SECONDS` (default 60) | Reads unseen mail, creates incidents or adds replies to them | Logged; a message that fails is left unread and retried, then set aside after 3 attempts |
| Auto-close | BFF (`modules/auto-close`) | `AUTO_CLOSE_CHECK_MINUTES` (default 60; 0 = never) | Closes resolved tickets past each tenant's delay, reminds callers first | Logged; next run retries |
| Scheduled reports | BFF (`modules/reports`) | `REPORT_SCHEDULES` (auto: on with SMTP), `REPORT_SCHEDULES_CHECK_MINUTES` (default 5) | Emails each tenant's due report schedules (HTML summary + CSV), claiming the slot first so it never sends twice | Recorded on the schedule (last result); next slot retries |
| Session sweeper | BFF | 5 min | Deletes expired sessions | Silent; next sweep retries |
| Licence status refresh | BFF (licensing on) | 60 s | Recomputes each scope's licence state | Logged |
| Usage snapshot | BFF (licensing on) | 1 h | Stores the day's peak usage; prunes beyond about two years | Logged |
| Revocation list | BFF (licensing on, deployed, `LICENCE_REVOCATION_URL` set) | At start and daily | Fetches the signed revocation list | Logged; the last list stays in force |
| Attachment organisation repair | BFF | Once per start | Fills in missing organisations on attachments | Logged; never blocks start |
| iTop cron | `itop-cron` container | Continuous loop | SLA thresholds, escalations, queued email, approval timeouts | Restarts itself; see [docs/deployment.md, "Background jobs (itop-cron)"](../deployment.md#background-jobs-itop-cron) |
| Backups | `backup` container | Nightly | Dumps and files | See [04-database.md](04-database.md#6-backups-and-restore) |

The BFF's in-process jobs assume **one BFF instance** per installation (see 8.3).

### 6.9 Logging and health

- Logs: pino JSON via Fastify, level `LOG_LEVEL`; cookies, authorisation headers and password fields are redacted; client-supplied request ids are ignored.
- `GET /health`: liveness, does not touch iTop. `GET /health/upstream`: readiness, proves the BFF can reach iTop and sign in (503 otherwise). The `bff` container's health check calls `/health`; the `web` container's calls its own `/healthz` and the BFF's `/health/upstream`.

## 7. Deployment topologies

### 7.1 Intertec production on AWS (us-east-1)

```mermaid
flowchart TB
  users["Users (HTTPS)"] --> cf["CloudFront<br/>TLS, /assets/* cached"]
  cf -->|"HTTP :8088, CloudFront prefix list only"| ec2

  subgraph VPC["Existing VPC, us-east-1"]
    subgraph ec2["EC2 server (default t3.large, 100 GB)<br/>no SSH: Session Manager"]
      stack["Docker Compose stack<br/>web, bff, itop, itop-cron, db, backup"]
    end
  end

  ssm["SSM Parameter Store<br/>prod-env/*, itop-env/*"] --> ec2
  ecr["ECR<br/>arcus-bff, arcus-web, arcus-itop"] --> ec2
  ec2 --> s3b["S3 backups bucket<br/>daily/, 90 days"]
  ec2 --> cw["CloudWatch Logs<br/>/arcus-servicedesk/deploy"]
  ec2 -->|"kms:Sign"| kmsl["KMS licence key"]
  dlm["DLM disk snapshots (14)"] --> ec2
  ec2 -->|egress| ext["Bedrock, Microsoft 365, updates"]
```

All resources are created by Terraform in `deploy/aws/terraform/` and named and tagged `arcus-servicedesk`; nothing else in the shared account is touched. Secrets live in SSM Parameter Store (SecureString). Operations: [deploy/aws/README.md](../../deploy/aws/README.md).

### 7.2 IRAOPS on Azure (UAE North)

```mermaid
flowchart TB
  users["Users (HTTPS)"] --> fd["Azure Front Door"]
  fd -->|"HTTP :8088, AzureFrontDoor.Backend only"| vm

  subgraph RG["Resource group iraops-prod, UAE North"]
    vm["Linux VM (default Standard_B2ms, 128 GB)<br/>same compose stack, port 22 closed"]
    kv["Key Vault<br/>prod--*, itop--* secrets"]
    st["Storage account<br/>daily backups, 90 days"]
    rsv["Recovery Services vault<br/>daily VM backups (14)"]
  end

  kv --> vm
  vm --> st
  rsv --> vm

  subgraph AWS["AWS us-east-1 (shared release plumbing)"]
    rel["S3 release-control bucket"]
    ecr["Intertec ECR (read only)"]
    kms["KMS licence key"]
  end

  vm -->|"release agent polls every minute"| rel
  vm -->|"pull images"| ecr
  vm -->|"kms:Sign via federation"| kms
```

- Nothing reaches into the VM: its release agent (`deploy/azure/server/release-agent.sh`) polls the AWS release bucket and deploys an approved release itself.
- No stored AWS keys: the VM's Azure managed identity gets a token that AWS exchanges (OIDC federation, `deploy/azure/aws/main.tf`) for a role allowed to pull images, answer release control and sign licences.
- Its own empty databases, secrets (Key Vault) and backups; nothing is shared with Intertec production except images and the licence key.

Operations: [deploy/azure/README.md](../../deploy/azure/README.md).

### 7.3 Release pipeline

```mermaid
flowchart LR
  merge["Merge to main"] --> src["Source (GitHub)"]
  src --> build["Build (CodeBuild)<br/>tests, gitleaks, Trivy, Semgrep,<br/>3 images scanned + pushed to ECR,<br/>SBOMs, optional cosign signing"]
  build --> a1{"Approval:<br/>Intertec"}
  build --> wait["iraops-release:<br/>wait for build"]
  a1 -->|approve| d1["Deploy to EC2<br/>backup, pull, verify, start,<br/>iTop setup or upgrade, health check,<br/>rollback if unhealthy"]
  wait --> a2{"Approval:<br/>IRAOPS"}
  a2 -->|approve| d2["Release agent on Azure VM<br/>same steps"]
```

Approving one installation never releases the other. Security gates are described in [security/README.md](../../security/README.md); testing in [13-testing-qa.md](13-testing-qa.md).

### 7.4 Local development

| Part | How | Address |
|---|---|---|
| iTop | `docker compose -f docker/docker-compose.local.yml up -d` (code in a Docker volume for speed; database `itop_prod`) | `http://localhost:8080` |
| BFF | `cd backend && npm run dev` (`SESSION_STORE=memory` by default) | `http://127.0.0.1:4000` |
| Frontend | `cd frontend && npm run dev`; `VITE_API_MODE=mock` for MSW mocks without a BFF | `http://localhost:5173` |

Full steps: [08-setup.md](08-setup.md) and [backend/README.md, "Quick start"](../../backend/README.md#quick-start).

## 8. Performance and scaling

### 8.1 What was measured

The data-volume check of 2026-10-21 ([docs/performance.md](../performance.md), raw data in [docs/performance-data/2026-10-21.csv](../performance-data/2026-10-21.csv)) loaded 50,000 tickets, 10,000 CIs, 2,000 people and 501 accounts.

| Screen or call | Time after fixes |
|---|---|
| Lists, records, history, navigation counts, pickers, the bell, the portal | 0.1–0.45 s |
| Dashboard | 1.1 s (7 days), 2.3 s (90 days) |
| Audit runs | 0.6–0.9 s |
| 10,000-row export | 4–5 s |

### 8.2 Limits that come from iTop

| Limit | Mitigation in the BFF |
|---|---|
| Fixed cost per REST call (iTop boots and checks a bcrypt password each time, ~0.15 s) | Screens make a handful of calls in parallel; more CPU cores for iTop |
| No server-side sorting or ORDER BY | The BFF sorts up to 2,000 rows and refuses beyond; lists rely on filters |
| Default order differs per class | `newestRows()` / `pageFromEnd()` read the right end of the set |
| Single-threaded bulk import (~7.5 tickets/s) | Files capped at 1,000 tickets or 5,000 other rows |
| Exports run inside one request | 300 s budget in BFF and nginx |

### 8.3 Sizing and scaling

- Recommended for ~500 users: **4 vCPU, 8 GB RAM, SSD**, MySQL `innodb_buffer_pool_size` 1 GB; 2 vCPU is the floor for a pilot. iTop is CPU-bound; add cores first.
- The Terraform defaults are smaller than that recommendation: AWS `t3.large` (2 vCPU, 8 GB) and Azure `Standard_B2ms` (2 vCPU, 8 GB). Both are variables (`instance_type`, `vm_size`).
- **Horizontal scaling is not set up today.** What already supports it: sessions, MFA, the SSO state cookie, tenants and every BFF store can live in MySQL. What still assumes one instance: rate limits (in memory, per instance), the mail-intake and auto-close pollers (each instance would run its own), and the bundled MySQL. Running several BFFs needs a single job runner and a shared rate-limit store first. 🗺 Planned only as a direction; not scheduled.

## 9. Architecture decision log

| # | Decision | Reason | Consequence |
|---|---|---|---|
| 1 | Use iTop 3.4 as the system of record, vendored in `iTop/` and **never edited** | Mature ITSM data model, lifecycle engine, audit history and extensions, without building them | Upgrades stay possible; every behaviour change goes into the BFF or a small extension in `itop-extensions/` |
| 2 | Put a BFF (Fastify + TypeScript) between the browser and iTop | iTop's REST API answers 200 for errors, needs a comment on writes, cannot sort, has three object shapes and zone-less datetimes | The BFF absorbs these quirks once; the frontend speaks clean DTOs |
| 3 | Staff call iTop **as themselves** | iTop's profiles and history must stay meaningful | Sessions must hold the user's iTop credential server-side (sealed in MySQL); SSO needs iTop's external-auth header |
| 4 | The browser never talks to iTop; iTop has no public port | One security boundary, one API, no iTop look and feel | Anything iTop's UI did must be rebuilt in our screens; emergency access to iTop is a documented break-glass path |
| 5 | Organise both sides by business module, with a registry that lists only built modules | Parallel work without conflicts; an honest navigation | Adding a module is one entry per side; `GET /api/meta/modules` reflects reality |
| 6 | Small iTop extensions only for fields or classes iTop lacks (RCA fields, CAB decisions, dispatch state, incident extras) | Some data must live with the ticket in iTop | Extensions are installed with the iTop image; schema corrections in `schema/load.ts` describe them to the BFF |
| 7 | BFF-owned MySQL tables for what iTop cannot keep (sessions, MFA, preferences, rules, drafts, worklogs, tenants, licences) | Keeps iTop's model clean; data the product owns stays with the product | A second database (`arcus_bff`) to back up; memory mode for development |
| 8 | Enforce tenancy in one wrapper around the iTop client | A rule enforced in one place cannot be forgotten by a new screen | Every service receives only the scoped client; exceptions are explicit (`runUnscoped`) |
| 9 | Extract iTop's data model to JSON (`cmdb-schema/`) and load it at boot | Generic screens and validation driven by the real model; no live schema calls | A datamodel change needs `schema:pull` and a redeploy |
| 10 | One server per installation with Docker Compose, bundled MySQL | Simple to run, measured adequate for ~500 users | Vertical scaling only; single point of failure mitigated by backups, snapshots and automatic rollback |
| 11 | One build, many installations; names and branding at runtime | Intertec and IRAOPS share code and images | Product names never appear in code paths; per-installation `names.env` |
| 12 | Build once, approve per installation | Each customer controls its own change window | Two approvals per release; rollback per installation |
| 13 | Licences signed with an asymmetric key in AWS KMS; Azure signs through federation | The private key never leaves KMS; no stored cloud keys on servers | Licensing depends on KMS availability only when issuing, not when verifying |
| 14 | AI calls only from the BFF, with redaction, and only as a draft a person edits | Credentials and data control stay server-side; humans stay accountable | AI is optional (off without a key); per-tenant opt-out (`RCA_AI_DISABLED_TENANTS`) |
| 15 | Frontend works on MSW mocks | Screens can be built without iTop | Every new endpoint needs a mock handler |

## 10. Status of architecture-level capabilities

| Capability | Status | Notes |
|---|---|---|
| BFF over iTop REST, staff as themselves | ✅ Built | |
| Single sign-on (OIDC) and MFA | ✅ Built | [10-authentication-security.md](10-authentication-security.md) |
| Multi-tenancy with per-tenant branding | ✅ Built | `TENANCY=on` |
| Licensing (editions, limits, read-only) | ✅ Built | Off in production today (`LICENSING` unset) |
| AWS and Azure installations with approved releases | ✅ Built | |
| Image signing | 🟡 Partly built | Code and Terraform ready; off until `image_signing_enabled = true` |
| Horizontal scaling of the BFF | ❌ Not built | See 8.3 |
| Microsoft Graph for mail | 🗺 Planned | Today IMAP + SMTP; see [12-integrations.md](12-integrations.md) |
| Scheduled imports, cloud and on-premise discovery | ❌ Not built | Imports and sync runs are started by hand |

## Related documents

- [01-product.md](01-product.md) — what the product is and who it is for
- [02-design.md](02-design.md) — design system and UX principles
- [04-database.md](04-database.md) — iTop classes, extensions and the BFF's own tables
- [05-api.md](05-api.md) — every BFF route
- [06-agents.md](06-agents.md) — the AI inside the product
- [07-project-implementation.md](07-project-implementation.md) — how the project is delivered
- [08-setup.md](08-setup.md) — installation and configuration
- [09-features.md](09-features.md) — feature catalogue
- [10-authentication-security.md](10-authentication-security.md) — sign-in, sessions, security controls
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md) — proposed MCP server
- [12-integrations.md](12-integrations.md) — every external integration
- [13-testing-qa.md](13-testing-qa.md) — testing and quality
- [14-debugging.md](14-debugging.md) — troubleshooting
