# TM-02: BFF (API, sign-in, sessions, tenancy, licensing)

**Owner:** Backend lead · **Scope:** `backend/src/` (app, core, config,
platform; business modules when they add routes) · **Last reviewed:**
2026-12-04 (initial draft, `0e494ffe`)

## What it is

The Node.js / Fastify service the browser talks to. It signs people in,
holds sessions server-side, decides what each person may do, keeps tenants
apart, enforces the licence, and calls the system of record as the signed-in
person. It is the main trust boundary of the product.

**Entry points:** every `/api/*` route (session cookie); `/api/public/v1/*`
(API tokens, TM-05); webhook and Teams callbacks (TM-05); `/health`,
`/health/upstream` (internal only). Operator CLIs in the container
(`npm run tenants`, `licence`, `data`).
**Assets:** user credentials and MFA secrets; sessions; every customer
record (via the system of record); tenant boundaries; licence keys and the
installation's report key; `SESSION_SECRET`.

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Password guessing / credential stuffing | 5 failures per account or 10 per address in 15 min, then a 15-min block; sign-in audit | `backend/src/core/rate-limiter.ts`, `platform/auth/sign-in-audit.ts` |
| S | Stolen password used alone | TOTP MFA (can be required); SSO through the customer's IdP with its MFA; 10 single-use recovery codes, stored hashed | `platform/auth/mfa.service.ts`, `sso.service.ts` |
| S | Session hijack / fixation | 256-bit random ids, new id at sign-in, `HttpOnly` + `Secure` + `SameSite=Lax`, idle (60 min) and absolute (12 h) limits, server-side store | `platform/auth/session.store.ts`, `session.mysql.ts`, `config/env.ts` |
| S | Password-reset link abuse | Single-use 256-bit tokens, stored hashed, short expiry; same response for unknown accounts | `platform/auth/password-reset.service.ts`, `reset-token.store.ts` |
| T | CSRF on state-changing routes | `SameSite=Lax` plus `Origin` check against `CORS_ORIGINS` | `backend/src/core/cors.ts` |
| T | Injection into queries to the system of record | All values quoted with `quoteString` / `escapeLikeTerm`; zod schemas validate every body, query and path | `backend/src/itop/oql.ts`, `*.schemas.ts` |
| T | Mass assignment: writing fields a person may not | Writes are restricted to the schema's writable fields per class; lifecycle rules checked; the system of record re-checks as the person | `backend/src/schema/load.ts`, `platform/objects/` |
| R | A user denies an action | Every write runs as the person, so the record's history names them; request log with request id; sign-in and MFA audit; staff-access log | `backend/src/app.ts`, `platform/tenancy/staff-access.ts` |
| I | One tenant reads another tenant's records (ids guessed, search, export, pickers) | Single enforcement point rewrites every query to the tenant's organisations and checks every write; cross-tenant leak tests on every build | `platform/tenancy/scoped-client.ts`, `oql-scope.ts`; `backend/test/tenancy.test.ts` |
| I | Secrets or personal data in logs | Request log records method, route, status, timing, request id; no bodies, cookies or passwords | `backend/src/app.ts` |
| I | Error messages leak internals | Errors mapped to plain public text; upstream errors not passed through | `backend/src/core/errors.ts`, `public-text.ts` |
| I | Session data or MFA secrets read from the database | Session data and secrets sealed with a key derived from `SESSION_SECRET` | `platform/auth/seal.ts` |
| D | Expensive calls (exports, dashboards, AI) exhaust the service | Concurrency lanes and a call gate to the system of record; export/import limits (2,000 rows import, 10 MB); AI budgets per tenant and per user | `backend/src/itop/lanes.ts`, `call-gate.ts`; `platform/ai-budget/` |
| E | A user calls an admin route directly | Admin guard on every `/api/admin/*` route; profile checks; licence feature gating per route and per class | `platform/admin/`, `platform/licensing/editions.ts` (`ROUTE_FEATURES`, `CLASS_FEATURES`) |
| E | Tenant admin escalates to platform operator | Platform routes require `PLATFORM_LOGINS`; tenant admin service scoped to its tenant; e2e tenant-admin test | `platform/tenancy/tenant-admin.service.ts`; `scripts/e2e-tenant-admin.mjs` |
| E | Licence tampered to unlock features | Licences signed (Ed25519 via KMS) and verified; read-only mode on expiry; revocation list | `platform/licensing/` |

## Open

| # | Item | Owner |
|---|---|---|
| B1 | `CORS_ORIGINS` defaults to `*` in development; the production checklist requires the real origin — add a start-up refusal when `NODE_ENV=production` and it is `*` | Backend lead |
| B2 | Rate limiter is per process, in memory; if the BFF is ever scaled out it must move to a shared store | Backend lead |
| B3 | Repeat SEC-11 ASVS assessment after the tenancy and licensing changes of December 2026 | Security lead |
