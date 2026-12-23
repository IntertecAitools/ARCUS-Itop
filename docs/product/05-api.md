# Arcus ITSM — BFF API Reference

**Audience:** management and customers (At a glance); frontend, integration and QA engineers (everything after it) · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **One API for everything users do.** The Arcus ITSM web app and the self-service portal use a single HTTP/JSON API served by the BFF. It has **273 routes** across sign-in, tickets, changes, problems, knowledge, service levels, administration, the portal and licensing.
- **Built for our own web app first.** The API is designed for the Arcus ITSM frontend, which is released together with it. It is not yet a published, versioned public API for third parties; an MCP server for AI assistants is proposed in [11-mcp-server-proposal.md](11-mcp-server-proposal.md).
- **Secure by default.** Every route except sign-in, health checks and branding needs a signed-in session (an HttpOnly cookie). End users can reach only the portal and their own items; administration needs an administrator; writes from other websites are refused.
- **The same rules everywhere.** The API calls iTop as the signed-in person, so iTop's permissions apply, and the product's own rules (dispatch, change governance, licensing, customer separation) apply on every route.
- **Clear errors.** Every failure returns a stable error code and a readable message, never internal details.
- **Bulk data in and out.** CSV, Excel and PDF exports; imports from Excel, CSV and other common files with a preview step; file attachments up to 32 MB.

## Contents

1. [Conventions](#1-conventions)
   - [Base URL and versioning](#base-url-and-versioning) · [Authentication](#authentication) · [Who may call what](#who-may-call-what) · [Origin check and CORS](#origin-check-and-cors) · [Requests and validation](#requests-and-validation) · [Errors](#errors) · [Pagination, filtering and sorting](#pagination-filtering-and-sorting) · [Limits and rate limits](#limits-and-rate-limits) · [Files: uploads, exports and imports](#files-uploads-exports-and-imports) · [Licensing responses](#licensing-responses) · [Mocks and contract](#mocks-and-contract)
2. [Route reference](#2-route-reference)
   - [Health and metadata](#21-health-and-metadata) · [Sign-in and account](#22-sign-in-and-account) · [Generic records](#23-generic-records) · [Saved queries](#24-saved-queries) · [Agent home](#25-agent-home) · [Incidents](#26-incidents) · [Ticket handling and drafts](#27-ticket-handling-and-drafts) · [Dispatch](#28-dispatch) · [Problems](#29-problems) · [Changes](#210-changes) · [Knowledge](#211-knowledge) · [SLA](#212-sla) · [Directory](#213-directory) · [Request forms](#214-request-forms) · [Approvals](#215-approvals) · [In-app notifications](#216-in-app-notifications) · [Self-service portal](#217-self-service-portal) · [Administration](#218-administration) · [Tenants and branding](#219-tenants-and-branding) · [Licensing](#220-licensing)
3. [The upstream iTop API](#3-the-upstream-itop-api)
4. [Related documents](#related-documents)

---

## 1. Conventions

### Base URL and versioning

| Item | Value |
|---|---|
| Base path | `/api` on the app's own origin (nginx proxies `/api/` to the BFF); health checks at `/health` and `/health/upstream` |
| Local development | `http://127.0.0.1:4000/api` (`VITE_BFF_URL` in `frontend/.env`) |
| Format | JSON (`application/json`) in and out, except file uploads (multipart) and downloads |
| Versioning | **None in the path.** The API and the web app ship in the same release, and the contract is the pair of DTO files (`backend/src/modules/<m>/<m>.types.ts` ↔ `frontend/src/features/<m>/types.ts`). `GET /api/meta/modules` reports which business modules this server has. A breaking change is made in both files in the same commit |
| iTop REST version | Pinned by `ITOP_REST_VERSION` (default `1.4`, allowed 1.0–1.4) |

### Authentication

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant F as BFF
  participant I as iTop
  B->>F: POST /api/auth/login {login, password}
  F->>I: core/check_credentials (service account)
  I-->>F: authorized
  alt MFA required or enrolled
    F-->>B: {mfa: {step}} + pending cookie (10 min)
    B->>F: POST /api/auth/mfa/verify {code}
    F-->>B: {user} + new session cookie
  else no MFA
    F-->>B: {user} + session cookie
  end
  B->>F: any /api request (cookie sent automatically)
  F-->>B: data, or 401 when the session ended
```

- **Session cookie** `intertec_sid`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` = `SESSION_MAX_HOURS` (default 12 h), `Secure` when `COOKIE_SECURE=true`. Idle sessions end after `SESSION_IDLE_MINUTES` (default 60).
- **Single sign-on** (`OIDC_ISSUER` set): the browser navigates to `GET /api/auth/sso/start`; the IdP returns to `GET /api/auth/sso/callback`, which sets the session cookie and redirects to the app. State, nonce and PKCE verifier travel in the sealed cookie `intertec_sso` (`Path=/api/auth/sso`, 10 minutes).
- **No bearer tokens or API keys.** Machine clients are not supported today; the API is session-based.
- A 401 on any route outside `/api/auth/` tells the frontend the session has ended (`SESSION_EXPIRED_EVENT` in `frontend/src/lib/api-client/client.ts`).

Full sign-in, MFA and SSO behaviour: [10-authentication-security.md](10-authentication-security.md).

### Who may call what

The global guard in `backend/src/platform/auth/auth.routes.ts` decides on the **registered route**, before any handler runs:

| Access label in the tables | Meaning |
|---|---|
| **public** | No session needed (`PUBLIC_PATHS`: health, login, logout, `me`, options, forgot/reset password, register, SSO start/callback, MFA verify/enrol, branding) |
| **signed-in** | Any session, staff or end user. Only paths under `/api/auth/`, `/api/portal/`, `/api/me/` and `/api/licence/status` |
| **staff** | Agents, managers and administrators. End-user (portal) sessions get 403 |
| **admin** | Paths under `/api/admin/`: the account must be an iTop administrator |
| **operator** | A platform operator: a login listed in `PLATFORM_LOGINS`, on the platform's own address (no tenant bound) |

On top of the guard:

- iTop applies the caller's own profiles and allowed organisations to every staff call (403 or 404 when iTop refuses).
- With `TENANCY=on`, every iTop call is limited to the tenant's organisations; another tenant's record answers 404.
- Some handlers add checks, shown in the tables (for example "CAB approver", "team member", "own draft").

### Origin check and CORS

- Every non-GET/HEAD request that carries an `Origin` header must come from an allowed origin: one listed in `CORS_ORIGINS`, or, with `CORS_ORIGINS=*`, the server's own host. Otherwise 403 `forbidden`. This applies to public POSTs too.
- CORS responses (`backend/src/core/cors.ts`) echo an allow-listed origin with `Access-Control-Allow-Credentials: true`; preflight allows `GET, POST, PUT, PATCH, DELETE, OPTIONS` and the headers `Content-Type, Authorization`, cached 10 minutes.
- In production the app and the API share one origin, so CORS is not exercised.

### Requests and validation

- Every input is validated with zod (`backend/src/core/validate.ts`). A failure answers 400 `bad_request` with `details: [{ path, message }]`.
- Record ids are positive integers; iTop class and field names must match `^[A-Za-z_][A-Za-z0-9_]*$`, so nothing reaches iTop's query language unchecked. Raw OQL is refused on list and export routes; only administrators may write OQL, in saved queries.
- The frontend never sends iTop codes: fields, statuses and keys are the BFF's own names, except on the generic record routes (`/api/objects/...`), which speak iTop class and attribute codes by design.

### Errors

Every error has the same envelope (`backend/src/core/errors.ts`):

```json
{
  "error": {
    "code": "conflict",
    "message": "This change is not planned yet.",
    "itopCode": 100,
    "details": {}
  }
}
```

`itopCode` appears when iTop produced the error; `details` carries field errors or limits. For 5xx answers the message is generic and the full error is only logged.

| Code | HTTP | When |
|---|---|---|
| `bad_request` | 400 | Invalid input, a rule refused it, or iTop reported a missing mandatory field or an invalid action |
| `unauthorized` | 401 | Not signed in, session ended, wrong MFA code |
| `forbidden` | 403 | Signed in but not allowed (portal user on a staff route, non-admin on `/api/admin/`, iTop profile refusal, cross-origin write) |
| `not_found` | 404 | No such route or record, or a record outside the caller's scope |
| `conflict` | 409 | Wrong state for the action, ambiguous key, already done |
| `unsafe_operation` | 409 | iTop refused a delete that would affect other records; `details.plan` lists them |
| `payload_too_large` | 413 | Body or upload over its limit |
| `unsupported_media_type` | 415 | Upload not sent as multipart |
| `rate_limited` | 429 | Too many attempts; `Retry-After` header when known |
| `LICENCE_FEATURE` | 403 | The edition does not include this feature; `details: { feature, edition, includedIn }` |
| `LICENCE_READ_ONLY` | 403 | The licence has ended or is missing; changes are paused |
| `LICENCE_LIMIT` | 403 | A licence limit (agents, CIs, AI actions, storage) is used up beyond its 10% allowance; `details: { metric, used, limit }` |
| `upstream_unavailable` | 502 | iTop could not be reached |
| `upstream_error` | 502 | iTop failed or answered something unexpected; also AI service failures |
| `upstream_timeout` | 504 | iTop (or the AI service) did not answer in time |
| `internal_error` | 500 | A fault in the BFF |

### Pagination, filtering and sorting

Paged lists answer:

```json
{ "items": [], "page": 1, "limit": 50, "total": 1234, "pages": 25, "hasMore": true, "sortedInBff": false }
```

| Endpoint family | `page` | `limit` (default / max) | Notes |
|---|---|---|---|
| `GET /api/objects/:class`, links, saved-query results | 1–100,000 | 50 / 500 | Full filter and criteria support (below) |
| Incidents, organisations, people, teams, admin users | from 1 | 25 / 200 | `q`, status and other named filters |
| Portal requests | 1–1,000 | 20 / 100 | Envelope `{ items, total, page, pages }`, newest first |
| Look-ups (pickers) | — | 100 / 500 | `{ options, total, truncated }` |
| Capped lists (CAB queue, PIR due, dispatch queue, SLA tickets) | — | fixed 500 | `truncated: true` when cut |

On `GET /api/objects/:class` and the export route:

- `q` — free text over the class's searchable fields (400 if it has none).
- Any other query key that is not reserved (`page, limit, q, sort, order, fields, oql, view, strict, comment, simulate, criteria`) is an **exact-match filter** on that attribute; `""` or `null` means empty.
- `criteria` — URL-encoded JSON array (at most 20 items, 8,000 characters) of `{ field, op, value?, value2?, values? }`. Operators by kind: text `contains, not_contains, starts_with, ends_with, equals, not_equals, empty, not_empty`; list and key `in, not_in, empty, not_empty`; number `equals, not_equals, gt, gte, lt, lte, between, empty, not_empty`; date `equals, gt, gte, lt, lte, between, empty, not_empty`. `GET /api/meta/classes/:class` lists the operators per field (`backend/src/platform/objects/criteria.ts`).
- `view` — a navigation view id from `GET /api/meta/navigation`.
- `fields` — `summary` (default for lists), `full` (default for one record), `all`, or a comma list.
- **Sorting:** iTop cannot sort, so `sort`/`order` make the BFF count first and sort in memory up to **2,000 rows** (`sortedInBff: true`); above that the answer is 400 with `details: { total, cap }` — filter first.

### Limits and rate limits

| Limit | Value | Source |
|---|---|---|
| JSON body | 1 MiB (default) | `app.ts` |
| CSV import body (`/api/objects/:class/import`) | 10 MiB of CSV + 64 KiB | `platform/transfer/transfer.service.ts` |
| Import-wizard bodies (`/api/admin/data-import/*`) and file reads (`/api/objects/:class/import/read`) | ~15 MB (a 10 MiB file, base64) | `modules/data-import/data-import.routes.ts` |
| Import rows | 5,000 per CSV import (1,000 for tickets); 2,000 per import-wizard run; 10,000 per sync run | transfer and data-import services |
| Attachment upload | 32 MiB per file | `modules/attachments/attachments.service.ts` |
| Bulk actions | 500 ids per call | `platform/objects/objects.service.ts` |
| Export and import time | 300 s (BFF and nginx) | `TRANSFER_TIMEOUT_MS` |
| Other iTop calls | `ITOP_TIMEOUT_MS` (default 30 s) | `config/env.ts` |
| AI draft | 180 s, 2 SDK retries | `modules/problems/rca-ai.ts` |

Rate limits are kept in memory, per BFF instance, over a sliding 15-minute window:

| What | Limit | Key | On excess |
|---|---|---|---|
| Failed sign-ins | 10 | client address | 429 + `Retry-After` |
| Failed sign-ins | 5 | login | 429 + `Retry-After`; cleared by a correct password |
| Wrong MFA or recovery codes | 10 | login | 429; also 5 wrong codes end a pending sign-in |
| Wrong current password (change password) | counts in the 5-per-login limit | login | 429 |
| Password-reset requests | 10 | client address | 429 |
| Password-reset requests | 3 | login or email | Same 202 answer, no mail sent |
| Self-registration | 5 | client address | 429 |

The client address comes from `X-Forwarded-For` only as far as `TRUST_PROXY` allows (production: 2 hops, CloudFront or Front Door plus nginx). There is no general per-user request quota.

### Files: uploads, exports and imports

- **Uploads:** `multipart/form-data` with one `file` part (`POST /api/objects/:class/:id/attachments`, `POST /api/portal/requests/:id/attachments`). Attachments are allowed on tickets (`Ticket` and subclasses).
- **Downloads** are always `Content-Disposition: attachment` with `X-Content-Type-Options: nosniff`; HTML, SVG, XML, JavaScript and CSS files are served as `application/octet-stream`, so nothing uploaded can run in the app's origin.
- **Exports** (`GET /api/objects/:class/export`, `GET /api/queries/:id/export`): `format=csv|xlsx|pdf`, produced by iTop's `webservices/export-v2.php` with the caller's rights and the list's filters. CSV is UTF-8 with BOM and formula-like cells are prefixed with `'`. No row cap beyond the 300 s budget. An administrator may always export a class's records, whatever the edition.
- **Imports:** `POST /api/objects/:class/import` sends CSV text through iTop's `webservices/import.php`; `simulate: true` (the default) checks every line and writes nothing. The import wizard (`/api/admin/data-import/*`) reads Excel, CSV and other common files, previews, then writes through REST and keeps a downloadable report. Recurring feeds use iTop Data Synchro (`synchro/synchro_import.php`). See [12-integrations.md](12-integrations.md#6-import-feeds-and-sync-sources).

### Licensing responses

With `LICENSING=enforce`, staff may receive `LICENCE_FEATURE`, `LICENCE_READ_ONLY` or `LICENCE_LIMIT` (403) as described in [03-architecture.md, "Licensing gates"](03-architecture.md#67-licensing-gates). With `warn`, the same cases are only recorded. The portal is never gated. Each route group below names its licence feature.

### Mocks and contract

Every route the frontend uses has an MSW handler in `frontend/src/mocks/handlers/`, so screens can be built and tested without the BFF (`VITE_API_MODE=mock`). Route behaviour is covered by the backend unit tests in `backend/test/` (with iTop stubbed), and `npm run api:check` (`backend/scripts/api-check.mjs`) exercises the endpoints against a real iTop: it signs in, creates one incident and walks it to closed (`--read-only` skips writes). See [13-testing-qa.md](13-testing-qa.md).

---

## 2. Route reference

Tables list method, path, who may call it, the main inputs and the response in one line. "201" or "204" is stated when the route does not answer 200. Path parameters `:id` are positive integers unless stated.

### 2.1 Health and metadata

Sources: `platform/health/health.routes.ts`, `platform/meta/meta.routes.ts`, `platform/navigation/navigation.routes.ts`, `platform/dashboards/dashboards.routes.ts`, `platform/lookups/lookups.routes.ts`. Not edition-gated, except that look-ups follow the class's feature.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/health` | public | — | `{ status: "ok", service, schemaClasses, schemaDiagnostics, uptimeSeconds }`; never touches iTop |
| GET | `/health/upstream` | public | — | `{ status: "ok", latencyMs, itop }`, or 503 `{ status: "unauthorized" \| "unreachable", ... }` |
| GET | `/api/meta/modules` | staff | — | `{ modules: [{ id, feature, basePath, description }] }`; with licensing enforced, only modules in the edition |
| GET | `/api/meta/classes` | staff | — | `{ classes: [{ name, isCi, abstract, parent, inherits, hasLifecycle, counts }], groups }` |
| GET | `/api/meta/classes/:class` | staff | path `class` | Fields, lifecycle (with the caller's allowed actions), presentation, labels, search criteria per field |
| GET | `/api/meta/diagnostics` | staff | — | `{ count, diagnostics }`: corrections applied while loading the schema |
| GET | `/api/meta/operations` | staff | — | `{ operations: [{ verb, description }] }` from iTop `list_operations` |
| GET | `/api/meta/navigation` | staff | — | `{ groups, classLabels, excluded, counts }`: the record menu, filtered by edition |
| GET | `/api/meta/dashboards` | staff | — | `{ dashboards: [{ id, title }] }` |
| GET | `/api/meta/dashboards/:id` | staff | path `id` (e.g. `Incident:Overview`) | `{ id, title, columns, dashlets }` |
| GET | `/api/dashboards/:id/dashlets/:dashletId` | staff | query `tz?` | Dashlet data: a count, or groups for a pie, bar or table |
| GET | `/api/lookups/:class` | staff | query `q`, `limit` (1–500) | `{ options: [{ id, label, context? }], total, truncated }`; cached `LOOKUP_CACHE_TTL` |
| GET | `/api/meta/classes/:class/fields/:attcode/options` | staff | query `q`, `limit`, plus current form values for dependent pickers | `{ options, total, truncated, dependsOn?, filter?, filterIgnored? }` |

### 2.2 Sign-in and account

Sources: `platform/auth/auth.routes.ts`, `mfa.routes.ts`, `sso.routes.ts`. SSO routes exist only when `OIDC_ISSUER` is set.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| POST | `/api/auth/login` | public; rate-limited | `login`, `password` | `{ user }` + session cookie, or `{ mfa: { step: "verify" \| "enrol" } }` + 10-minute pending cookie; refusals audited |
| GET | `/api/auth/options` | public | — | `{ passwordReset, sso: { label } \| null, passwordSignIn, selfRegistration }` |
| POST | `/api/auth/register` | public; rate-limited; 404 unless `SELF_REGISTRATION=on`, `TENANCY=on` and mail set up | `firstName?`, `lastName`, `email` | 202 `{ ok, message }`; a set-password link is mailed |
| POST | `/api/auth/forgot-password` | public; rate-limited; 404 without mail | `identifier` (login or email) | 202 `{ ok, message }`, the same whether or not the account exists |
| POST | `/api/auth/reset-password` | public; 404 without mail | `token`, `password` | `{ ok: true }`; ends the user's sessions |
| POST | `/api/auth/logout` | public | cookie | 204; cookie cleared; licence agent session freed |
| GET | `/api/auth/me` | public | cookie | `{ user }` with language; 401 when signed out (`details.mfa.step` while MFA is pending) |
| PUT | `/api/auth/language` | signed-in | `language` (`en` \| `ar`) | `{ language }`; mirrored to iTop where iTop has the language |
| POST | `/api/auth/password` | signed-in (local accounts) | `current`, `next` (8+ characters) | `{ ok: true }` |
| POST | `/api/auth/mfa/verify` | public, with a pending session at step `verify` | `code` or `recoveryCode` | `{ user }` + new session cookie; 401 with `details.attemptsLeft` on a wrong code |
| GET | `/api/auth/mfa/enrol` | public, with a pending session at step `enrol` | — | `{ secret, otpauthUrl, account }` (for the QR code) |
| POST | `/api/auth/mfa/enrol` | public, pending session at step `enrol` | `code` | `{ user, recoveryCodes }` + session cookie |
| GET | `/api/auth/mfa` | signed-in | — | `{ enrolled, enrolledAt?, recoveryCodesLeft, required, signedInWith, secondFactor }` |
| POST | `/api/auth/mfa/recovery-codes` | signed-in | `code` (current authenticator code) | `{ recoveryCodes }` (replaces the old ones) |
| GET | `/api/auth/sso/start` | public | query `returnTo?` (local path) | 302 to the identity provider + `intertec_sso` cookie |
| GET | `/api/auth/sso/callback` | public | query `code`, `state` from the IdP | 302 to the app (session set), to `/login?next=` (MFA pending) or `/login?sso_error=` |

### 2.3 Generic records

Sources: `platform/objects/objects.routes.ts`, `platform/history/history.routes.ts`, `modules/attachments/attachments.routes.ts`, `platform/transfer/transfer.routes.ts`. The edition feature follows the record class (for example CIs need `cmdb`, problems `problem`). `:class` is any class of the compiled schema (404 otherwise); iTop's profiles decide what the caller may read or change.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/objects/:class` | staff | `page`, `limit`, `q`, `sort`, `order`, `fields`, `criteria`, `view`, attribute filters | Paged list of `{ class, id, label, fields }` |
| POST | `/api/objects/:class/bulk` | staff | `{ action: "update" \| "stimulus" \| "delete", ids (1–500), fields?, stimulus?, comment? }` | `{ results: [{ id, ok, error? }], succeeded, failed }`; each record succeeds or fails on its own |
| POST | `/api/objects/:class/bulk/delete-plan` | staff (a read) | `{ ids }` (1–500) | `{ simulated: true, ok, message, plan }` |
| GET | `/api/objects/:class/:id` | staff | `fields` (default `full`) | `{ class, id, label, fields }` |
| POST | `/api/objects/:class` | staff; abstract classes refused | `{ fields, comment?, strict? (true), returnFields?, formAnswers? }` | 201 `{ object, rejected }` (`rejected` lists dropped fields when `strict: false`) |
| PATCH | `/api/objects/:class/:id` | staff | as create | `{ object, rejected }` |
| DELETE | `/api/objects/:class/:id` | staff | `simulate?`, `comment?` | `{ simulated, ok, message, plan }`; 409 `unsafe_operation` with the plan when iTop refuses |
| POST | `/api/objects/:class/:id/stimulus` | staff; only the lifecycle's user actions the caller's profiles grant; module rules apply (change gates, dispatch) | `{ stimulus, fields?, comment?, returnFields? }` | The updated record |
| GET | `/api/objects/:class/:id/links/:attcode` | staff | `page`, `limit`, `fields` | Paged list of link rows |
| POST | `/api/objects/:class/:id/links/:attcode` | staff | `{ targetId, fields? }` | 201 `{ object }` |
| DELETE | `/api/objects/:class/:id/links/:attcode/:itemId` | staff | — | 204 |
| GET | `/api/objects/:class/:id/related` | staff | `relation` (`impacts` \| `depends on`), `direction` (`up` \| `down`), `depth` (1–20), `redundancy` | `{ root, nodes, edges, message }` — the impact graph from iTop `core/get_related` |
| GET | `/api/objects/:class/:id/history` | staff | — | `{ items: [{ id, date, user, comment, changes }], total, truncated }`, newest first |
| GET | `/api/objects/:class/:id/attachments` | staff; ticket classes only | — | `{ items, total, item }` (first 200) |
| POST | `/api/objects/:class/:id/attachments` | staff; ticket classes only; licence storage limit | multipart `file` (≤ 32 MiB) | 201 attachment |
| GET | `/api/objects/:class/:id/attachments/:attachmentId` | staff | — | File download |
| DELETE | `/api/objects/:class/:id/attachments/:attachmentId` | staff | — | 204 |
| GET | `/api/objects/:class/export` | staff; administrators bypass the edition gate | `format` (`csv` \| `xlsx` \| `pdf`), `q`, `view`, `fields`, `criteria`, filters | File download `<Class>-YYYY-MM-DD.<ext>` |
| POST | `/api/objects/:class/import/read` | staff | `fileName`, `content` (base64 file, ≤ 10 MiB), `sheet?` | `{ fileName, kind, sheet?, sheets?, headingLine, headings, rows }` (nothing stored) |
| POST | `/api/objects/:class/import` | staff | `{ csv, simulate (true), reconciliationKeys?, separator?, qualifier?, comment?, mapping? }` | `{ simulated, summary: { issues, warnings, created, updated, unchanged }, messages, columns, rows }` |

### 2.4 Saved queries

Source: `platform/queries/queries.routes.ts`. Feature `analytics`. Every staff member sees every saved query; only its owner (for a conditions-only query) or an administrator may change it; only administrators write OQL and see it.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/queries` | staff | — | `{ queries }` |
| GET | `/api/queries/options` | staff | — | `{ recordTypes: [{ name, label }] }` |
| GET | `/api/queries/:id` | staff | — | Saved query with value labels |
| POST | `/api/queries` | staff; `oql` admin only | `{ name, description?, recordType?, conditions?, oql?, columns? }` | 201 saved query |
| PUT | `/api/queries/:id` | owner or admin | as create | Saved query |
| DELETE | `/api/queries/:id` | owner or admin | — | 204 |
| GET | `/api/queries/:id/results` | staff (runs as the caller) | `page`, `limit`, `fields`, `sort`, `order` | Paged list + `recordType`, `columns` |
| POST | `/api/queries/run` | staff (a read) | `{ query, page?, limit?, fields?, sort?, order? }` | As results, without saving |
| GET | `/api/queries/:id/export` | staff | `format`, `fields?` | File download |

### 2.5 Agent home

Source: `modules/dashboard/dashboard.routes.ts`. Feature `service_desk`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/dashboard/overview` | staff | `range` (`24h` \| `7d` \| `30d` \| `90d`) | `{ kpis, trend, categories, sla, recentIncidents, myAssignments, majorIncidents, catalogShortcuts, changeCalendar, knowledgeArticles }` |
| GET | `/api/nav/counts` | staff | — | `{ openIncidents, openRequests, pendingApprovals }` |

### 2.6 Incidents

Source: `modules/incidents/incidents.routes.ts`. Feature `service_desk`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/incidents/options` | staff | — | Pick-lists: priorities, urgencies, impacts, origins, resolution codes, organisations, agents, teams, services, subcategories |
| GET | `/api/incidents/major` | staff | — | `{ items }`: open major incidents |
| GET | `/api/incidents` | staff | `page`, `limit`, `q`, `status`, `priority`, `assignee` (`me` \| `unassigned` \| id), `sort`, `order`, `major`, `overdue` | Paged list |
| GET | `/api/incidents/:id` | staff | — | Incident detail |
| POST | `/api/incidents` | staff | `title`, `description`, `organizationId?`, `callerId?`, `urgency?`, `impact?`, `origin?`, `serviceId?`, `serviceSubcategoryId?`, `agentId?`, `teamId?`, `startDate?` | 201 incident detail (assignment rules apply) |
| PATCH | `/api/incidents/:id` | staff | any of `title`, `description`, `urgency`, `impact`, `agentId`, `teamId`, `serviceId`, `serviceSubcategoryId` | Incident detail |
| POST | `/api/incidents/:id/transitions` | staff; the caller's profiles must grant the action | `action` (`assign`, `dispatch`, `reassign`, `hold`, `resolve`, `close`, `reopen`) + its fields | Incident detail |
| POST | `/api/incidents/:id/log` | staff | `message` | Incident detail (public log entry) |
| PUT | `/api/incidents/:id/major` | staff | `major` | Incident detail |
| POST | `/api/incidents/:id/children` | staff | `incidentIds` (1–100) | Incident detail |
| DELETE | `/api/incidents/:id/children/:childId` | staff | — | Incident detail |
| POST | `/api/incidents/:id/stakeholder-updates` | staff; major incidents only | `message`, `postToChildren?`, `notifyCallers?`, `notifyEmails?` (≤ 50) | `{ incident, postedTo, notified, notifyError? }` |
| GET | `/api/tickets/:class/:id/pending` | staff | `class` = `Incident` \| `UserRequest` | `{ pending, extrasAvailable }`: on-hold reason and next-action date |

### 2.7 Ticket handling and drafts

Source: `modules/ticket-handling/ticket-handling.routes.ts`. Feature `service_desk`. `:class` is `Incident` or `UserRequest`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/ticket-handling/worklogs/report` | staff; limited to the caller's organisations | `from`, `to` (default last 30 days), `userId?` | `{ from, to, totalMinutes, byAgent, byTicket }` |
| DELETE | `/api/ticket-handling/worklogs/:entryId` | the author or an admin | — | Remaining entries and totals |
| POST | `/api/ticket-handling/duplicates/suggest` | staff | `class`, `title`, `orgId?`, `callerId?`, `serviceId?`, `ciIds?`, `excludeId?` | `{ items }`: likely duplicates while typing |
| GET | `/api/ticket-handling/:class/:id` | staff | — | `{ class, id, ref, open, priority, override?, duplicateOf?, duplicates, cancelled?, can }` |
| PUT | `/api/ticket-handling/:class/:id/priority` | staff | `priority` (`critical` \| `high` \| `medium` \| `low`), `reason` | Ticket-handling summary (override kept in `bff_priority_overrides`) |
| GET | `/api/ticket-handling/:class/:id/duplicates/suggestions` | staff | — | `{ items }` |
| POST | `/api/ticket-handling/:class/:id/duplicate` | staff with the resolve action | `originalClass`, `originalId`, `note?` | Summary (resolved as a duplicate, linked) |
| POST | `/api/ticket-handling/:class/:id/cancel` | staff with resolve and close actions | `reason` | Summary |
| GET | `/api/ticket-handling/:class/:id/worklogs` | staff | — | `{ entries, totalMinutes, byAgent }` |
| POST | `/api/ticket-handling/:class/:id/worklogs` | staff | `minutes` (1–1,440), `note`, `workDate?` | 201 entries and totals |
| GET | `/api/me/drafts` | signed-in, own only | `kind?` | `{ items: [{ id, kind, title, updatedAt }] }` |
| GET | `/api/me/drafts/:id` | own only | `id` (24 hex) | Draft with `data` |
| POST | `/api/me/drafts` | signed-in; staff keep `incident` / `user-request`, end users `portal-request`; ≤ 50 per user | `kind`, `title?`, `data` (≤ 64 KB) | 201 draft |
| PUT | `/api/me/drafts/:id` | own only | as create | Draft |
| DELETE | `/api/me/drafts/:id` | own only | — | 204 |

### 2.8 Dispatch

Source: `modules/dispatch/dispatch.routes.ts`. Feature `service_desk`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/dispatch/queue` | staff; the caller's own teams | — | `{ teams, items, available, truncated }` |
| POST | `/api/dispatch/:type/:id/take` | member of the ticket's team | `type` = `incident` \| `request` | `{ type, id, ref }`; 409 if already taken |
| GET | `/api/admin/assignment-rules` | admin | — | `{ rules, notifyTeam, available, mailConfigured, updatedAt, updatedBy }` |
| PUT | `/api/admin/assignment-rules` | admin | `rules` (≤ 200: `name, enabled, ticketType?, organizationId?, serviceId?, serviceSubcategoryId?, teamId`), `notifyTeam` | As GET |
| POST | `/api/admin/assignment-rules/test` | admin (a read) | `ticketType`, `organizationId?`, `serviceId?`, `serviceSubcategoryId?` | `{ rule? }`: which rule would match |

### 2.9 Problems

Source: `modules/problems/problems.routes.ts`. Feature `problem`; the AI draft needs `ai`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/problems/trends` | staff | `period` (`30d`…`365d`), `groupBy` (`service` \| `ci` \| `category`) | Recurring-incident trends |
| GET | `/api/problems/:id/analysis` | staff | — | `{ rootCause, workaround, resolution, knownErrors, available, ... }` |
| PUT | `/api/problems/:id/analysis` | staff | `rootCause`, `workaround`, `resolution`, `aiDraft?` | As GET |
| GET | `/api/problems/:id/rca-evidence` | staff | `lookbackHours?` (1–720) | Linked and similar incidents, suspect changes and CIs, scored causes |
| POST | `/api/problems/:id/rca-draft` | staff; AI configured and not disabled for the tenant; counts an AI action | `lookbackHours?` | `{ rootCause, workaround, resolution, confidence, confidenceNote, citations, model, redactions }` — nothing is saved; 429 when the AI service is busy |
| POST | `/api/problems/:id/known-errors` | staff | `name?`, `symptom?`, `domain?`, `errorCode?` | 201 known error (needs a root cause or workaround) |

### 2.10 Changes

Source: `modules/changes/changes.routes.ts`. Feature `change`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/changes/cab` | staff | — | `{ items, available }`: changes awaiting the CAB |
| GET | `/api/changes/calendar` | staff | `from`, `to`, `teamId?`, `ciId?`, `serviceId?`, `orgId?` | `{ items, blackouts, options, truncated }` with clashes |
| GET | `/api/changes/blackouts` | staff | — | `{ items }` |
| GET | `/api/changes/pir-due` | staff | — | `{ items, lookbackDays }` |
| GET | `/api/changes/:id/governance` | staff | — | `{ plans, requirements, missing, cab, ... }` |
| PUT | `/api/changes/:id/plans` | staff | `implementation?`, `rollback?`, `test?` | Governance |
| POST | `/api/changes/:id/cab-decisions` | admin or `Change Approver` / `SuperUser` profile | `meetingDate`, `attendees`, `decision` (`approved` \| `rejected` \| `deferred`), `conditions?`, `notes?` | 201 governance; 409 unless the change is planned |
| GET | `/api/changes/:id/risk` | staff | — | Questions, answers, score, level |
| PUT | `/api/changes/:id/risk` | staff | `answers` | Risk assessment; 409 once implemented |
| GET | `/api/changes/:id/pir` | staff | — | Post-implementation review |
| PUT | `/api/changes/:id/pir` | staff | `outcome`, `wentWell`, `wentBadly`, `incidents`, `followUps` | Review; 409 until implemented |
| GET | `/api/admin/change-rules` | admin | — | `{ rules, defaults, updatedAt, updatedBy }` |
| PUT | `/api/admin/change-rules` | admin | `rules.{routine,normal,emergency}.{implementation,rollback,test}` = `plan` \| `implement` \| `optional` | As GET |
| GET | `/api/admin/change-risk` | admin | — | `{ model, defaults, ... }` |
| PUT | `/api/admin/change-risk` | admin | `model: { questions, thresholds, requiredBeforePlan }` | As GET |
| GET | `/api/admin/change-blackouts` | admin | — | `{ items }` |
| POST | `/api/admin/change-blackouts` | admin | `name`, `start`, `end`, `reason` | 201 blackout |
| PUT | `/api/admin/change-blackouts/:id` | admin | `id` (UUID); as create | Blackout |
| DELETE | `/api/admin/change-blackouts/:id` | admin | `id` (UUID) | 204 |

### 2.11 Knowledge

Source: `modules/knowledge/knowledge.routes.ts`. Feature `knowledge`. `:kind` is `faq` or `known_error`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/knowledge/articles` | staff | `q?`, `state?`, `kind?` | `{ items, counts, canReview }` |
| GET | `/api/knowledge/articles/:kind/:id` | staff | — | Article with history, feedback and the caller's allowed actions |
| POST | `/api/knowledge/articles/:kind/:id/actions` | staff; review actions need a reviewer profile or admin; no self-approval | `action` (`submit`, `approve`, `send_back`, `reviewed`, `retire`, `restore`), `comment?`, `reviewDue?` | Article; 409 from the wrong state |
| POST | `/api/knowledge/articles/:kind/:id/feedback` | staff; published only; one vote per person | `helpful`, `comment` | `{ yes, no, score }` |
| GET | `/api/admin/knowledge-settings` | admin | — | `{ reviewerProfiles, reviewIntervalDays, ... }` |
| PUT | `/api/admin/knowledge-settings` | admin | `reviewerProfiles`, `reviewIntervalDays` (7–1,095) | As GET |

### 2.12 SLA

Source: `modules/sla/sla.routes.ts`. Feature `service_levels`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/sla/dashboard` | staff | `type` (`all` \| `incident` \| `request`) | `{ generatedAt, atRiskPercent, totals, byTeam, ... }` |
| GET | `/api/sla/tickets` | staff | `type`, `state` (`within` \| `at_risk` \| `breached` \| `none`), `team?`, `priority?`, `org?` | `{ items (≤ 500), total, truncated }` |

### 2.13 Directory

Source: `modules/directory/directory.routes.ts`. Feature `service_desk`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/directory/options` | staff | — | `{ organizations, people, teams }` as `{ value, label }` |
| GET | `/api/organizations` | staff | `page`, `limit`, `q`, `status`, `organizationId`, `sort`, `order` | Paged list |
| GET | `/api/organizations/:id` | staff | — | Organisation |
| POST | `/api/organizations` | staff | `name`, `code?`, `status?`, `parentId?` | 201 organisation |
| PATCH | `/api/organizations/:id` | staff | any of the above | Organisation |
| GET | `/api/people` | staff | as organisations | Paged list |
| GET | `/api/people/:id` | staff | — | Person |
| POST | `/api/people` | staff | `firstName`, `lastName`, `organizationId`, `email?`, `phone?`, `mobile?`, `function?`, `employeeNumber?`, `managerId?`, `status?` | 201 person |
| PATCH | `/api/people/:id` | staff | any of the above | Person |
| GET | `/api/teams` | staff | as organisations | Paged list |
| GET | `/api/teams/:id` | staff | — | Team with members |
| POST | `/api/teams` | staff | `name`, `organizationId`, `email?`, `phone?`, `function?`, `status?` | 201 team |
| PATCH | `/api/teams/:id` | staff | any of the above | Team |
| POST | `/api/teams/:id/members` | staff | `personId` | Team |
| PATCH | `/api/teams/:id/members/:personId` | administrator | `teamLeader` (true or false) | Team; the "Team leader" role is created the first time it is needed |
| DELETE | `/api/teams/:id/members/:personId` | staff | — | Team |

### 2.14 Request forms

Source: `modules/request-forms/request-forms.routes.ts`. Feature `approvals_forms` (the resolve route counts as `service_desk`).

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/request-forms/resolve` | staff | `serviceId?`, `subcategoryId?` | `{ fields }`: the questions to ask |
| GET | `/api/admin/request-forms` | admin | — | `{ services: [{ id, name, family, fieldCount, subcategories }] }` |
| GET | `/api/admin/request-forms/:scope/:id` | admin | `scope` = `service` \| `subcategory` | `{ fields, inherited, ... }` |
| PUT | `/api/admin/request-forms/:scope/:id` | admin | `fields` (≤ 30: `key, label, type, required, options?, help?`) | As GET |

### 2.15 Approvals

Source: `platform/approvals/approvals.routes.ts`. Feature `approvals_forms` (staff). Callers see only approvals where they are the approver or a substitute.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/me/approvals` | signed-in, own | `state` (`pending` \| `decided`) | `{ items, pending }` |
| GET | `/api/me/approvals/count` | signed-in, own | — | `{ pending }` |
| GET | `/api/me/approvals/:id` | approver or substitute | — | Approval with steps |
| POST | `/api/me/approvals/:id/approve` | approver whose answer is awaited | `comment?` | Approval; 409 if not awaited; 502 if iTop did not record it |
| POST | `/api/me/approvals/:id/reject` | as approve | `comment` (required) | Approval |
| GET | `/api/approvals/requests/:id` | staff who can read the request | — | `{ approval \| null }` |
| GET | `/api/portal/requests/:id/approval` | signed-in, own or own-organisation request | — | `{ approval \| null }` |
| POST | `/api/admin/approvals/notifications` | admin; needs `APP_BASE_URL` | — | `{ triggerId, approverEmailId, approverBellId, requesterRules }` (sets up iTop's approval mails; idempotent) |
| GET | `/api/admin/approvals/rules` | admin (platform operator once there are several customers) | — | `{ rules }`: each `{ id, name, description, workingHours, requestTypes, levels }` |
| GET | `/api/admin/approvals/rules/:id` | admin | — | One rule; 404 if none |
| GET | `/api/admin/approvals/rule-options` | admin | — | `{ requestTypes, workingHours, teams, teamLeadRole, mailConfigured }` for the editor |
| POST | `/api/admin/approvals/rules` | admin | `name, description?, workingHoursId, requestTypeIds (≤ 1000), levels (1–2: approvers, decision, timeLimitHours, onTimeout, standIn?)` | 201 with the rule; 400 for a duplicate name or unknown people, teams, request types or working hours; 409 when iTop has no approval extension |
| PUT | `/api/admin/approvals/rules/:id` | admin | As POST | The rule. Request types not listed are taken off the rule; listed ones are moved from any other rule |
| DELETE | `/api/admin/approvals/rules/:id` | admin | — | 204; takes the rule off its request types first |

Source of the rule routes: `platform/approvals/approval-rules.routes.ts`; the screen turns the choices into iTop's approver OQL and back (`approval-rules.oql.ts`), keeping any part it does not recognise as a read-only "set up elsewhere" item.

### 2.16 In-app notifications

Source: `platform/inbox/inbox.routes.ts`. The caller's own iTop in-app notifications (the bell).

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/me/notifications` | signed-in | `limit` (1–100), `unread?` | `{ items: [{ id, title, message, date, priority, read, record }], unread }` |
| GET | `/api/me/notifications/count` | signed-in | — | `{ unread }` |
| POST | `/api/me/notifications/:id/read` | own only | — | 204 |
| POST | `/api/me/notifications/read-all` | signed-in | — | `{ marked }` |

### 2.17 Self-service portal

Source: `platform/portal/portal.routes.ts`. Not licence-gated. iTop calls run as the service account, and the portal service is the access control: a user sees tickets where they are the caller; a user with the `Portal power user` profile sees their organisation's tickets. Anything else answers 404.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/portal/requests` | signed-in | `state` (`open` \| `closed`), `q`, `page`, `limit` | `{ items, total, page, pages }`, newest first |
| POST | `/api/portal/requests` | signed-in with a contact and organisation; service must be in the organisation's contracts | `title`, `description`, `serviceId?`, `subcategoryId?`, `urgency?`, `answers?` | 201 request detail (origin `portal`) |
| GET | `/api/portal/requests/:id` | in scope | — | Detail with public log and allowed actions (`close`, `reopen`, `cancel`) |
| POST | `/api/portal/requests/:id/comments` | in scope | `message` | Detail |
| POST | `/api/portal/requests/:id/close` | in scope, when allowed | `satisfaction?` (1–4), `comment?` | Detail |
| POST | `/api/portal/requests/:id/cancel` | in scope, when allowed | `reason` | Detail |
| POST | `/api/portal/requests/:id/reopen` | in scope, when allowed | `message` | Detail |
| GET | `/api/portal/requests/:id/attachments` | in scope | — | `{ items, total, item }` |
| POST | `/api/portal/requests/:id/attachments` | in scope | multipart `file` (≤ 32 MiB) | 201 attachment |
| GET | `/api/portal/requests/:id/attachments/:attachmentId` | in scope | — | File download |
| GET | `/api/portal/catalog` | signed-in | — | `{ services: [{ id, name, description, family, subcategories }] }` from the organisation's contracts |
| GET | `/api/portal/request-form` | signed-in; item in the catalogue | `serviceId`, `subcategoryId?` | `{ fields }` |
| GET | `/api/portal/faqs` | signed-in; published only | `q?` | `{ items }` (up to 200) |
| GET | `/api/portal/faqs/:id` | signed-in; published only | — | FAQ |
| POST | `/api/portal/faqs/:id/feedback` | signed-in; one vote per login | `helpful`, `comment?` | `{ yes, no, score }` |
| GET | `/api/portal/profile` | signed-in | — | `{ firstName, lastName, email, phone, mobilePhone, function, organization }` |
| PATCH | `/api/portal/profile` | signed-in | `phone?`, `mobilePhone?` | Profile |

### 2.18 Administration

All paths under `/api/admin/` need an administrator.

**Users, MFA and sign-in audit** — `platform/admin/users.routes.ts`, `platform/auth/mfa.routes.ts`. With tenancy, a customer administrator cannot grant the Administrator profile or change another administrator. Adding an agent profile checks the licence seat limit.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/users` | admin | `q?`, `page`, `limit` | Paged user summaries |
| GET | `/api/admin/profiles` | admin | — | `{ profiles: [{ id, name, description, grantable }] }` |
| GET | `/api/admin/users/:id` | admin | — | User with profiles, allowed organisations, language |
| POST | `/api/admin/users` | admin; seat limit | `type` (`local` \| `ldap` \| `external`), `login`, `password?`, `contact`, `profileIds`, `allowedOrgIds?`, `language?` | 201 user |
| PATCH | `/api/admin/users/:id` | admin; seat limit | `status?`, `profileIds?`, `allowedOrgIds?`, `contactId?`, `language?` | User |
| POST | `/api/admin/users/:id/password` | admin | `password` | `{ ok: true }`; ends the user's other sessions |
| DELETE | `/api/admin/users/:id/mfa` | admin | — | 204; the user enrols again at next sign-in; audited |
| GET | `/api/admin/sign-in-audit` | admin | `limit` (1–500), `before?`, `login?` | `{ entries }`, newest first |

**Notification rules** — `platform/admin/notifications.routes.ts` (iTop triggers and email actions). With tenancy, a customer's administrators have these while the platform has only one customer; with several, only a platform operator does.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/notifications/rules` | admin | — | `{ rules }` |
| GET | `/api/admin/notifications/rules/:id` | admin | — | Rule: event, email, in-app message |
| GET | `/api/admin/notifications/options` | admin | `recordType?` | Record types, states and fields for the editor |
| POST | `/api/admin/notifications/rules` | admin | `name`, `event` (created, updated, state entered or left, SLA threshold), `email` (to, cc, subject, body, status `on` \| `test` \| `off`), `inApp?` | 201 rule |
| PUT | `/api/admin/notifications/rules/:id` | admin | as create | Rule |
| PATCH | `/api/admin/notifications/rules/:id/status` | admin | `status` | Rule |
| DELETE | `/api/admin/notifications/rules/:id` | admin | — | 204 |
| GET | `/api/admin/notifications/sent` | admin | — | `{ sent }`: the last 50 emails iTop sent |

**Data-quality audit** — `platform/admin/audit.routes.ts`. Feature `audit_sync`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/audit` | admin | — | `{ domains, categories }` |
| GET | `/api/admin/audit/options` | admin | — | `{ recordTypes }` |
| POST | `/api/admin/audit/categories/:id/run` | admin | — | `{ total, failing, percentOk, status, rules, ... }` |
| POST | `/api/admin/audit/rules/:id/run` | admin | — | Category result for that rule |
| GET | `/api/admin/audit/categories/:id` | admin | — | Category with editable conditions |
| POST | `/api/admin/audit/categories` | admin | `name`, `recordType`, `conditions?`, `tolerance?`, `domains?` | 201 category |
| PUT | `/api/admin/audit/categories/:id` | admin | as create | Category |
| DELETE | `/api/admin/audit/categories/:id` | admin | `withRules?` | `{ deletedRules }`; 409 when it has rules and `withRules` is not `true` |
| GET | `/api/admin/audit/rules/:id` | admin | — | Rule |
| POST | `/api/admin/audit/rules` | admin | `categoryId`, `name`, `lists` (`faulty` \| `valid`), `conditions?` | 201 rule |
| PUT | `/api/admin/audit/rules/:id` | admin | as create | Rule |
| DELETE | `/api/admin/audit/rules/:id` | admin | — | 204 |
| POST | `/api/admin/audit/domains` | admin | `name`, `description?` | 201 domain |
| PUT | `/api/admin/audit/domains/:id` | admin | as create | Domain |
| DELETE | `/api/admin/audit/domains/:id` | admin | — | 204 |

**Auto-close** — `modules/auto-close/auto-close.routes.ts`. Feature `service_desk`. Per tenant.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/auto-close` | admin | — | `{ enabled, days, requests, incidents, remind, remindDaysBefore, mailConfigured, checkEveryMinutes, lastRun?, ... }` |
| PUT | `/api/admin/auto-close` | admin | `enabled`, `days` (1–365), `requests`, `incidents`, `remind`, `remindDaysBefore` | As GET |
| POST | `/api/admin/auto-close/run` | admin | — | `{ startedAt, finishedAt, outcomes, truncated, error? }` |

**Business hours** — `modules/business-hours/business-hours.routes.ts`. Feature `service_levels`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/business-hours` | admin | — | `{ available, coverageWindows, calendars, holidays, assignments }` |
| POST | `/api/admin/business-hours/coverage-windows` | admin | `name`, `description`, `intervals` (weekday, start, end) | 201 `{ id }` |
| PUT | `/api/admin/business-hours/coverage-windows/:id` | admin | as create | `{ ok }` |
| DELETE | `/api/admin/business-hours/coverage-windows/:id` | admin | — | `{ detached }` |
| POST | `/api/admin/business-hours/calendars` | admin | `name` | 201 `{ id }` |
| PUT | `/api/admin/business-hours/calendars/:id` | admin | `name` | `{ ok }` |
| DELETE | `/api/admin/business-hours/calendars/:id` | admin | — | `{ ok }` |
| POST | `/api/admin/business-hours/holidays` | admin | `name`, `date`, `calendarId` | 201 `{ id }` |
| PUT | `/api/admin/business-hours/holidays/:id` | admin | as create | `{ ok }` |
| DELETE | `/api/admin/business-hours/holidays/:id` | admin | — | `{ ok }` |
| PUT | `/api/admin/business-hours/assignments/:id` | admin | `coverageWindowId` (or `""`) for a contract-service line | `{ ok }` |

**Service levels and contracts** — `modules/service-levels/service-levels.routes.ts`. Feature `service_levels`.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/service-levels` | admin | — | `{ targets, slas, contracts, services, organizations }` |
| POST | `/api/admin/service-levels/targets` | admin | `name`, `requestType`, `priority`, `metric` (TTO \| TTR), `value`, `unit` | 201 `{ id }` |
| PUT | `/api/admin/service-levels/targets/:id` | admin | as create | `{ ok }` |
| DELETE | `/api/admin/service-levels/targets/:id` | admin | — | `{ ok }` |
| POST | `/api/admin/service-levels/slas` | admin | `name`, `description`, `providerId`, `targetIds` | 201 `{ id }` |
| PUT | `/api/admin/service-levels/slas/:id` | admin | as create | `{ ok }` |
| DELETE | `/api/admin/service-levels/slas/:id` | admin | — | `{ detached }` |
| POST | `/api/admin/service-levels/contracts` | admin | `name`, `customerId`, `providerId`, `status`, `startDate`, `endDate` | 201 `{ id }` |
| PUT | `/api/admin/service-levels/contracts/:id` | admin | as create | `{ ok }` |
| DELETE | `/api/admin/service-levels/contracts/:id` | admin | — | `{ ok }` |
| POST | `/api/admin/service-levels/contracts/:id/services` | admin | `serviceId`, `slaId` | 201 `{ id }` |
| PUT | `/api/admin/service-levels/contract-services/:id` | admin | `slaId` | `{ ok }` |
| DELETE | `/api/admin/service-levels/contract-services/:id` | admin | — | `{ ok }` |

**Data import and sync sources** — `modules/data-import/data-import.routes.ts`. Feature `import_export`; sync sources `audit_sync` and **platform operator only** (403 whenever a tenant is bound).

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/data-import/classes` | admin | — | `{ classes }`: what the wizard can import |
| POST | `/api/admin/data-import/read` | admin | `fileName`, `content` (base64 file, ≤ 10 MiB), `sheet?` | `{ fileName, kind, sheet?, sheets?, headingLine, headings, rows }` (nothing stored) |
| POST | `/api/admin/data-import/:class/preview` | admin | `columns`, `rows` (≤ 2,000), `keys`, `headingLine?`, `comment?` | `{ className, columns, keys, summary, rows }` (writes nothing) |
| POST | `/api/admin/data-import/:class/run` | admin; CI limit for CI classes | as preview | 201 report (kept for the tenant) |
| GET | `/api/admin/data-import/reports` | admin, own tenant | — | `{ reports }` |
| GET | `/api/admin/data-import/reports/:id` | admin, own tenant | `id` (UUID) | Report |
| GET | `/api/admin/data-import/reports/:id/download` | admin, own tenant | `id` (UUID) | CSV download |
| GET | `/api/admin/data-import/sync-sources` | operator | — | `{ sources }` |
| POST | `/api/admin/data-import/sync-sources` | operator | `name`, `targetClass`, `keys`, `columns`, reconciliation and delete policies, `fullLoadPeriodicity?` | 201 source |
| GET | `/api/admin/data-import/sync-sources/:id` | operator | — | Source with attributes and logs |
| PUT | `/api/admin/data-import/sync-sources/:id` | operator | as create (class fixed) | Source |
| DELETE | `/api/admin/data-import/sync-sources/:id` | operator | — | `{ ok }` |
| GET | `/api/admin/data-import/sync-sources/:id/logs/:logId` | operator | — | Run log |
| POST | `/api/admin/data-import/sync-sources/:id/run` | operator; CI limit | `columns` (one `primary_key`), `rows` (≤ 10,000), `simulate` (default true) | `{ simulated, counts, messages, log? }` |

**Email to ticket** — `modules/mail-intake/mail-intake.routes.ts`. Feature `service_desk`. One mailbox per installation.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/admin/mail-intake` | admin | — | `{ enabled, source?, address?, intervalSeconds?, lastRun?, totals }` |
| POST | `/api/admin/mail-intake/run` | admin | — | `{ startedAt, finishedAt, outcomes, error? }`; 409 when intake is off |

### 2.19 Tenants and branding

Source: `platform/tenancy/tenant.routes.ts`. Feature `multi_org` for the admin routes. A customer administrator manages only their own tenant (any other id is 404); a platform operator manages all of them and alone sets host names. With `TENANCY=off` every route except the list answers 404.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/branding` | public | — (tenant from host or user) | `{ branding: null }` or `{ branding: { tenantId, tenantName, productName?, accentColor?, logoUrl? } }` |
| GET | `/api/branding/logo/:tenant` | public | `tenant` (slug) | Image bytes, cached one day |
| GET | `/api/admin/tenants` | admin | — | `{ operator, tenants: [{ id, name, status }] }` |
| GET | `/api/admin/tenants/:tenant` | admin, own / operator | — | `{ id, name, status, hostnames, emailDomains, branding, orgs }` |
| PUT | `/api/admin/tenants/:tenant/branding` | admin, own / operator | `productName?`, `accentColor?` (`#rrggbb`), `logo?` (data URL) | Tenant view |
| PUT | `/api/admin/tenants/:tenant/email-domains` | admin, own / operator | `emailDomains: [{ domain, orgId }]` (replaces the list; public mail providers refused) | Tenant view |
| PUT | `/api/admin/tenants/:tenant/hostnames` | operator | `hostnames` (≤ 50) | Tenant view |
| GET | `/api/admin/tenants/:tenant/orgs` | admin, own / operator | — | `{ items }` |
| POST | `/api/admin/tenants/:tenant/orgs` | admin, own / operator | `name`, `code?`, `parentId?` | 201 organisation (added to the tenant) |
| PATCH | `/api/admin/tenants/:tenant/orgs/:id` | admin, own / operator | `name?`, `code?`, `status?` | Organisation |
| GET | `/api/admin/tenants/:tenant/teams` | admin, own / operator | — | `{ items }` with members |
| POST | `/api/admin/tenants/:tenant/teams` | admin, own / operator | `name`, `orgId`, `email?` | 201 team |
| PATCH | `/api/admin/tenants/:tenant/teams/:id` | admin, own / operator | `name?`, `email?`, `status?`, `memberIds?` (replaces members) | Team |
| GET | `/api/admin/tenants/:tenant/people` | admin, own / operator | `q?` | `{ items }` (up to 25) |

### 2.20 Licensing

Sources: `platform/licensing/licence.routes.ts`, `activation.routes.ts`, `desk.routes.ts`. **Registered only when `LICENSING` is `warn` or `enforce`.** Licence routes are exempt from read-only mode.

| Method | Path | Access | Main inputs | Response |
|---|---|---|---|---|
| GET | `/api/licence/status` | signed-in | — | `{ mode, state, readOnly, edition, features, expiresAt, daysLeft, banners, ... }` |
| POST | `/api/licence/check` | admin (handler check) | `text` (.lic), `confirmOlder?`, `acceptEula?` | `{ ok, message?, summary?, changes, older }` — nothing saved |
| PUT | `/api/licence` | deployed: admin; multi-tenant: operator on the customer's site | as check | Install result |
| GET | `/api/licence` | admin | — | `{ status, summary, usage, history, canInstall, deployment, installation, activation, eula }` |
| POST | `/api/licence/eula` | admin | — | 204 (agreement accepted) |
| GET | `/api/licence/usage-report` | admin | `from`, `to` | Signed JSON usage report (download) |
| POST | `/api/licence/activation-request` | admin; deployed installations only | `orderRef?`, `acceptEula?` | `{ mode: "offline" \| "online", request?, installed, message }` |
| GET | `/api/platform/licences` | operator | `customer?` | `{ canIssue, licences, renewals }` |
| GET | `/api/platform/licences/:id/file` | operator | `id` (`ARC-dddd-dddddd`) | `.lic` file download |
| POST | `/api/platform/licences` | operator; needs a signer (KMS) | customer, type, edition, deployment, binding, seats, packs, `newTenant?` | 201 `{ licence, text, installed, tenantCreated }` |
| POST | `/api/platform/licences/:id/reissue` | operator; needs a signer | `reason`, changed terms | 201 `{ licence, text, installed }` |
| POST | `/api/platform/licences/:id/revoke` | operator | `reason` | Register row (revoked) |

## 3. The upstream iTop API

The BFF is the only client of iTop. It uses:

| iTop endpoint | Used for | BFF code |
|---|---|---|
| `webservices/rest.php` — `core/get`, `core/create`, `core/update`, `core/delete`, `core/apply_stimulus`, `core/get_related`, `core/check_credentials`, `list_operations` | All reads and writes | `backend/src/itop/client.ts` |
| `webservices/export-v2.php` | CSV, Excel and PDF exports | `platform/transfer/transfer.service.ts` |
| `webservices/import.php` | CSV import | same |
| `synchro/synchro_import.php` | Data Synchro runs | `modules/data-import/sync-sources.service.ts` |
| `env-production/approval-base/approve.php` | Recording an approver's decision | `platform/approvals/approvals.service.ts` |

The complete inventory of iTop's own endpoints (REST verbs, export, import, synchro, UI and portal routes, login flows) with file and line references into the vendored `iTop/` is kept in a separate document, **"iTop Backend API Reference"**, maintained alongside this set. The quirks the BFF absorbs are explained in [backend/README.md, "What this layer is actually for"](../../backend/README.md#what-this-layer-is-actually-for).

## Related documents

- [01-product.md](01-product.md) — what the product is
- [02-design.md](02-design.md) — design system
- [03-architecture.md](03-architecture.md) — request pipeline, tenancy, licensing gates
- [04-database.md](04-database.md) — what the routes read and write
- [06-agents.md](06-agents.md) — the AI behind `rca-draft`
- [07-project-implementation.md](07-project-implementation.md) — delivery
- [08-setup.md](08-setup.md) — settings named here
- [09-features.md](09-features.md) — the features behind the routes
- [10-authentication-security.md](10-authentication-security.md) — sign-in, sessions, MFA, SSO
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md) — a proposed AI-assistant interface over this API
- [12-integrations.md](12-integrations.md) — external systems
- [13-testing-qa.md](13-testing-qa.md) — API checks and end-to-end tests
- [14-debugging.md](14-debugging.md) — reading errors and logs
