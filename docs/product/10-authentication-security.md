# Authentication and security

**Audience:** management, customers' IT and security teams, engineers, auditors · **Last updated:** 2026-12-03 · **Based on commit** 711c578a

## At a glance

- **Everyone signs in to Arcus ITSM, never to iTop.** iTop, the system of record, has no public address. Only the Arcus server (the BFF) can reach it.
- **Three ways in:** a password, single sign-on with the customer's identity provider (for example Microsoft Entra ID), and an emergency "break-glass" account for when single sign-on is down.
- **Two-step sign-in (MFA) is on for staff by default.** Staff confirm a password sign-in with a code from an authenticator app. With single sign-on, the identity provider's own MFA is used.
- **Staff act as themselves.** Every action an agent takes runs in iTop under their own account, so iTop's permissions apply and iTop's history shows their name.
- **Customers are kept apart.** On a shared platform, each customer (tenant) sees only its own organisations' records, enforced at one central point in the server.
- **Sessions are protected.** The session cookie cannot be read by page scripts, expires after an hour idle or 12 hours in total, and sessions stored in the database are encrypted.
- **Security is checked on every build.** Secret scanning, dependency and infrastructure scanning, static analysis and container image scanning run before any release; a person approves every production deploy.
- **A security review before go-live** found 14 issues, including one critical. All 14 are fixed and covered by tests.
- **Some hardening is still open**, for example a web application firewall, a general API rate limit, and encrypting the last network hop. See [Known gaps and recommendations](#known-gaps-and-recommendations).

## Contents

1. [The security model in one picture](#the-security-model-in-one-picture)
2. [Sign-in methods](#sign-in-methods)
3. [Sessions](#sessions)
4. [Passwords: change and reset](#passwords-change-and-reset)
5. [Authorisation](#authorisation)
6. [Request protections](#request-protections)
7. [Secrets management](#secrets-management)
8. [Build and supply-chain security](#build-and-supply-chain-security)
9. [Data protection](#data-protection)
10. [Audit trails](#audit-trails)
11. [Licensing integrity](#licensing-integrity)
12. [Security review findings](#security-review-findings)
13. [Known gaps and recommendations](#known-gaps-and-recommendations)
14. [Related documents](#related-documents)

---

## The security model in one picture

```mermaid
flowchart LR
    U["Browser<br/>Arcus web app"] -->|"HTTPS"| CDN["CloudFront (AWS)<br/>or Azure Front Door (IRAOPS)"]
    CDN -->|"HTTP, only from the CDN"| WEB["nginx web container<br/>page, CSP, strips X-Arcus-Remote-User"]
    WEB -->|"/api/"| BFF["BFF (Fastify)<br/>sign-in guard, tenant guard, validation"]
    BFF -->|"REST as the user<br/>(internal network)"| ITOP["iTop 3.4<br/>REST endpoints only"]
    BFF --> BDB[("MySQL arcus_bff<br/>sealed sessions, MFA, audit")]
    ITOP --> IDB[("MySQL itop")]
    BFF -.->|"OIDC"| IDP["Identity provider"]
    BFF -.->|"SMTP over TLS"| MAIL["Mail server"]
    BFF -.->|"HTTPS, on request"| AI["Claude API or Bedrock"]
```

Trust boundaries:

| Boundary | Control |
|---|---|
| Internet → CDN | TLS; HTTP is redirected to HTTPS (`deploy/aws/terraform/cdn.tf`, `deploy/azure/terraform/frontdoor.tf`) |
| CDN → server | The server's firewall admits only the CDN (CloudFront on AWS, `AzureFrontDoor.Backend` on Azure); no SSH port is open |
| Web → BFF | Same origin, so the session cookie is first-party; nginx blanks the single sign-on header |
| BFF → iTop | iTop has no published port; its Apache serves only the REST, export and import endpoints (`docs/deployment.md`, "Locked down") |
| BFF → outside services | Credentials stay in the BFF's environment; the browser never sees them |

## Sign-in methods

Accounts are iTop's own (`UserLocal`, `UserLDAP`, `UserExternal`), so there is one user list. All methods end in the same session cookie. Code: `backend/src/platform/auth/`.

| Method | Who | Second factor | Status |
|---|---|---|---|
| **Password** (`POST /api/auth/login`) | Everyone, unless `PASSWORD_SIGN_IN` narrows it to `portal` (end users and break-glass) or `break-glass` | Authenticator code (TOTP) for staff with `MFA_REQUIRED=staff` (default), for administrators only with `admin`, never with `off`; always for anyone who has enrolled | ✅ Built |
| **Single sign-on** (OpenID Connect) | Anyone whose email the identity provider vouches for and who has exactly one enabled iTop account with that email | The identity provider's MFA, read from the `amr` claim (`SSO_MFA`) | ✅ Built |
| **Break-glass** | iTop `UserLocal` administrators listed in `BREAK_GLASS_LOGINS` | Authenticator code, always | ✅ Built |
| **Self-registration** (portal) | End users at an email domain a tenant claims (`SELF_REGISTRATION=on`) | Proved by the mailed set-password link | ✅ Built |
| LDAP accounts | Checked by iTop's `check_credentials` like any password | As for passwords | ✅ Built (through iTop) |
| Passkeys / WebAuthn, SAML | — | — | ❌ Not built |

### Password sign-in with MFA

```mermaid
sequenceDiagram
    actor S as Staff member
    participant UI as Web app
    participant BFF as BFF
    participant ITOP as iTop
    S->>UI: Login and password
    UI->>BFF: POST /api/auth/login
    BFF->>BFF: Rate-limit check (address and login)
    BFF->>ITOP: core/check_credentials, read profiles and organisations
    ITOP-->>BFF: Valid, staff account
    BFF-->>UI: mfa step verify or enrol, short pending session (10 min)
    S->>UI: Authenticator code
    UI->>BFF: POST /api/auth/mfa/verify
    BFF->>BFF: Check code (once per time step, 30 s drift allowed)
    BFF-->>UI: New session cookie, signed in
```

Nothing runs as the user until the code is given; a pending session reaches only `/api/auth/mfa/*`.

**MFA details** (`mfa.service.ts`, `mfa.store.ts`, `totp.ts`):

- Enrolment shows a secret and QR code; confirming it returns **10 recovery codes**, once.
- A code works once (its time step is recorded), with 30 seconds of clock drift either way. A recovery code works once.
- After 5 wrong codes the sign-in starts over; more than 10 wrong codes per login in 15 minutes returns 429.
- Administrators can remove a user's authenticator (lost phone) with `DELETE /api/admin/users/:id/mfa`; the user is signed out and enrols again at the next sign-in.
- Enrolments are kept by the BFF (iTop has nowhere to keep them): tables `bff_mfa` and `bff_mfa_recovery`, the secret sealed with AES-256-GCM and bound to the account, recovery codes stored only as SHA-256.

### Single sign-on

`sso.service.ts`, `sso.routes.ts`, using `openid-client`:

- Authorization Code flow with **PKCE (S256)**, `state` and `nonce`. The ID token's signature, issuer, audience, expiry and nonce are checked.
- The flow's state travels in a 10-minute cookie sealed with `SESSION_SECRET`, so any BFF instance can take the callback.
- `returnTo` must be a path on Arcus's own site (no open redirect).
- **Matching:** the first configured email claim holding an address (`email` is skipped when `email_verified` is false) must match the email of exactly one enabled iTop account whose person is active. Unknown, disabled, inactive and ambiguous are refused with a reason. Only with self-registration on does an unknown address at a claimed domain get a **portal** account; staff accounts are never created this way.
- **Staff MFA** (`SSO_MFA`): `idp-or-totp` (default) trusts the identity provider when `amr` shows MFA and otherwise asks for Arcus's own code; `idp` refuses without it; `off` relies on the provider's policy.
- **How staff act as themselves without a password:** their account is a `UserExternal`, and the BFF sends their login in a header (`ITOP_EXTERNAL_AUTH_HEADER`, for example `X-Arcus-Remote-User`) that iTop's "external" login trusts. This is safe only because iTop is reachable from the BFF alone and every proxy strips that header from incoming requests (the bundled nginx does). See [Known gaps](#known-gaps-and-recommendations).
- Issuers must use `https://` (`OIDC_ALLOW_HTTP=true` exists only for the local test identity provider).

Setup for Microsoft Entra ID, including what IT must provide: `backend/README.md`, "Single sign-on and MFA".

### Break-glass

A `UserLocal` administrator in `BREAK_GLASS_LOGINS`, for when the identity provider is down. Password plus a mandatory authenticator code, allowed whatever `PASSWORD_SIGN_IN` says. **Every request** a break-glass session makes is written to the sign-in audit log with its outcome (`auth.routes.ts`).

## Sessions

| Property | Value | Source |
|---|---|---|
| Session id | 256 random bits, URL-safe; a new id at every sign-in (no fixation) | `session.store.ts` |
| Cookie | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` = the maximum lifetime, `Secure` when `COOKIE_SECURE=true` (set in production) | `sign-in.flow.ts` |
| Idle timeout | `SESSION_IDLE_MINUTES`, default 60 (5 to 1,440) | `env.ts` |
| Maximum lifetime | `SESSION_MAX_HOURS`, default 12 (1 to 720) | `env.ts` |
| Pending MFA session | 10 minutes, reaches only the MFA routes | `sign-in.flow.ts` |
| Storage | `memory` (default: lost on restart, one BFF instance only) or `mysql` (shared, survives restarts; production uses it) | `SESSION_STORE` |
| Sign-out everywhere | On password reset, account disabled, profiles or status changed, account linked to another person, MFA removed | `sessions.deleteForUser` callers |

**What a session holds.** iTop's REST API needs credentials on every call and has no token login installed, so a staff session that signed in with a password holds that user's iTop password. A staff session from single sign-on holds no password (it uses the external-login header). End-user sessions do not call iTop as the user at all.

**How a stored session is protected** (`session.mysql.ts`, table `bff_sessions` in the BFF's own database, not iTop's):

1. The row key is a **SHA-256 of the session id**, so reading the table yields no usable cookie.
2. The session contents are **sealed with AES-256-GCM** under a key derived (scrypt) from `SESSION_SECRET`, which lives in the server's environment, never in the database. `SESSION_SECRET` must be at least 32 characters.
3. The seal is **bound to its row** (the id hash and user id are authenticated data), so copying another user's sealed data into one's own row does not open it.
4. A row that does not decrypt (tampered with, or the secret changed) is treated as no session.

The same sealing (`seal.ts`) protects MFA secrets, the single sign-on state cookie, and the installation's licence-report key.

## Passwords: change and reset

| Flow | Rules | Status |
|---|---|---|
| Change own password (`POST /api/auth/password`) | Current password required (a wrong one counts towards the sign-in limit); new password at least 8 characters in the BFF, plus whatever iTop's own policy requires | ✅ Built |
| Forgot password (`POST /api/auth/forgot-password`, `/reset-password`) | On once `SMTP_HOST` is set. Same answer whether or not the account exists. Only enabled local accounts with an email get a link. 256 random bits, carried in the URL fragment (never sent to a server), stored only as SHA-256, single use, expires after `PASSWORD_RESET_MINUTES` (default 30), replaced by a newer request. A reset signs the account out everywhere. Mail is sent only over TLS (`SMTP_REQUIRE_TLS`). LDAP and external accounts are not reset here. | ✅ Built |
| Administrator sets a password (`/api/admin/users`) | 8+ characters; a tenant's administrator cannot change another administrator's account | ✅ Built |

Code: `password-reset.service.ts`, `reset-token.store.ts`, `auth.service.ts`.

## Authorisation

Several independent layers decide what a request may do. Each must allow it.

```mermaid
flowchart TB
    R["Request"] --> G{"Sign-in guard<br/>(auth.routes.ts)"}
    G -->|"no session"| X1["401"]
    G -->|"end user outside /api/portal, /api/me, /api/auth"| X2["403"]
    G -->|"/api/admin without Administrator"| X3["403"]
    G --> L{"Licence guards<br/>(edition, read-only, limits)"}
    L -->|"feature not in edition, licence read-only, limit reached"| X4["403 LICENCE_*"]
    L --> T{"Tenant guard<br/>(TenantScopedClient)"}
    T -->|"record outside the tenant"| X5["404"]
    T --> I{"Who calls iTop"}
    I -->|"staff"| S["iTop as the user:<br/>profiles and allowed organisations"]
    I -->|"end user"| P["Service account, narrowed by<br/>PortalService portal scopes"]
```

### Roles

| Role | How it is defined | What it can reach |
|---|---|---|
| **End user** | iTop "Portal user" profile (optionally "Portal power user") | Only `/api/portal/*`, `/api/me/*`, `/api/auth/*` and the licence status. Their own tickets (or their organisation's, for power users), the catalogue from their organisation's contracts, published FAQs. |
| **Agent / staff** | Any non-portal iTop profile (Service Desk Agent, Problem Manager, Change Manager and so on) plus "REST Services User", which the user-admin screen adds automatically | The staff API. iTop applies their profiles and allowed organisations to every read and write. Lifecycle buttons follow iTop's stimulus rights (`backend/src/shared/stimulus-rights.ts`). |
| **Administrator** | iTop "Administrator" profile | Everything above plus `/api/admin/*`: users and profiles, MFA resets, the sign-in audit, notifications, data-quality audit, imports, assignment rules, change and knowledge settings, organisation admin |
| **Tenant administrator** | An administrator whose account belongs to a tenant | Their own tenant only (another tenant's id is a 404). Cannot grant or remove Administrator, and cannot change another administrator's account. |
| **Platform operator** | Login listed in `PLATFORM_LOGINS` | Unscoped on the platform's own address: all tenants, host names, the licence desk (`/api/platform/licences*`) |
| **Break-glass** | Login in `BREAK_GLASS_LOGINS` | As an administrator; every request audited |
| **Service account** | `ITOP_USER`: iTop Administrator + REST Services User | Used by the BFF for sign-in lookups, user admin, the portal and password resets. The iTop client **refuses** any call with no staff user behind it unless the code explicitly says it runs as the service account (`backend/src/itop/client.ts`). |

### Staff and end users

- **Staff** call iTop with their own credentials, so iTop is the authority on what they may see and change, and its history shows their name.
- **End users** are refused by iTop's REST API, so the BFF serves them through the service account. `PortalService` is then the access control: it applies iTop's own portal scopes and re-reads every ticket inside that scope before any write. Comments are written in the end user's name.

### Edition and licence gates

With `LICENSING=enforce`, three doors are gated for staff (end users never are): business modules, platform routes (`ROUTE_FEATURES` in `editions.ts`), and record classes (`CLASS_FEATURES`). A refusal is `403 LICENCE_FEATURE`. A read-only or invalid licence refuses any change by staff with `403 LICENCE_READ_ONLY`; reads and exports always work. With `warn`, nothing is refused and the would-be refusal is recorded. Details: `backend/README.md`, "Licensing".

### Tenancy and organisation scoping

With `TENANCY=on`, one platform serves several customers (`backend/src/platform/tenancy/`):

- The tenant for a request is decided in the sign-in guard from the host name and the user. On a tenant's domain, only its own users can sign in. A user no tenant claims is refused (except platform operators). A disabled tenant is refused.
- **One enforcement point:** every service reaches iTop through `TenantScopedClient`. Every read is rewritten to `SELECT … WHERE id IN (<query>) AND <tenant condition>`, so another tenant's record is simply not found, even by a guessed id. Updates, deletes and transitions use the same scoped key. Creates and updated fields are checked so every organisation and reference points inside the tenant. Impact graphs are trimmed. Exports are scoped. Imports run only as a user iTop itself limits to the tenant.
- Shared reference data (brands, models, FAQs, profiles, audit rules) is readable by every tenant and changed only by the platform operator. Platform configuration and unknown classes are refused.
- `npm run e2e:tenancy` proves two test tenants cannot reach each other's records.

Without tenancy, iTop's own "allowed organisations" on each account still apply to staff.

## Request protections

| Protection | What it does | Where |
|---|---|---|
| Route-based guard | Decisions use the matched route (`/api/admin/users/:id`), not the raw URL, so percent-encoded paths cannot slip past; unmatched URLs get a 404 that reveals nothing | `auth.routes.ts` |
| Origin check | A state-changing request whose `Origin` is not allow-listed is refused (403). With `CORS_ORIGINS=*` it must at least come from the server's own host | `auth.routes.ts` |
| CORS | Explicit allow-list (`CORS_ORIGINS`); credentials are allowed only for listed origins. Production sets the app's own address. | `core/cors.ts` |
| CSRF | `SameSite=Lax` cookie plus the origin check | `sign-in.flow.ts`, `auth.routes.ts` |
| Rate limits | See the table below | `core/rate-limiter.ts` |
| Input validation | Every body, query and path is parsed with a zod schema; failures are 400 | `core/validate.ts`, `*.schemas.ts` |
| Size limits | 1 MB request bodies; 32 MiB attachments; 10 MB imports | `app.ts`, attachment and import services |
| OQL injection | iTop's REST API has no bind parameters. Every literal goes through `quoteString` (matching iTop's lexer), `LIKE` terms get a second escape, every class and attribute name is checked against the compiled schema (`assertIdentifier`), ids are integers. Raw `?oql=` from clients is refused. | `backend/src/itop/oql.ts` |
| Security headers (API) | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `CSP: default-src 'none'; frame-ancestors 'none'; sandbox`, `Cross-Origin-Resource-Policy: same-site`, `Cache-Control: no-store` | `core/security-headers.ts` |
| Security headers (page) | CSP with `script-src 'self'` (no inline script), `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`; `Permissions-Policy` turning off camera, microphone and location; `X-Frame-Options`, `nosniff` | `frontend/nginx/default.conf.template` |
| Error hygiene | 5xx answers carry a fixed message, no internal details; the full error is logged | `app.ts` |
| Output safety | iTop's HTML is rendered as text in the app, never as markup; CSV exports defuse spreadsheet formulas; page-like uploads (HTML, SVG, JS) are served as opaque bytes | `frontend/src/features/incidents/lib/itop-text.ts`, transfer and attachment services |
| Client address | Read from `X-Forwarded-For` only as far as `TRUST_PROXY` allows (a hop count is best) | `env.ts` |
| Request ids | Never taken from the client | `app.ts` |
| No retry on writes | Only reads are retried, so a lost response cannot duplicate a record | `backend/src/itop/client.ts` |

**Rate limits** (all per BFF instance, in memory, 15-minute windows):

| What | Limit | Answer |
|---|---|---|
| Failed sign-ins | 10 per client address, 5 per login; checked before iTop is asked; a success clears the login's count | 429 with `Retry-After` |
| Wrong MFA codes | 5 restart the sign-in; more than 10 per login | 429 |
| Forgot password | 10 per address; 3 per account | 429 per address; silent per account |
| Self-registration | 5 per address | 429 |
| All other API calls (including exports and AI drafts) | None | — |

## Secrets management

No secret is in the repository. Production secrets are generated by the settings scripts, stored encrypted by the cloud provider, never printed, and written into the server's environment files at each deploy (`deploy/aws/server/deploy.sh`, `deploy/azure/server/deploy.sh`). Locally they live in `backend/.env`, which Git ignores; `backend/.env.example` lists every setting with blank secrets.

| Secret | Purpose | AWS (Arcus ITSM) | Azure (IRAOPS) |
|---|---|---|---|
| `ITOP_PASSWORD` | The BFF's iTop service account | SSM Parameter Store SecureString, `…/prod-env/` | Key Vault, `prod--` prefix |
| `SESSION_SECRET` | Seals sessions, MFA secrets, SSO state, the installation key | SSM SecureString | Key Vault |
| `SESSION_DB_PASSWORD` | The BFF's database account | SSM SecureString | Key Vault |
| `MYSQL_ROOT_PASSWORD`, `ITOP_DB_PASSWORD` | Database accounts | SSM SecureString, `…/itop-env/` | Key Vault, `itop--` prefix |
| `ITOP_ADMIN_PASSWORD` | iTop's installer administrator (first sign-in, then set up MFA) | SSM SecureString | Key Vault |
| `OIDC_CLIENT_SECRET` | Single sign-on client (renew before the provider's expiry) | Set with `set-setting.ps1 -Secret` | Set with `set-setting.ps1` |
| `SMTP_PASSWORD`, `ITOP_SMTP_PASSWORD` | Outgoing mail | SSM SecureString | Key Vault |
| `MAIL_INTAKE_IMAP_PASSWORD` or `MAIL_INTAKE_OAUTH_CLIENT_SECRET` | Email-to-ticket mailbox | SSM SecureString | Key Vault |
| `ANTHROPIC_API_KEY` or `AWS_BEARER_TOKEN_BEDROCK` | AI root-cause drafts | SSM SecureString | Key Vault |
| Licence signing key | Signs licences | AWS KMS; the private key never leaves KMS | The same KMS key, used through a federated AWS role (no stored AWS keys) |
| Image signing key | Signs container images | AWS KMS (when turned on) | Verified with the public key |

- **Access:** on AWS, Parameter Store under `/arcus-servicedesk/prod/`; the server has no SSH (Session Manager only). On Azure, the Key Vault is reachable only from the server and listed operator addresses; the VM uses its managed identity.
- **Rotation:** set the new value with `deploy/aws/scripts/set-setting.ps1` or `deploy/azure/scripts/set-setting.ps1`, then release. Rotating `SESSION_SECRET` signs everyone out, makes every MFA enrolment unreadable (users enrol again at their next sign-in), and loses the installation's licence-report key; plan it (see [Known gaps](#known-gaps-and-recommendations)). The schedule is below; procedures, owners and the customer-managed-key options are in [docs/operations/secret-rotation.md](../operations/secret-rotation.md).

### Rotation schedule

| Secret | Rotated | Also when | How, in short |
|---|---|---|---|
| Database account passwords and the database administrator password | every 12 months | someone with access leaves; suspected exposure | the database accepts old and new during the switch-over (`RETAIN CURRENT PASSWORD`), then the old one is discarded: no downtime. Tested with `ops/rotation/rotate-local.sh` |
| The engine service account (`ITOP_PASSWORD`) | every 12 months | same | new value, then release: the release sets it on the account and checks the sign-in |
| The engine administrator | every 12 months and after each break-glass use | same | changed in the product, then stored |
| `SESSION_SECRET` | only on an event (exposure, someone with access leaves), reviewed yearly | — | in a maintenance window: everyone signs in again, MFA is enrolled again, the licence is re-activated |
| Mail and mailbox passwords, single sign-on client secret | every 12 months, or before the provider's expiry | exposure | second credential at the provider, switch, revoke the old one |
| AI provider keys | every 90 days | exposure | new key, switch, revoke the old one |
| Licence and image signing keys (asymmetric, in KMS) | every 24 months | exposure | a new key with a new key id; the old one keeps verifying until retired (asymmetric keys cannot rotate automatically) |
| Backup encryption key (customer-managed KMS key, when key separation is on) | yearly, automatically | exposure | KMS rotates the key material; old backups stay readable |
| TLS certificates | renewed automatically by the cloud provider; your own certificate before expiry | key exposure | alarms 30 and 7 days before expiry |

**Bring your own key:** SaaS backups can be encrypted with a key in the customer's own AWS account (key separation, `backup_kms_key_arn`); on a deployed install the secrets stay in the customer's own key store and their backup system encrypts the backups with their key. See the operations document above.
- **Logs:** the logger redacts `authorization`, `cookie`, `auth_pwd` and `password` (`app.ts`); no logger call includes credentials.
- **Development keys:** the local licence key pair lives in `.licence-dev/` (Git-ignored) and is refused by production builds.

## Build and supply-chain security

Details and the risk-acceptance process: `security/README.md`. Pipeline: `deploy/aws/README.md`, "Security in the pipeline".

| Control | Tool | Runs | Blocks the release when | Status |
|---|---|---|---|---|
| Secret scanning (SEC-02) | gitleaks (whole history in GitHub CI) | Every PR, push to main, and the AWS build | Any finding | ✅ Built |
| Dependency scanning | Trivy `fs` on every `package-lock.json` and `composer.lock` | Same | Critical or high with a fix available | ✅ Built |
| Infrastructure as code | Trivy `config` on Terraform and Dockerfiles | Same | Critical or high | ✅ Built |
| Static analysis | Semgrep OSS, `p/default` rules | Same | Severity ERROR | ✅ Built |
| Image scanning (SEC-03) | Trivy on all three images | Before every push to the registry | Critical or high with a fix | ✅ Built |
| SBOM (SEC-04) | CycloneDX for backend, frontend and the three images | Every build; kept 180 days with the release | Never | ✅ Built |
| Image signing (SEC-05) | cosign with an AWS KMS key; the server verifies before starting a release | When `image_signing_enabled = true` | Unsigned, wrongly signed or swapped image | 🟡 Partly built: built and tested in CI, off in production until turned on |
| Manual approval | CodePipeline approval step, one per installation | Every deploy | A person rejects | ✅ Built |

Other measures: scanner downloads are pinned and checked against SHA-256 checksums; images install their base image's OS security fixes at build time; the BFF image carries no npm; GitHub Actions run with read-only repository permissions. Accepted risks are recorded in the repository with a reason and an expiry date, so they come back for review.

## Data protection

### What personal data is stored, and where

| Store | Personal data | Protection |
|---|---|---|
| iTop database (`itop`) | People (name, email, phone, organisation, location), user accounts, ticket text and logs, attachments, change history | Disk encryption (below); iTop hashes local account passwords |
| BFF database (`arcus_bff`) | Sessions (including a password-signed-in user's iTop password) | Sealed, AES-256-GCM, row-bound; key outside the database |
| | MFA secrets; recovery codes | Sealed; SHA-256 only |
| | Password-reset tokens | SHA-256 only |
| | Sign-in audit (login, client address, method, outcome) | Kept indefinitely (`bff_sign_in_audit`) |
| | Preferences, ticket drafts, tenants and branding, licence and usage records, platform configuration (`bff_documents`) | Disk encryption |
| BFF logs | Request lines; AI draft requests including redacted ticket text | Credential redaction; access per host |
| Backups | Daily database dumps: S3 for 90 days plus 14 daily disk snapshots (AWS); Azure Storage for 90 days plus 14 VM backups (Azure) | Provider encryption at rest |
| AI provider | Redacted ticket text and CMDB evidence, only when someone asks for a draft | See [06-agents.md](06-agents.md#data-residency-and-provider-terms) |

### Encryption in transit

| Hop | Encryption |
|---|---|
| Browser → CloudFront / Front Door | TLS; HTTP redirected to HTTPS |
| CloudFront / Front Door → server | **Plain HTTP** inside the provider's network, admitted only from the CDN (`origin_protocol_policy = "http-only"`, `forwarding_protocol = "HttpOnly"`) |
| Inside the server (web, BFF, iTop, MySQL) | Plain, on private Docker networks; nothing is published except the web container on the server |
| BFF → mail server | TLS required (`SMTP_REQUIRE_TLS`); IMAP over TLS |
| BFF → identity provider, AI provider, licence activation and revocation | HTTPS only |

### Encryption at rest

| Item | AWS | Azure |
|---|---|---|
| Server disk | EBS volume encrypted (`deploy/aws/terraform/server.tf`) | Managed disk with the platform's default encryption; encryption at host off (`deploy/azure/terraform/main.tf`) |
| Backups and pipeline files | S3 server-side encryption with S3-managed keys (customer-managed keys accepted as a later step, until 2027-11-23) | Azure Storage default encryption |
| Application-level | Sealed sessions and MFA secrets; hashed tokens and recovery codes | Same |

## Audit trails

| Trail | What it records | Where | Who can read it |
|---|---|---|---|
| iTop history | Every create, update, delete and transition, with the acting user's name (staff act as themselves) and a change comment (`ITOP_DEFAULT_COMMENT`) | iTop database; each record's **History** tab | Users who can open the record |
| Portal actions | Comments written in the end user's name; other portal writes recorded under the service account | iTop | As above |
| Sign-in audit | Every sign-in (method, second factor), refusal (reason, never the password), wrong code, MFA enrolment and reset, recovery-code use, and every request of a break-glass session | `bff_sign_in_audit` (never pruned) or memory (last 5,000); each entry also logged at warn with `audit: true` | Administrators: `GET /api/admin/sign-in-audit` |
| Licence events | Keys installed, state changes, clock warnings, tamper detected, refusals, terms accepted | `bff_licence_events` | Administrators (Licence page) |
| Licence register | Every licence issued, re-issued or revoked, who, when and why | BFF database (licence desk) | Platform operators |
| AI drafts | Requester, problem, model, redacted text sent; "drafted with AI, reviewed by …" on save | BFF log; iTop private log | Operations; record viewers |
| Platform configuration | Assignment rules, auto-close settings, change risk model and similar: only the **last** editor and time | `bff_documents.updated_by` | Administrators |

The **Audit** screen in the app is iTop's data-quality audit (rules that find incomplete or inconsistent records), not a security log.

## Licensing integrity

With licensing on (`LICENSING=warn` or `enforce`; the production settings scripts leave it off), Arcus checks a licence signed by Intertec. Code: `backend/src/platform/licensing/`.

- **Signatures:** licences are signed with RSA-PSS-SHA256 or Ed25519 in **AWS KMS** (`LICENCE_SIGNER=kms`); the private key never leaves KMS. The build trusts a fixed set of public keys (`licence.verify.ts`). A development key is refused by any production build, with no override.
- **Tamper and binding checks:** an edited licence, another tenant's or installation's licence, or a non-production key on a production installation puts the scope into evaluation mode and records an event. Deployed licences are bound to the installation id (a random UUID made on first start) and, in Kubernetes, the cluster id.
- **Clock checks:** a clock moved back by more than a day puts the scope in evaluation mode, and the highest time seen is used, so the term cannot be extended.
- **Signed documents:** activation requests and usage reports are signed with the installation's own Ed25519 key (private half sealed with `SESSION_SECRET`); revocation lists are signed by Intertec and refused if they do not verify.

Rollout and operations: `docs/licensing-go-live.md` and [08-setup.md](08-setup.md).

## Security review findings

The review before go-live (`docs/security-review.md`, 2026-10-21) covered the BFF and the web app; vendored iTop was out of scope. Every route, the guard, session handling, the iTop client and every place OQL is built were read, and each suspected hole was tried in tests and against a live BFF.

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Critical | Percent-encoded paths bypassed the guard and ran as the service account | ✅ Fixed: guard uses the matched route |
| 2 | High | Calls with no staff user fell back to the Administrator service account | ✅ Fixed: the iTop client refuses them |
| 3 | High | No limit on sign-in attempts | ✅ Fixed: per address and per login |
| 4 | Medium | `TRUST_PROXY=true` let a client choose its address | ✅ Fixed: hop count or proxy list |
| 5 | Medium | Raw `?oql=` on lists and exports | ✅ Fixed: refused with 400 |
| 6 | Medium | CSV formula injection | ✅ Fixed: formulas defused |
| 7 | Low–Medium | 5xx answers leaked internals | ✅ Fixed: fixed messages |
| 8 | Low | No security headers or page CSP | ✅ Fixed |
| 9 | Low | Attachments served with the uploader's content type | ✅ Fixed |
| 10 | Low | Cross-origin writes not checked with `CORS_ORIGINS=*` | ✅ Fixed |
| 11 | Low | Default-organisation cache followed the first caller | ✅ Fixed |
| 12 | Low | Re-linking an account kept its sessions | ✅ Fixed |
| 13 | Low | `constructor` and similar names caused 500s | ✅ Fixed |
| 14 | Low | Link-list `fields` not checked for unknown classes | ✅ Fixed |

Accepted at the time, and their status now:

| Item | Status at commit 711c578a |
|---|---|
| Rate limits are per instance and reset on restart | Unchanged; production runs one BFF instance |
| Anyone can lock a login for 15 minutes with 5 wrong passwords | Unchanged (usual trade-off); restarting the BFF clears it |
| Frontend dev-tool advisories (Vitest 2 and its dependencies) | Still open: `frontend/package.json` is on Vitest 2; not in the production image |
| HSTS belongs on the TLS proxy | Fixed since: the web tier (nginx, `frontend/nginx/default.conf.template`) sends `Strict-Transport-Security: max-age=31536000`, and CloudFront and Front Door pass it through (SEC-11) |
| `style-src 'unsafe-inline'` for chart styles | Unchanged; scripts stay `'self'` only |

## Known gaps and recommendations

Ordered by suggested priority.

| # | Gap | Risk | Recommendation | Status |
|---|---|---|---|---|
| 1 | No HSTS header | A first visit over HTTP could be intercepted before the redirect | Done in the web tier (nginx sends HSTS; the CDN passes it through). Add `includeSubDomains` and `preload` once a custom domain is in place | ✅ Built |
| 2 | No web application firewall | No managed filtering of common attacks or volumetric abuse | Add AWS WAF on CloudFront and the Front Door WAF policy (accepted until 2027-02-23 in `security/trivyignore.yaml`) | 🗺 Planned |
| 3 | No general API rate limit | A signed-in user or script can run unlimited exports, searches or AI drafts | Add per-user limits for heavy routes; move counters to the shared database when running several BFF instances | ❌ Not built |
| 4 | Last hop CDN → server is plain HTTP | Traffic inside the provider network is unencrypted | Terminate TLS on the server (or use CloudFront VPC origins / Front Door Private Link) | ❌ Not built |
| 5 | Password-signed-in staff sessions hold the iTop password | If both the session table and `SESSION_SECRET` leak, passwords leak | Prefer single sign-on for staff (`PASSWORD_SIGN_IN=portal`), so no staff password is held; keep `SESSION_SECRET` out of database backups' reach | 🟡 Partly built (SSO exists) |
| 6 | The external-login header is trusted by iTop | Anyone who could reach iTop directly could act as any external account | Keep iTop unreachable except from the BFF; make sure every proxy in front strips `X-Arcus-Remote-User`; re-check after any network change | ✅ Built (controls in place); must be maintained |
| 7 | Rotating `SESSION_SECRET` resets every MFA enrolment | Until a user re-enrols, a stolen password is enough to enrol a new authenticator | Rotate only with a plan: require SSO or re-verify staff during the window | ❌ Not built |
| 8 | Image signing off in production | A tampered image in the registry would not be caught at deploy | Set `image_signing_enabled = true` (about US$1 a month) | 🟡 Partly built |
| 9 | Sign-in audit kept forever; AI logs hold ticket text | Personal data kept longer than needed | Define retention per customer; prune or archive the audit table; restrict log access | ❌ Not built |
| 10 | Platform configuration has no change history | Who changed an assignment rule or risk model before the last edit is lost | Keep a version history in `bff_documents` | ❌ Not built |
| 11 | Minimum password length is 8 in the BFF | Weak passwords for local accounts | Raise to 12 or more, or rely on iTop's password policy; keep MFA on | ❌ Not built |
| 12 | Self-registration email domains are not verified by DNS | An operator could add a domain a customer does not own | Verify with a DNS TXT record before a domain is claimed | ❌ Not built |
| 13 | GitHub Actions referenced by version tag | A compromised action tag could change CI behaviour | Pin actions to commit SHAs | ❌ Not built |
| 14 | Frontend dev-tool advisories (Vitest 2) | Developer machines only | Upgrade Vitest | ❌ Not built |
| 15 | No alerting on security events | Repeated refusals or break-glass use are logged but nobody is paged | Forward `audit: true` log lines to the monitoring system with alerts | ❌ Not built |

## Related documents

- [01-product.md](01-product.md): what Arcus ITSM is
- [03-architecture.md](03-architecture.md): components and how they connect
- [04-database.md](04-database.md): the BFF's tables, including sessions and audit
- [05-api.md](05-api.md): the API surface the guard protects
- [06-agents.md](06-agents.md): the AI feature, its data handling and logging
- [08-setup.md](08-setup.md): setting secrets, SSO and MFA at installation
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md): the security model proposed for AI-assistant access
- [12-integrations.md](12-integrations.md): identity provider, mail, AI and other external services
- [13-testing-qa.md](13-testing-qa.md): security tests and the test log
- `docs/security-review.md`: the full review
- `backend/README.md`: "Sign-in", "Single sign-on and MFA", "Multi-tenancy", "Licensing", "Security notes"
- `security/README.md`: scanning, SBOMs, signing, accepting a risk
- `docs/deployment.md`: "Locked down", "Production settings checklist"
