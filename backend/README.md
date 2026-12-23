# Intertec Helpdesk — Backend

A backend-for-frontend over the iTop 3.4 REST/JSON API.

It exists so our frontend can talk to a normal HTTP API — real status codes,
pagination, typed schema metadata, safe writes — instead of iTop's
RPC-over-form-POST endpoint. **iTop itself is never modified**; it is the system
of record and this layer is the only thing that speaks to it.

```
frontend  ──HTTP/JSON──>  backend  ──form POST──>  iTop/webservices/rest.php
  :5173                    :4000                        :8080
```

Our code lives in exactly two folders: `frontend/` and `backend/`. `iTop/` is
vendored upstream and `docker/` is infrastructure — neither is ours to edit.

---

## Quick start

```bash
cp .env.example .env     # then set ITOP_PASSWORD
npm install
npm run dev              # http://127.0.0.1:4000
```

Verify it:

```bash
curl http://127.0.0.1:4000/health            # liveness, no backend needed
curl http://127.0.0.1:4000/health/upstream   # proves it can reach + auth to iTop
npm run smoke                                # read-only end-to-end check
npm run smoke -- --write                     # also creates/deletes one throwaway object
```

### The one piece of iTop setup you cannot skip

`secure_rest_services` defaults to **true** (`core/config.class.inc.php:1621`),
so the account in `ITOP_USER` **must hold the "REST Services User" profile**.
Without it every call returns iTop code `1` and this BFF answers `403`.

**Code `1` means two different things**, and only the message distinguishes them
(`webservices/rest.php:110-130`):

| iTop message | Actual cause |
|---|---|
| `Invalid login` | wrong `ITOP_USER` / `ITOP_PASSWORD` — *not* the profile |
| `This user is not authorized to use the web services…` | account exists, profile missing |

Also worth knowing: iTop 3.4 on PHP 8.2+ raises a deprecation inside
`CoreServices->ExecOperation`, and with `display_errors` on PHP prints it
*before* the JSON, so every REST response is corrupted and `header()` fails.
Keep `display_errors = Off` (see `docker/php.ini`).

Token auth is not an alternative here: `allow_rest_services_via_tokens` defaults
to `false` and no token-auth module is installed in this instance.

---

## Sign-in

Everyone signs in to **our** frontend; nobody needs iTop's console. Accounts
are still iTop's own (`UserLocal`, `UserLDAP`, `UserExternal`), so there is one
user list.

- Single sign-on (OIDC, e.g. Entra ID), MFA and the break-glass account:
  see "Single sign-on and MFA" below.
- `POST /api/auth/login` checks the password with `core/check_credentials`
  (local, LDAP and external accounts alike), reads the account's profiles and
  allowed organisations, and sets an `HttpOnly`, `SameSite=Lax` session cookie.
  `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/password`.
- **Failed sign-ins are limited**: 10 per client address and 5 per login in
  15 minutes; past that the answer is `429 rate_limited` with `Retry-After`,
  checked before iTop is asked. A successful sign-in clears its login's count;
  a wrong current password on `POST /api/auth/password` counts against the
  login too. The counters live in memory, so they are **per BFF instance**
  and reset on restart. The client address is `request.ip`, which follows
  `TRUST_PROXY` (see `docs/deployment.md`).
- **The guard decides on the matched route**, not the raw URL (the router
  decodes `%61` to `a`), and the iTop client refuses a call that has no staff
  user behind it unless it is explicitly made as the service account.
- **Staff call iTop as themselves.** The session holds their credentials
  (iTop's REST API needs them on every call and no token module is
  installed), never in readable form outside the BFF's memory, so iTop enforces their profiles and organisations and
  history shows their name. This is why staff accounts need iTop's
  `REST Services User` profile; the user-admin API adds it automatically.
- **End users** ("Portal user" profile) are refused by iTop's REST API, so they
  use the self-service API, `/api/portal/*`, and the guard keeps them to it.
  It runs as the service account, so `PortalService` is the access control:
  it applies iTop's own portal scopes (their tickets as caller, or their
  organisation's for "Portal power user"; services from their organisation's
  customer contracts) and re-reads every ticket inside that scope before a
  write. Comments are written on the user's behalf (case-log `add_item` with
  their user id), so they carry the user's name.
  Endpoints: requests (list, raise, read, comment, close with satisfaction,
  reopen, attachments), catalogue, FAQs, own profile (phone numbers).
- Every `/api` route except sign-in needs a session; `/api/admin/*` needs the
  Administrator profile; writes from an origin outside `CORS_ORIGINS` are refused.
- **Where sessions live** (`SESSION_STORE`):
  - `memory` (default): a BFF restart signs everyone out, and only one BFF
    instance can run. Fine for development.
  - `mysql`: sessions survive restarts and are shared by every instance. They
    are kept in table `bff_sessions` (created on start) of a database of their
    own (`SESSION_DB_NAME`, default `arcus_bff`; create it first), not
    iTop's. Each row is sealed with AES-256-GCM under `SESSION_SECRET`, which
    stays in the BFF's environment, and is keyed by a SHA-256 of the cookie,
    so the table alone yields neither a password nor a usable cookie.
    Changing `SESSION_SECRET` signs everyone out. The BFF refuses to start if
    the database cannot be reached.
- **Forgot password by email** (on once `SMTP_HOST` is set; see `.env.example`):
  `GET /api/auth/options`, `POST /api/auth/forgot-password` (login or email),
  `POST /api/auth/reset-password` (token, new password).
  - The answer never says whether an account exists; the email is sent after
    it. Only enabled local accounts with an email address get one.
  - A link carries 256 random bits in the URL fragment (never sent to a
    server), is stored only as a SHA-256, works once, expires
    (`PASSWORD_RESET_MINUTES`, default 30), and a newer request replaces it.
    It stays usable if iTop refuses the new password.
  - A reset signs the account out everywhere.
  - Requests are limited per client address (10 per 15 minutes, a 429) and
    per account (3, silently). Limits are per BFF instance; set
    `TRUST_PROXY=true` behind a reverse proxy so addresses are real.
  - Mail goes over TLS (`SMTP_REQUIRE_TLS`, off only for a local test mailbox).
  - Other settings: `AUTH_REQUIRED`, `SESSION_IDLE_MINUTES`,
    `SESSION_MAX_HOURS`, `COOKIE_SECURE` (on behind HTTPS).

### Single sign-on and MFA

Settings are in `.env.example` ("MFA, single sign-on, break-glass"). Three
ways in, all ending in the same session cookie:

| Way in | Who | Second factor |
| --- | --- | --- |
| **Password** (`POST /api/auth/login`) | everyone, unless `PASSWORD_SIGN_IN` narrows it | our authenticator code (TOTP) for staff (`MFA_REQUIRED=staff`, the default; `admin` or `off`) and for anyone who has enrolled |
| **Single sign-on** (OIDC, e.g. Microsoft Entra ID) | anyone with an account whose email the IdP vouches for | the IdP's: its `amr` claim. `SSO_MFA=idp-or-totp` (default) asks staff for our code when `amr` shows no MFA; `idp` refuses them; `off` trusts the IdP's own policy |
| **Break-glass** (password) | the logins in `BREAK_GLASS_LOGINS` | our code, always. Every sign-in, refusal and request is in the sign-in audit log |

**MFA after a password.** `POST /api/auth/login` then answers
`{ mfa: { step: "enrol" | "verify" } }` and a session that reaches only
`/api/auth/mfa/*` for 10 minutes (`GET /api/auth/me` is a 401 with
`details.mfa`). Nothing runs as the user until the code is given; the full
session gets a new cookie.

- `GET /api/auth/mfa/enrol` gives a secret and its `otpauth://` link (the
  frontend shows it as a QR code); `POST /api/auth/mfa/enrol { code }`
  confirms it and answers 10 recovery codes, once.
- `POST /api/auth/mfa/verify { code }` or `{ recoveryCode }`. A code works
  once (its time step is recorded), with 30 s of clock drift either way; a
  recovery code works once. After 5 wrong codes the sign-in starts over;
  more than 10 wrong codes per login in 15 minutes is a 429, whatever the
  password (the password count is cleared by a right password, this one is
  not).
- Signed in: `GET /api/auth/mfa` (enrolled, codes left, how this session
  signed in), `POST /api/auth/mfa/recovery-codes { code }` (new ones).
- Administrators: `DELETE /api/admin/users/:id/mfa` removes someone's
  authenticator (lost phone) and signs them out; they enrol again at their
  next sign-in.
- Enrolments are the BFF's (iTop has nowhere to keep them): table `bff_mfa`
  and `bff_mfa_recovery` in the session database, the secret sealed with
  `SESSION_SECRET` (AES-256-GCM, bound to the account), recovery codes as
  SHA-256 only. With `SESSION_STORE=memory` they are lost on restart.

**Single sign-on** (on once `OIDC_ISSUER` is set). Authorization Code flow
with PKCE (S256), `state` and `nonce`, using `openid-client`; the ID token's
signature, issuer, audience, expiry and nonce are checked. The state travels
in a 10-minute cookie sealed with `SESSION_SECRET`, so any BFF instance can
take the callback.

- `GET /api/auth/sso/start?returnTo=/path` (a link, not a fetch) sends the
  browser to the IdP; `GET /api/auth/sso/callback` (the redirect URI) lands
  it on the frontend: `returnTo`, or `/login?next=` when our code is still
  needed, or `/login?sso_error=<reason>`. `returnTo` is a path on our own
  site only.
- **Matching.** The first of `OIDC_EMAIL_CLAIMS` holding an address
  (`email` is skipped when `email_verified` is false) must be the email of
  exactly one enabled iTop account, whose person is not inactive. Unknown,
  disabled, inactive and ambiguous are refused with a reason; nobody is
  created. Matching is by email, so the person's email in iTop must be the
  address the IdP sends (for Entra ID, usually the UPN).
- **Staff call iTop as themselves** without a password: their account must
  be a **UserExternal** (create it as "external" in Users), and iTop's
  "external" login must read the header the BFF sends
  (`ITOP_EXTERNAL_AUTH_HEADER`, e.g. `X-Arcus-Remote-User`; in
  `config-itop.php`, `'ext_auth_variable' => "$_SERVER['HTTP_X_ARCUS_REMOTE_USER']"`
  and `external` in `allowed_login_types`). The production stack's
  `itop-setup` sets both from the same variable.
  **Safeguard:** with this setting, anyone who can reach iTop directly and
  send that header is signed in as any UserExternal, with no password. So
  in production iTop must be reachable **only** from the BFF
  (`docs/deployment.md`, "Locked down"), and every reverse proxy must strip
  an incoming `X-Arcus-Remote-User` (the bundled nginx,
  `frontend/nginx/default.conf.template`, does; do the same in your TLS
  proxy). The BFF never forwards a browser's headers to iTop. Staff with a UserLocal account keep
  signing in with their password. End users need neither: the self-service
  API runs as the service account.
- `GET /api/auth/options` tells the sign-in page whether to offer the button
  (`sso.label`) and who may use a password (`passwordSignIn`).

**What IT must give us for Microsoft Entra ID.** An app registration
(Entra admin center → App registrations → New registration):

| We need | Where in Entra | Setting |
| --- | --- | --- |
| Directory (tenant) ID | Overview | `OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0` |
| Application (client) ID | Overview | `OIDC_CLIENT_ID` |
| A client secret (value, and its expiry date) | Certificates & secrets | `OIDC_CLIENT_SECRET` (renew before it expires) |
| Redirect URI, platform **Web** | Authentication | exactly `OIDC_REDIRECT_URI`, e.g. `https://helpdesk.example.com/api/auth/sso/callback` |
| Supported account types | Authentication | "this organizational directory only" (single tenant) |
| Delegated permissions `openid`, `profile`, `email` (admin consent granted) | API permissions | `OIDC_SCOPES=openid profile email` |
| Optional claim `email` on the ID token | Token configuration | else set `OIDC_EMAIL_CLAIMS=preferred_username,email,upn` (the UPN) |
| Who may sign in (optional): "Assignment required" + users/groups | Enterprise applications → the app → Properties / Users and groups | |
| MFA: a Conditional Access policy requiring MFA for this app | Security → Conditional Access | keep `SSO_MFA=idp-or-totp`; Entra reports MFA in `amr` (`"mfa"`). If tokens arrive without `amr`, set `SSO_MFA=off` and rely on the policy |

Then set `PASSWORD_SIGN_IN=portal` (staff use Microsoft; end users and
break-glass keep passwords) or `break-glass`, and create staff accounts as
external accounts whose login and person email are their Entra address.

**Break-glass.** A UserLocal Administrator listed in `BREAK_GLASS_LOGINS`,
for when the IdP is down. Its password sign-in always needs our code (it
enrols at first use: do that when setting it up, and keep the recovery codes
with the password, e.g. in a safe). It is allowed whatever
`PASSWORD_SIGN_IN` says.

**Sign-in audit log.** `GET /api/admin/sign-in-audit?limit=&before=&login=`
(administrators). Every sign-in (with method and second factor), refused
sign-in (with the reason, never the password), wrong code, enrolment,
recovery code use, MFA reset, and every request of a break-glass session
(`GET /api/objects/Server -> 200`). Kept in `bff_sign_in_audit` (never
pruned) or memory (the last 5000), and each entry is also logged at warn
with `audit: true`.

**Locally.** `npm run idp:dev` starts a development IdP on
`http://127.0.0.1:3027` (signs in any email; a box sets `amr` to MFA); its
header lists the settings to point the BFF at it. `npm run e2e:sso` runs the
whole set against it, a BFF of its own on :3020 and the local iTop
(`scripts/e2e-sso.mjs`). Scripted password sign-ins (`api:check`, the
frontend's `e2e:live`) need `MFA_REQUIRED=off` on the BFF they use.
For staff single sign-on against the local iTop, add after
`allowed_login_types` in its `conf/production/config-itop.php` (keep a copy
of the file first) the line
`'ext_auth_variable' => "\$_SERVER['HTTP_X_ARCUS_REMOTE_USER']",` and set
`ITOP_EXTERNAL_AUTH_HEADER=X-Arcus-Remote-User` (and
`E2E_ITOP_EXTERNAL_HEADER` for `e2e:sso`). Use the `$_SERVER` form, not
`getallheaders()['X-Arcus-Remote-User']`: Node sends header names in lower
case and `getallheaders()` lookups are case-sensitive.

### iTop accounts the BFF needs

Both are still required: iTop's REST API accepts only accounts with the
**REST Services User** profile (`secure_rest_services` is on by default), and
its token login is not installed.

| Account | Profiles | Why | How it gets them |
| --- | --- | --- | --- |
| Service account (`ITOP_USER`) | Administrator + REST Services User | Sign-in lookups, user admin, the end-user portal (iTop's REST API refuses portal accounts), comments written in a portal user's name, password resets | **By hand, once per iTop install.** The API cannot give REST Services User to an account that lacks it: see step 3 of "Local iTop" below |
| Every staff account | REST Services User (plus their own) | Staff call iTop as themselves, so iTop applies their rights and History shows their name | **Automatic** when the account is created or saved from **Users** in the frontend |
| Portal (end-user) accounts | Portal user | Served by `/api/portal/*` through the service account | Never given REST Services User |

- Accounts created in iTop before the platform was set up lack REST Services
  User. Signing in then says so ("it needs the REST Services User
  profile"); open the account in **Users** and save it to add the profile.
- After the service account is ready, the first administrator (the
  installer's `admin` will do) signs in and creates everyone else from
  **Users** (`/api/admin/users`, `/api/admin/profiles`). Nobody needs to open
  iTop for this.

## Multi-tenancy

One platform can serve several customers (`TENANCY=on`). A **tenant** is a
customer: an id, a name, the host names of its site, and the iTop
organisations that are its own. Everything a tenant's users do in iTop is
limited to those organisations; iTop itself knows nothing of tenants.

- **Where tenants live.** In the BFF database (`SESSION_STORE=mysql`), tables
  `bff_tenants`, `bff_tenant_domains`, `bff_tenant_orgs`, created on first
  use; or in `TENANTS_FILE` (a JSON array) without a database. An
  organisation and a domain belong to one tenant at most (they are the
  primary keys). Each instance rereads the tables every 30 seconds.
  `npm run tenants -- list | set <id> --name N --domain D --org N … |
  enable | disable | remove`. `set <id> --all-orgs` takes every organisation
  in iTop, which is how a single-company installation becomes one tenant;
  `unclaimed` lists the enabled accounts no tenant would claim, which would
  be refused once `TENANCY=on`. Both can run with `TENANCY=on` given to the
  command alone, before the BFF has it (`docs/licensing-go-live.md`).
  `TENANTS_FILE` is read-only: `set` changes only the database store.
- **Which tenant a request is for** (`platform/tenancy/resolve.ts`), decided
  in the sign-in guard from the request's host name and the signed-in user:
  - the user's tenant is the one owning their person's organisation, else the
    one owning all their allowed organisations (`tenantOfUser`, which reads
    only `login`, `orgId` and `allowedOrgIds`, so any sign-in method that
    fills those works);
  - on a tenant's domain only its own users can sign in or use a session;
  - a user no tenant claims is refused, except a platform operator
    (`PLATFORM_LOGINS`): unscoped on the platform's own address, held to the
    tenant on a tenant's domain;
  - a disabled tenant is refused.
  - with `STAFF_ACCESS=jit`, a platform operator on a tenant's domain is
    refused unless they hold an approved grant (below).
- **One enforcement point.** Every service talks to iTop through
  `TenantScopedClient` (`platform/tenancy/scoped-client.ts`), wrapped around
  the iTop client in `services.ts`. While a tenant is bound to the request
  nothing reaches iTop unscoped:
  - *Reads*: the key of every `core/get` (an id, criteria or any OQL) is
    rewritten to `SELECT C WHERE id IN (<the query>) AND <tenant condition>`.
    Lists, searches, pickers, dashboards, nav counts, audits, saved queries
    and history all read this way, so another tenant's record is simply not
    found, by a guessed id too.
  - *Writes*: updates, deletes and transitions use the same scoped key (a
    404 for another tenant's record). Creates and the fields of updates are
    checked: the organisation and every key they set (caller, CI, contact,
    link-set rows such as an account's allowed organisations) must point
    inside the tenant; a key given as criteria is resolved there.
  - *Impact graphs*: the root must be the tenant's; other tenants' records
    are cut out of the answer.
  - *Exports*: the OQL is scoped. *Imports* run only as a user iTop itself
    holds to the tenant (not an Administrator, allowed organisations all the
    tenant's), since iTop's CSV import reconciles against what it can see.
- **Whose records are whose** (`platform/tenancy/scope-rules.ts`), following
  iTop's own silos and extending them where iTop leaves records open:
  `Organization` by id; classes with `org_id` by it; accounts by their
  person's organisation; attachments by `item_org_id`; link rows by every key
  they hold; saved queries by owner (no owner: shared, read-only); history by
  the record it is about. Reference data with no organisation (brands,
  models, FAQs, profiles, audit rules) is shared: read by every tenant,
  changed only by the platform operator. Platform configuration
  (notification triggers and actions, the email log) and any class the
  rules do not know are refused.
- **Only one customer.** iTop keeps one list of notification and approval
  rules for everyone. While the platform has exactly one tenant (a disabled
  one counts), that tenant's administrators may manage those rules and read
  the sent emails (`ONLY_CUSTOMER_RULES` in `scope-rules.ts`); other staff may
  not. A second tenant closes this by itself, on every instance within 30
  seconds. **Before adding one, review the rules**: those already there stay,
  and apply to the new customer's records too.
- **Accounts.** An account can only be given organisations of its own
  tenant (the one owning its person's organisation); an empty list becomes
  the tenant's organisations, so iTop's silos hold the account too.
- `runUnscoped()` stands the guard down; it is used only to find the
  account behind a sign-in.
- Test data: `npm run tenants -- seed-test` creates two tenants in a local
  iTop, and `npm run e2e:tenancy` proves neither can reach the other's
  records through the BFF.

### A customer's own administration

`/api/admin/tenants/*` (administrators; `platform/tenancy/tenant-admin.service.ts`),
the **Organisation admin** screen. A customer's administrator (an
administrator bound to a tenant) manages only their own tenant: another id
is a 404. The platform operator (unscoped) manages any, and is the only one
who changes a tenant's host names.

| Endpoint | What |
| --- | --- |
| `GET /api/admin/tenants` | `{ operator, tenants }`: their own, or all for the operator |
| `GET /api/admin/tenants/:t` | name, host names, email domains, branding, organisations |
| `GET/POST /api/admin/tenants/:t/orgs`, `PATCH …/orgs/:id` | organisations; a new one (parent: one of theirs) joins the tenant at once. This is the one place a customer can add an `Organization`: created past the guard after the checks here |
| `GET/POST /api/admin/tenants/:t/teams`, `PATCH …/teams/:id` | teams of their organisations; `memberIds` replaces the members (people of the tenant only) |
| `GET /api/admin/tenants/:t/people?q=` | the member picker |
| `PUT /api/admin/tenants/:t/branding` | `{ productName, accentColor, logo }`; a part left out is kept, `""` clears it |
| `PUT /api/admin/tenants/:t/email-domains` | `{ emailDomains: [{ domain, orgId }] }` |
| `PUT /api/admin/tenants/:t/hostnames` | operator only |

- **Accounts** stay `/api/admin/users`, already held to the tenant. A
  customer's administrator cannot give or take away **Administrator**
  (`OPERATOR_PROFILES` in `users.service.ts`; `GET /api/admin/profiles` marks
  each profile `grantable`), and cannot change another administrator's
  account (a password reset there would be a takeover).
- New organisations are not added to existing accounts' allowed
  organisations; save an account in Users to widen it.

### Branding and email domains

Kept with the tenant: tables `bff_tenant_branding` (product name, accent
colour, logo as a data URL) and `bff_tenant_email_domains` (domain → tenant,
organisation), or in `TENANTS_FILE` (`"emailDomains"`, `"branding"`; changes
made in the app are then in memory only until the file is edited).

- `GET /api/branding` (public) answers the branding of the tenant the request
  is for: its host name, else the signed-in user's. Null on the platform's
  own address. The app reads it at load, before sign-in.
- `GET /api/branding/logo/:tenant` serves the logo with
  `Content-Security-Policy: default-src 'none'; sandbox` and `nosniff`, so an
  SVG cannot run script even opened directly. PNG, JPEG, WebP or SVG, 200 KB.
- An email domain belongs to one tenant and points at one of its
  organisations; public mail providers (gmail.com, outlook.com, …) are
  refused. Domains are not verified by DNS: the platform operator should
  check a customer owns a domain they add.
- **Email to ticket**: a sender no contact matches lands in their domain's
  organisation, before `MAIL_INTAKE_ORG_ID` and the default organisation.

### Self-registration

`SELF_REGISTRATION=on` (with tenancy and the password-reset email settings).

- `POST /api/auth/register { firstName, lastName, email }` (public, 5 per
  address per 15 minutes) answers 202 at once. An address at a claimed domain
  gets a Person in the domain's organisation and a **Portal user** UserLocal
  (login = the address) with a random password nobody is told, then the
  password-reset mail: the link is the only way in, so it proves the address.
  An address that already has an account just gets the link; nothing says
  which happened. On a tenant's host name, only that tenant's domains.
- **Single sign-on**: an IdP-verified address with no account, at a claimed
  domain, gets the same portal account and signs in at once (staff accounts
  are never created this way).
- `GET /api/auth/options` says `selfRegistration`, so sign-in offers
  "Create an account".

### Interface language

`PUT /api/auth/language { language: "en" | "ar" }` keeps the signed-in user's
choice in `bff_user_prefs` (memory without a database); `GET /api/auth/me`
returns it as `user.language`, and the app applies it at sign-in on any
device. iTop's User `language` is set too when iTop has the language (English
→ `EN US`); iTop ships no Arabic dictionary, so Arabic lives only here.

### Just-in-time staff access (DPP-11)

With `STAFF_ACCESS=jit`, Intertec's platform operators see a customer's data
only on a grant that another operator approved, for a limited time
(`platform/tenancy/staff-access.ts`):

1. On the platform's own address, the operator asks:
   `POST /api/admin/staff-access` `{ tenantId, reason, hours }` — a reason of
   at least 10 characters (the ticket being worked), 1 to
   `STAFF_ACCESS_MAX_HOURS` hours (default 8, max 72).
2. A **different** operator approves (`POST /api/admin/staff-access/:id/approve`)
   or denies (`…/deny`). The grant runs from approval for the hours asked.
3. On the tenant's domain the operator is now scoped to that tenant until the
   grant expires or someone revokes it (`…/revoke`). Without a grant they get
   403 there, like a user of another tenant.
4. `GET /api/admin/staff-access` lists every grant, newest first.

Every step is logged (`staff_access_requested`, `_approved`, `_denied`,
`_revoked`, with the whole grant) and so is **every API request made under a
grant** (`staff_access_use`: grant id, tenant, login, method, route). Grants
stay in `bff_staff_access_grants` and are never deleted. Only
`PLATFORM_LOGINS` on the platform address (no tenant bound) can use these
routes. Customers' own administrators are not affected. On the platform
address itself an operator gets only the platform's routes
(`PLATFORM_ROUTE_PREFIXES` in `platform/tenancy/resolve.ts`: sign-in, tenants,
licence, staff access, the retention of the platform's own tables), never a
customer's records unscoped; data-subject requests need a grant like any
other customer data.

`STAFF_ACCESS=open` (the default) keeps the earlier behaviour. Production
should run `jit` once two operators are named; the AWS-side access
(Session Manager to the server, the database) is covered by the process in
`docs/policies/DPP-11-staff-access.md`.

## Notifications

Email rules ("when a User Request enters Resolved, email the caller") are
managed from **Notifications** in the frontend, administrators only:
`/api/admin/notifications/rules` (list, get, create, `PUT` edit, `PATCH
…/status`, delete), `/api/admin/notifications/options?recordType=`, and
`/api/admin/notifications/sent` (iTop's log of sent emails).

- **iTop sends them**, not the BFF: it is the only place that sees every
  change, including its own background jobs (SLA escalations, auto-resolve).
  So iTop needs its own mail settings (see "Switching to the real mail
  server" below).
- A rule is one iTop `lnkTriggerAction`: a Trigger (when) linked to an
  ActionEmail (what). The BFF translates both ways; the frontend never sees
  OQL or `$this->…$` placeholders:
  - events: created, changed (optionally only some fields), deleted, enters
    or leaves a status, SLA timer (TTO/TTR) at 75% or 100%;
  - recipients: the caller, the assigned agent, the assigned team, specific
    people, combined into one `SELECT Person WHERE … OR …` query. Parts of a
    query set up in iTop that do not match are kept as they are;
  - texts: plain text with `{{ref}}`-style fields; `{{link}}` points at
    `APP_BASE_URL/records/<type>/<id>`, never at iTop. iTop's own
    `$this->hyperlink()$` reads back as `{{link}}`, so saving an old rule
    moves its link to the platform;
  - every rule is sent from `NOTIFICATION_FROM` (default `MAIL_FROM`).
- Rules on events only iTop's own screens raise (@mentions in iTop's editor,
  updates from iTop's portal) are listed and editable but marked: nothing
  done in this platform fires them.
- **"Only when…" conditions** are the advanced-search criteria (same
  operators, same value checks, `platform/objects/criteria.ts`), written as
  the trigger's `filter`: `SELECT <Class> WHERE … AND …`. They are read
  back from that filter (`platform/admin/conditions.ts`); parts set up in
  iTop that are not in that form are kept and ANDed back unless the user
  removes them. Dates are not offered: a trigger fires at one moment.
- **Ready-made rules.** **Add ready-made rules** on the Notifications screen
  (or `npm run baseline -- notifications`, or
  `POST /api/admin/baseline/notifications`) makes one rule per template for
  incidents and one for requests: received, assigned, updated (to the caller,
  and to the agent except for their own changes), resolved, SLA at 75% and
  SLA missed. English and Arabic in one email; switched on; safe to repeat
  (a rule that exists, by name, is left as it is). Emailed tickets get the
  acknowledgement from email to ticket instead of "received". A customer's
  own reply also sends them the "updated" email, as a confirmation: iTop
  cannot tell whose message it was when the platform writes it for them.
- **In the app (the bell).** A rule can also notify in the app's bell: the
  BFF keeps one iTop `ActionNewsroom` on the rule's trigger, to the email's
  To recipients, titled with its subject. It goes with the last email rule
  on that trigger.

## The bell (in-app notifications)

`GET /api/me/notifications` (newest first, with the unread count),
`GET /api/me/notifications/count` (polled for the badge),
`POST /api/me/notifications/:id/read`, `POST /api/me/notifications/read-all`.
Open to staff and end users (`/api/me/` passes the guard for both).

- They are iTop's newsroom events (`EventNotificationNewsroom`), one per
  recipient. Read with the service account (ordinary profiles may not), so
  the service is the access control: every query is pinned to the caller's
  own contact, and marking one read first re-reads it under that pin.
- Each opens the record it is about in the platform (Incidents in their
  module, others as records, a User Request in the portal for end users),
  not iTop's URL.
- iTop writes datetimes as local text in its own time zone
  (`ITOP_TIMEZONE`, default `Europe/Paris`, iTop's default). The BFF sends
  exact ISO times, so "5 minutes ago" is right in any browser (see
  "Datetimes have no time zone" below).


Without a shared iTop, run one from this repository's own `iTop/` copy:

1. Build the image and fill the code volume, then start it — the commands are
   at the top of `docker/docker-compose.local.yml` (port 8080; data in the
   Windows MySQL, database `itop_prod`).
2. Run iTop's setup once, inside the container, with a response file made
   from `docker/itop-add-incident.xml` with `<mode>install</mode>` and
   `<url>http://localhost:8080/</url>` (46 modules: CMDB, ITIL requests and
   incidents, changes, problems, known errors, FAQ):
   `docker exec -u www-data -w /var/www/html/setup/unattended-install itop-local php unattended-install.php --param-file=/tmp/install.xml`,
   then `docker restart itop-local`.
3. Give the setup's `admin` account the **REST Services User** profile. The
   REST API cannot do this before the account has it; a one-off PHP script
   in the container (`UserRights::Login('admin')`, then a new
   `URP_UserProfile` linking `admin` to that profile) does.
4. `cp .env.example .env`, set `ITOP_USER`/`ITOP_PASSWORD` to that account,
   `npm run dev`, then `npm run smoke` and `npm run api:check`.
5. iTop's background jobs (`cron.php`: TTO/TTR escalations, queued email, the bell's newsroom) run in `itop-local-cron`, started by
   the same compose file as the account in `backend/.env`
   (`ITOP_USER`/`ITOP_PASSWORD`, an Administrator). Without it no SLA
   threshold ever fires. Start it alone with
   `docker compose -f docker/docker-compose.local.yml up -d itop-local-cron`.
6. Email goes to **Mailpit**, a test mailbox started with iTop by the same
   compose file: every message the BFF or iTop sends lands at
   http://localhost:8025 and reaches nobody. Two places point at it:
   - the BFF, in `backend/.env`: `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`,
     `SMTP_REQUIRE_TLS=false`, plus `MAIL_FROM` and `APP_BASE_URL`;
   - iTop itself (its notifications), in
     `/var/www/html/conf/production/config-itop.php` inside the container:
     `'email_transport' => 'SMTP'`, `'email_transport_smtp.host' => 'mailpit'`,
     `'email_transport_smtp.port' => 1025`,
     `'email_transport_smtp.encryption' => ''`, and
     `email_default_sender_address` / `_label`. The file is read-only;
     `chmod u+w` it, edit, `chmod u-w`, then check with `php -l`.

### Mail relay: iTop's emails through the BFF

iTop only speaks SMTP, and Microsoft 365 tenants increasingly refuse SMTP
sign-in. With `MAIL_RELAY_PASSWORD` set, the BFF listens for SMTP on the
internal network (`platform/auth/mail-relay.ts`, port 2525, never published),
iTop sends its emails there, and the BFF queues each one in its outbox
(retries included) and sends it by `MAIL_OUTBOUND`, Microsoft Graph or SMTP.
So ticket notifications and approval emails leave from the same mailbox as
everything else, and one set of mail settings serves both.

| Setting | |
| --- | --- |
| `MAIL_RELAY_PASSWORD` | turns it on; 16+ characters, made up by you (`openssl rand -hex 24`) |
| `MAIL_RELAY_PORT` | default 2525 |
| `MAIL_RELAY_HOST` | address to listen on; default `HOST` |

- **Docker Compose:** set `MAIL_RELAY_PASSWORD` once, in `prod.env`. The
  compose file hands it to iTop, whose set-up (`configure.php`) then uses the
  relay instead of `ITOP_SMTP_*`. Applied by `itop-setup`, then restart `itop`
  and `itop-cron`; the AWS and Azure deploys do both at every release.
- **Kubernetes:** `bff.mailRelay.enabled: true` and `secrets.mailRelayPassword`.
- **Local iTop:** in `config-itop.php`, host `host.docker.internal`, port
  2525, no encryption, username `engine`, the password.
- It is not an open relay: signing in is required, and the From is always
  replaced by `MAIL_FROM`. Emails are marked `Auto-Submitted`, so mailboxes
  do not answer them. At most 200 recipients and, with Graph, 2.9 MB each.
- "Recently sent" on the Notifications screen then shows that iTop handed the
  email over; whether Microsoft accepted it is in the BFF's outbox and log.

### Switching to the real mail server

With the mail relay (above), only the BFF needs the mail server. Without it,
change **both** places; they send different emails (the BFF: password
resets; iTop: ticket notifications).

| | BFF (`backend/.env`) | iTop (`config-itop.php`) |
| --- | --- | --- |
| Server | `SMTP_HOST=smtp.office365.com` | `'email_transport_smtp.host' => 'smtp.office365.com'` |
| Port | `SMTP_PORT=587` | `'email_transport_smtp.port' => 587` |
| Encryption | remove `SMTP_REQUIRE_TLS=false` (TLS is then required) | `'email_transport_smtp.encryption' => 'tls'` |
| Account | `SMTP_USER`, `SMTP_PASSWORD` | `'email_transport_smtp.username'`, `'email_transport_smtp.password'` |
| Sender | `MAIL_FROM` | `email_default_sender_address`, `email_default_sender_label` |

If the mail provider requires OAuth instead of a password (Microsoft 365
does), use `MAIL_OUTBOUND=graph` ("Microsoft Graph" below) with the mail relay.

## Approvals

Requests that need someone's go-ahead before the service desk works on them
("a new laptop: the requester's manager approves, then Finance"). Approvers
answer in the platform, staff and end users alike; nobody opens iTop.

**The engine is Combodo's "Approval process automation" extension**
(AGPL-3.0, free): `approval-base` 3.4.0, `combodo-approval-extended` 1.5.4,
`combodo-sla-computation` 2.4.7 and `itop-approval-portal` 1.0.12. It was
chosen over "Approval process light" (one level, approver picked by hand per
ticket) and over no extension (iTop's bare `waiting_for_approval` states, with
no rules, levels or history). The two Combodo extensions cannot be installed
together.

How it works:

- An administrator defines an **approval rule** (iTop class `ApprovalRule`):
  up to two levels, each an OQL query for the approvers (`SELECT Person WHERE
  …`, e.g. the caller's manager), an exit condition (first reply, first
  reject, first approve), an optional timeout in hours with a default answer,
  optional substitutes, and a coverage window (working hours) that the
  timeout counts in. The rule is attached to **service subcategories**.
- A user request raised in such a subcategory (from the portal, the staff
  screens, email…) goes to **Awaiting approval** (iTop's
  `waiting_for_approval`) and the extension asks level 1. When a level
  concludes it asks the next, and finally moves the request to **Approved**
  (then the service desk assigns it as usual) or **Rejected**. Staff cannot
  approve or reject by hand: the extension makes those transitions internal.
- The BFF reads the extension's `ApprovalScheme` (one per request; its levels
  are PHP-serialized, read by `shared/php-unserialize.ts`) as the service
  account, and is the access control: a user sees only the approvals they are
  an approver or substitute on, matched on the Person linked to their account.
- An answer is posted to the extension's own one-click page
  (`env-production/approval-base/approve.php`) with that user's token, exactly
  as the extension's email link would, so iTop applies its own logic and
  records "Approved by <name>" with the comment. The passcode in the token
  never leaves the BFF. A rejection needs a comment (the extension's rule).

Endpoints (`platform/approvals/`):

| | |
| --- | --- |
| `GET /api/me/approvals?state=pending\|decided` | Waiting for me; or decided by me in the last 90 days. With `pending`, the count |
| `GET /api/me/approvals/count` | `{ pending }`, for the badges (also `pendingApprovals` in `/api/nav/counts`) |
| `GET /api/me/approvals/:id` | One approval: the request, every level, who answered what. 404 unless the caller is on it |
| `POST /api/me/approvals/:id/approve` / `reject` | `{ comment }` (required to reject). 409 when the caller's answer is no longer awaited |
| `GET /api/approvals/requests/:id` | Staff: the approval on a request they can read |
| `GET /api/portal/requests/:id/approval` | End users: the approval on their own request (portal scope) |
| `POST /api/admin/approvals/notifications` | Administrators: set up the notifications below (same as the script) |

`/api/me/` is open to staff and end users, so one API serves both. The
frontend has **Approvals** in the staff sidebar (with a badge), and in the
portal an Approvals link with a count plus a prompt on the home page, shown
to end users who have approvals waiting. The approval also shows on the
request itself: the record screen for staff, the request page in the portal.

### How emails look

Every email gets one design as it leaves (`platform/auth/mail-design.ts`),
iTop's own (through the mail relay) included, so the texts on the
Notifications screen stay plain texts. The subject without its `[ref]` is the
headline; a paragraph that is only a link becomes the button; the latest update goes
in a box (a rule saved before this shows it without, until it is saved again); Arabic after the line of dashes gets its own right-to-left part. If
the subject names a ticket, its progress line and details are read as the
email leaves; if that or the design fails, the email is sent without it. The
name and mark are `APP_NAME`, `PLATFORM_NAME` and `BRAND_MARK`, as in the web
app. Pictures travel inside the email (`mail-images.ts`). Check changes in
Word as well as a browser: Outlook for Windows draws emails with Word.

### Approval notifications

`npm run approvals:setup` (or `POST /api/admin/approvals/notifications`) sets
them up in iTop, idempotently; run it once per iTop and again after changing
`APP_BASE_URL` or the sender. It needs `APP_BASE_URL` and
`NOTIFICATION_FROM` (or `MAIL_FROM`).

- **Approvers** are told when their answer is awaited (and reminded, when a
  level has a timeout) by the extension's `TriggerOnApprovalRequest`, to
  which it links an email of ours ("Platform: approval requested") whose link
  is `APP_BASE_URL/approvals/<id>`, not iTop's page, and a bell entry
  ("… (in the app)") that opens the approval. An end user who follows the
  staff link lands on the same approval in the portal.
- **Requesters** are told when their request is approved or rejected by two
  ordinary notification rules ("Request approved/rejected: tell the
  requester"), which then show on the Notifications screen; an existing rule
  of that name is left as an administrator edited it.
- iTop's bell (newsroom) only reaches accounts with back-office access, so
  **end-user approvers get the email and the portal's badge, not the bell**.
  Bell entries are queued and sent by iTop's cron.

### Installing the approval extension on an iTop

Done first on the test iTop of `docker/docker-compose.approvals-test.yml`
(port 8093, database `itop_approvals`, a copy of `itop_prod`), then on the
shared local iTop (below); the same steps apply to production. **Back up
iTop's database and its `conf/` first**: the setup changes the schema.

**Which upgrade file.** `docker/itop-approvals-upgrade.xml` is the test
iTop's list, which has no arcus modules: on any other iTop it would
uninstall them. For the main or production iTop use
`docker/itop-approvals-main-upgrade.xml`: the full module set that must be
kept (iTop's standard modules; `arcus-problem-rca`, `arcus-incident-extras`,
`arcus-change-cab`, `arcus-ticket-dispatch`; `combodo-sla-computation`,
`combodo-coverage-windows-computation`) plus `approval-base`,
`combodo-approval-extended`, `itop-approval-portal`. `combodo-sla-computation`
is shared by the approvals and the business hours, so it is already there.
Any later upgrade must keep all of them.

1. Get the four modules at those tags from GitHub
   (`https://github.com/Combodo/<module>/archive/refs/tags/<tag>.tar.gz`) or
   the "Approval process automation" package from the iTop Hub, and put each
   in iTop's `extensions/<module>/` (without `tests/`), owned by `www-data`.
2. Make the configuration file writable for the setup
   (`chmod u+w conf/production/config-itop.php`).
3. Run the unattended upgrade with `docker/itop-approvals-upgrade.xml` (the
   installed module list plus the four; set `<database><name>` and `<url>` for
   that iTop), copied into the container. **iTop 3.4 needs three passes**:
   one pass fails (`Unknown class 'TriggerOnApprovalRequest'`: the extension's
   installer runs before the new classes are loaded) and the schema lags one
   compile behind, so:

   ```bash
   # pass 1: everything except combodo-approval-extended
   sed '/combodo-approval-extended<\/item>/d' approvals-upgrade.xml > approvals-upgrade-pass1.xml
   docker exec -u www-data -w /var/www/html/setup/unattended-install <container> php unattended-install.php --param-file=/var/www/html/approvals-upgrade-pass1.xml
   # passes 2 and 3: the full list, twice
   docker exec -u www-data -w /var/www/html/setup/unattended-install <container> php unattended-install.php --param-file=/var/www/html/approvals-upgrade.xml
   docker exec -u www-data -w /var/www/html/setup/unattended-install <container> php unattended-install.php --param-file=/var/www/html/approvals-upgrade.xml
   docker restart <container>
   ```

   A failed pass leaves iTop in maintenance: delete `data/.maintenance` and
   `data/.readonly` before the next one. Check: `core/get ApprovalRule`
   answers (no "table doesn't exist"). Adding `--use_itop_config` makes the
   setup take the database settings from iTop's own `config-itop.php`, so the
   XML needs no password. Afterwards make the config read-only again
   (`chmod a-w`) and `apache2ctl graceful` is enough instead of a restart.
4. Make sure iTop's cron runs (timeouts, reminders, the bell).
5. `npm run approvals:setup` against that iTop.
6. Create the working hours (a `CoverageWindow`, e.g. 24×7: each weekday
   00:00–24:00) in **Business hours**, then the rule in **Administration →
   Approval rules** (see below). `scripts/e2e-approvals.mjs` shows the raw
   iTop fields if you need to do it over REST.
7. `node scripts/e2e-approvals.mjs` checks it end to end (see the script's
   header; it creates `e2e.*` accounts and an "E2E needs approval"
   subcategory, so run it on a test iTop). Its BFF needs `MFA_REQUIRED=off`
   (it signs in fresh staff accounts with a password only); point it there
   with `E2E_BFF_URL`.

**Installed on the shared local iTop** (`:8080`, `itop-local`, `itop_prod`)
on 2026-10-30, maintenance 05:23–05:32 UTC: dump to
`C:\Users\Venkatesh.V\itop-backups\itop_prod-before-approvals-20261030-1044.sql.gz`
(and `conf/production` beside it), the three modules copied from the test
iTop's `extensions/` (same tags), pass 1 then the full
`itop-approvals-main-upgrade.xml` twice, all three clean, with
`--use_itop_config`. Every module installed before is still installed. Until
then `/api/nav/counts` answered 502 on that iTop ("class 'ApprovalScheme' is
not valid"); it now carries `pendingApprovals`. `npm run approvals:setup` was
run against it, so the notifications exist there too.

Not covered yet: reminders and substitutes were not exercised end to end (no
timeouts in the test rules); approvals on anything but user requests (the
extension supports only those).

### The Approval rules screen

**Administration → Approval rules** (`/approval-rules`, administrators only;
feature `approvals_forms`; under tenancy only the platform operator, since
`ApprovalRule` has no organisation, and the customer's own administrators
while there is only one customer). An administrator picks, per rule:

- the **request types** (service subcategories) that need it; a request type
  has one rule, so ticking one here moves it off any other rule;
- up to **two levels**, each with who approves — the requester's manager
  (`Person.manager_id`), the members of chosen teams, the team leads of chosen
  teams (members whose role in the team is the contact type named exactly
  "Team leader"), specific people — and how the level is decided: *the first
  answer decides* (`first_reply`), *everyone must approve* (`first_reject`),
  *one approval is enough* (`first_approve`);
- optionally a **time limit** in working hours, after which the request is
  approved or rejected automatically, and a **stand-in** (the approver's
  manager and/or people) asked after a percentage of that time;
- the **working hours** the time limits count in (required by iTop even
  without a time limit).

The BFF (`approval-rules.oql.ts`) turns those choices into the level's
`SELECT Person WHERE …` query and reads them back the same way. A part of a
query it does not recognise (written in iTop by hand) shows as "set up
elsewhere" and is written back unchanged unless the administrator removes it.
Only inactive team members are left out. A level whose query finds nobody
(e.g. a requester with no manager) is skipped by the extension.

Things to know:

- Rules apply to **new requests**: the extension builds a request's approval
  when it is raised, so a running approval keeps the rule it started with.
- Approvers answer on their **Approvals** page, so each needs a platform
  account linked to their Person record.
- Without a notification sender (`NOTIFICATION_FROM` or `MAIL_FROM` unset)
  approvers get no email or bell notice; the screen says so and tells the
  administrator to point approvers to their Approvals page.
- Once any rule exists, iTop hides the console's manual transitions on new
  user requests (`HideTransitionsIfApprovalRule`); our screens are not
  affected.

Endpoints: `GET|POST /api/admin/approvals/rules`,
`GET|PUT|DELETE /api/admin/approvals/rules/:id`,
`GET /api/admin/approvals/rule-options`. The live check is
`node scripts/e2e-approval-rules.mjs` (BFF at `E2E_BFF_URL`, default
`http://127.0.0.1:4100/api`; needs `MFA_REQUIRED=off` and an iTop with the
extension, a CoverageWindow and the "Team leader" contact type). It creates
`e2e.rules.*` accounts, an "E2E approval rules team" and an "E2E approval
rules screen" request type, so run it on a test iTop.

## Audit

iTop's data-quality audit is run from **Audit** in the frontend,
administrators only:

- `GET /api/admin/audit` lists domains and categories, each category with
  its rules (name, description, the record type it checks, its good/warning
  tolerances, and whether a rule lists the `faulty` or the `valid` records).
- `POST /api/admin/audit/categories/:id/run` runs every rule of a category.
- `POST /api/admin/audit/rules/:id/run` runs one rule against its category.

A run returns the size of the category's set, how many records fail at least
one rule, and per rule: the failing count, percent OK, a status (`good`,
`warning`, `bad`, from the category's tolerances as iTop colours them) and
the failing records (id, class, name; the first 500, with `truncated` when
there are more). A rule whose query iTop cannot run comes back with an
`error` instead of a count, as on iTop's own page.

Counting mirrors `pages/audit.php`: a rule listing faulty records fails
those that are also in the category's set; a rule listing valid records
fails every record of the set it does not return. Queries are read with the
administrator's own rights and never leave the BFF. Rules run one at a time.

Categories, rules and domains are also created, edited and deleted from
there, in the same vocabulary as notification conditions (no OQL either way):

- `GET /api/admin/audit/options` lists the record types a category may check.
- `GET /api/admin/audit/categories/:id`, `POST /api/admin/audit/categories`,
  `PUT /api/admin/audit/categories/:id`: a category is `{ name, description,
  recordType, conditions, keepCondition, tolerance: { good, warning },
  domains: [domainId] }`. Its set is "every `recordType` where all
  conditions hold" (`SELECT Server` when there are none). `domains` is the
  full list: links to other domains are removed. The record type cannot
  change while the category has rules.
- `DELETE /api/admin/audit/categories/:id` answers **409** naming the rules
  that would go with it (`details.rules`); `?withRules=true` deletes those
  rules, then the category (iTop refuses to delete a category that still has
  rules). Its domain links go with it.
- `GET /api/admin/audit/rules/:id`, `POST /api/admin/audit/rules`,
  `PUT /api/admin/audit/rules/:id`, `DELETE /api/admin/audit/rules/:id`: a
  rule is `{ categoryId, name, description, lists: "faulty" | "valid",
  conditions, keepCondition }`, its conditions on the category's record type
  (at least one). It may move only to a category of the same record type.
- `POST /api/admin/audit/domains`, `PUT /api/admin/audit/domains/:id`,
  `DELETE /api/admin/audit/domains/:id` (`{ name, description }`). Deleting a
  domain keeps its categories.

Conditions are the advanced-search criteria, translated by
`platform/admin/conditions.ts` as for notification rules. The editors read
back `conditions`, `keptCondition` (part of the query was set up in iTop and
cannot be shown: it is written back unchanged, ANDed with the conditions,
unless `keepCondition: false`) and `valueLabels` (names of the records key
conditions point at). Conditions on dates are refused, since a fixed date
cannot be read back as a condition.

## Request forms and target dates

Each service, and each of its subcategories, can ask extra questions when a
request is raised (`modules/request-forms/`). iTop 3.4 community has no
request templates (a commercial extension), so:

- **Definitions live in the BFF**: table `bff_request_forms` in the BFF
  database (`SESSION_STORE=mysql`, created on first use), or memory with
  `SESSION_STORE=memory` (lost on restart). A field is
  `{ key, label, type: text|textarea|number|date|choice, required, options?, help? }`.
  A subcategory's questions follow the service's; the same key overrides.
- **Answers go into iTop**: checked (required, number, YYYY-MM-DD date, one of
  the options; every problem reported at once) and appended to the request's
  description as an HTML "Request details" list, since iTop stores ticket
  descriptions as HTML. iTop, its emails and exports carry them. A service
  with no form leaves the description as written.
- Endpoints: `GET/PUT /api/admin/request-forms[/:scope/:id]` (administrators;
  an empty field list removes a form; the catalogue item must be readable by
  the caller, so tenants edit only their own), `GET /api/request-forms/resolve`
  (staff), `GET /api/portal/request-form` (end users, inside their catalogue).
  `POST /api/portal/requests` takes `answers`; `POST /api/objects/UserRequest`
  takes `formAnswers` and refuses a missing required answer.

**Target date.** Portal tickets carry `targetDate` (iTop's time-to-resolve
deadline, `ttr_escalation_deadline`, from the SLA that applies: customer
contract → service → SLA → SLT for the priority and request type; "" when
none does) and `targetMissed` (`sla_ttr_passed`). Asked only where the
datamodel has them.

`npm run e2e:requests` exercises both against a running BFF (default
`:4040`) and iTop, creating and then deleting its own service and SLA.

## Saved queries

iTop's query phrasebook (`QueryOQL`) and its "Run queries" page, from
**Queries** in the frontend, for all staff (`platform/queries/`):

- `GET /api/queries` (every saved query), `GET /api/queries/:id`,
  `GET /api/queries/options` (record types), `POST /api/queries`,
  `PUT /api/queries/:id`, `DELETE /api/queries/:id`. A query is
  `{ name, description, recordType, conditions, columns }` (conditions are the
  advanced-search criteria, written and read back by
  `platform/admin/conditions.ts` as for notifications and the audit; no dates)
  or, **administrators only**, `{ name, description, oql, columns }`.
- `GET /api/queries/:id/results?page&limit&fields&sort&order` answers in the
  records list shape (plus `recordType`, `columns`);
  `POST /api/queries/run` (`{ query, page, limit, fields }`) runs one without
  saving it; `GET /api/queries/:id/export?format=csv|xlsx|pdf&fields=` is the
  records export, through iTop's exporter.
- **Runs and exports are always made as the caller**, so iTop applies their
  profiles and organisations; `:current_contact_id` / `:current_user_id` are
  bound to them. Never as the service account.
- iTop gives only administrators rights on `QueryOQL`, so the phrasebook is
  **read with the service account**; OQL is sent to administrators only (the
  DTO says `mode: "conditions" | "oql"`). Administrators write as
  themselves. Other staff may save condition queries and change or delete only
  their own (`owner_id` is their contact); those writes go through the service
  account with the BFF as the access control, and the OQL written is built by
  the BFF.
- Administrator OQL is run by iTop (one row, as the administrator) before it
  is saved or run; a refusal is a 400 with iTop's own reason ("Unknown filter
  code - found 'x' at 20 …"). A query must list a class the platform has
  screens for. Queries that need values from a notification
  (`:this->agent_id`, iTop's predefined ones) are listed with
  `runnable: false`.
- iTop requires a description: the name stands in when none is given.

## Problems

Problem management on top of the generic record screens (`modules/problems/`;
the problem record itself, its lifecycle and links stay on
`/api/objects/Problem`). In the frontend: a **Root cause** tab on a problem,
and **Problem trends** in the sidebar.

| | |
| --- | --- |
| `GET /api/problems/:id/analysis` | Root cause, workaround, resolution; the known errors raised from the problem; `available: false` when the iTop lacks the extension below |
| `PUT /api/problems/:id/analysis` | `{ rootCause, workaround, resolution, aiDraft?: { model } }`; writes only what changed. With `aiDraft` (the text started as an AI draft) the History comment and a private-log entry say "drafted with AI (model), reviewed by <name>". 409 without the extension |
| `GET /api/problems/:id/rca-evidence?lookbackHours=72` | The correlation assistant: evidence and ranked likely causes (below) |
| `POST /api/problems/:id/rca-draft` | `{ lookbackHours? }` → an AI draft of the analysis (below). Saves nothing. 403 when AI drafting is off |
| `POST /api/problems/:id/known-errors` | `{ name?, symptom?, domain?, errorCode? }` → 201. Creates a KnownError with the analysis copied (resolution as its `solution`), `problem_id` pointing back, the problem's CIs linked, and the symptom taken from the problem's description unless given. 400 until a root cause or workaround is saved; 409 without the extension |
| `GET /api/problems/trends?period=30d\|90d\|180d\|365d&groupBy=service\|ci\|category` | Incidents and problems opened in the period, per week (up to 90 days) or month, and per service, CI or service subcategory: how many incidents are linked to a problem, the problems involved, and whether the group is **recurring** (3+ incidents in 2+ buckets). Reads at most 5,000 of each, else `truncated: true` |

### Root-cause help: evidence, likely causes, AI draft

The Root cause tab has an **Evidence & likely causes** section and, when
configured, a **Draft with AI** button. Both are help for the problem
manager; neither writes anything.

**Evidence** (`modules/problems/rca-evidence.ts`, no AI). For the problem it
reads, through the caller's own iTop account and the tenant guard (so it
holds only what the caller could open):

- the incidents linked to it, and open or recent (30 days) incidents not
  linked that share a CI, the service subcategory, or a similar title;
- the CIs those tickets name **by hand** (iTop also adds every CI they impact,
  `impact_code = computed`; those are left out as "affected"), and what those
  CIs depend on and what depends on them, from iTop's `impacts` relation
  (`core/get_related`, depth 3, up and down);
- changes on any of these CIs implemented in the look-back before the first
  linked incident (started before it, and ended — or, with no planned end,
  started — after the look-back began), plus the problem's related change
  and changes its incidents are linked to;
- earlier problems on the same CIs or service (with their recorded root
  cause), and known errors recorded on the affected CIs.

A source the caller may not read (no rights to changes, say) is listed in
`unavailable` and the rest still answers. Every query is capped.

**Likely causes** (`rca-scoring.ts`) are scored 0–100, and every point is a
plain reason on screen, e.g. "Finished 2h before I-000123 (+39)", "Touches
SRV-DB-01, named by 7 of 9 incidents (+27)":

| Candidate | Points |
| --- | --- |
| Change | timing up to 40 (still running at the first incident: 40; else 40 × (1 − hours before / look-back)); its CI: up to 35 × the share of incidents naming it (15 for a CI an affected CI depends on, 5 for one that depends on it); up to 25 when iTop links it already (the problem's related change, or incidents raised against it) |
| CI | up to 45 × the share of incidents naming it (2+ incidents), +15 when a change in the window touched it, +10 when a known error is on it |
| Known error | 25 for sitting on an affected CI, up to 35 × that CI's share of incidents |
| Earlier problem | up to 30 for shared CIs, +10 same service, +10 when it has a recorded root cause |

70+ is "high", 40+ "medium". Up to 10 candidates of 10+ points are shown.

**AI draft** (`rca-ai.ts`, `rca.service.ts`). Sends the evidence above, the
problem's description, and the description and **public** log of the first
25 linked incidents to the Claude API, from the BFF only (the key never
reaches the browser), with the official SDK (`@anthropic-ai/sdk`), adaptive
thinking, a JSON schema for the answer, and server-side refusal fallbacks
(`fallbacks: "default"`). Before sending:

- email addresses and phone numbers are replaced by `[email]` / `[phone]`;
  case-log authors are dropped; long texts are cut with a marker;
- one `rca_ai_request` log line records who asked, for which problem and
  tenant, the model, the redaction counts, a SHA-256, and the exact
  (redacted) text sent; `rca_ai_response` records the model that answered
  and the token usage. The API key is never logged.

The draft (root cause, workaround, resolution, a confidence with a note,
and the records it cites, linked on screen) fills the form. Nothing is saved
until the problem manager clicks **Save analysis**; that save is then marked
"drafted with AI (model), reviewed by <name>" in the problem's private log
and History.

| Variable | Default | |
| --- | --- | --- |
| `RCA_LOOKBACK_HOURS` | `72` | How far before the first incident a change still counts (1–720). The screen can pick 24 h – 14 days per view |
| `RCA_AI_PROVIDER` | `anthropic` | Where Claude runs: `anthropic` (the Claude API) or `bedrock` (Amazon Bedrock) |
| `ANTHROPIC_API_KEY` | — | The Claude API key (`anthropic`). **Without credentials for the chosen provider the AI button is hidden** and the evidence still works. Keep keys in `.env` or the environment, never in a committed file |
| `AWS_REGION` | — | Bedrock's region, e.g. `us-east-1` (`bedrock`; required there) |
| `AWS_BEARER_TOKEN_BEDROCK` | — | A Bedrock API key (`bedrock`). Instead, the usual AWS credentials work too: `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`, `AWS_PROFILE`, or the server's role |
| `BEDROCK_MODEL_ID` | `anthropic.claude-opus-5-5` | The model on Bedrock, with Bedrock's `anthropic.` prefix, e.g. `anthropic.claude-sonnet-5` |
| `RCA_AI` | `on` | `off` turns AI drafting off even with credentials |
| `RCA_AI_MODEL` | `claude-opus-5-5` | The Claude model on the Claude API |
| `RCA_AI_EFFORT` | `high` | `low`, `medium`, `high`, `xhigh` or `max`: how hard the model thinks (cost and time grow with it) |
| `RCA_AI_PRIVATE_LOGS` | `off` | `on` also sends the incidents' and the problem's **private** logs |
| `RCA_AI_DISABLED_TENANTS` | — | Comma-separated tenant ids (`TENANCY=on`) for which AI drafting is off |

### AI budgets and cost alerts (AI-15)

Every call to the model spends from the tenant's token budget
(`platform/ai-budget/ai-budget.ts`; tenant `""` without tenancy). Before a
call the BFF reserves its likely size (input text / 3 + the 16,000-token
output cap) and refuses it with **429** when that would pass the tenant's
monthly or daily allowance, or when the user has used their requests for the
hour. After the call it records the provider's reported usage. Parallel calls
count each other's reservations, so a burst cannot overshoot.

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_BUDGET_MONTHLY_TOKENS` | `2000000` | Input + output tokens per tenant per calendar month (UTC). `0` refuses AI |
| `AI_BUDGET_DAILY_TOKENS` | `500000` | Per tenant per day (UTC); `0` = no daily cap |
| `AI_BUDGET_TENANTS` | — | Monthly overrides: `acme=5000000,globex=0` |
| `AI_BUDGET_USER_PER_HOUR` | `20` | Requests per user per hour; `0` = no cap |
| `AI_BUDGET_ALERT_PERCENT` | `80,100` | Thresholds of the monthly allowance that raise an alert |
| `AI_PRICE_INPUT_PER_MTOK` / `AI_PRICE_OUTPUT_PER_MTOK` | `4` / `20` | USD per million tokens, for the cost **estimate** only (first-party Opus 5.5 list prices; set your contract's) |

Usage is kept per tenant and day in `bff_ai_usage`, alerts in
`bff_ai_budget_alerts` (BFF database; memory with `SESSION_STORE=memory`).
Log events: `ai_usage` (info, every call), `ai_budget_refused` (warn) and
`ai_budget_alert` (warn, once per tenant, month and threshold, across
instances). To be paged, add a CloudWatch / Azure Monitor metric filter on
`"ai_budget_alert"` in the server's container logs. `GET /api/admin/ai-usage`
shows an administrator the month's usage, allowance, percentage and estimated
cost for their tenant.

On Bedrock the request is the same (structured JSON, adaptive thinking,
effort) except that Bedrock has no server-side fallback: if the model declines
on safety grounds, the screen says so and the analysis is written by hand.

`npm run e2e:rca` checks the evidence live: it builds CIs with an impact
chain (power source → server → application solution), changes inside and
outside the look-back, a problem with four incidents, a similar unlinked
incident, an earlier problem and a known error; reads the evidence as an
administrator and as a Problem Manager; checks that drafting is refused
without a key; and deletes everything it made. Accounts (MFA on, already
enrolled) go in `backend/e2e.local.json` under `"rca"`:
`{ "orgId": 1, "accounts": { "admin": { "login", "password", "totpSecret" }, "problem": { … } } }`
(on the local iTop, the `e2e.rights.admin` and `e2e.rights.problem` accounts).

### The arcus-problem-rca iTop extension

iTop's Problem has no root cause, workaround or solution: only KnownError
does. `itop-extensions/arcus-problem-rca/` is a small iTop extension of our
own that adds them to Problem (`root_cause`, `workaround`, `solution`, all
AttributeText like KnownError's, in a "Root cause analysis" fieldset). It
changes no other class and nothing in `iTop/`.

The BFF reads and writes these three fields itself, straight through the
tenant-scoped client; they are deliberately **not** in `cmdb-schema.json`.
So an iTop without the extension keeps working everywhere (iTop leaves an
unknown attribute out of a read): only the Root cause tab says the fields
are missing, and saving or raising a known error answers 409. Do not
re-extract the schema from an iTop that has the extension unless every iTop
the BFF talks to has it: the generic screens would then ask every iTop for
the fields.

Installing it on an iTop (an **upgrade**: data is kept, but iTop is in
maintenance mode for the few minutes the setup runs, and the datamodel is
recompiled; back up the database first):

1. Copy the folder into the iTop's `extensions/`:
   `docker cp itop-extensions/arcus-problem-rca <container>:/var/www/html/extensions/`
   then `docker exec <container> chown -R www-data:www-data /var/www/html/extensions/arcus-problem-rca`.
2. Check the module list in `docker/itop-problem-rca-upgrade.xml` against
   the modules that iTop has installed (it is the local iTop's list plus
   `arcus-problem-rca`); set `<database><name>` and `<url>`.
3. Copy the file in and run the unattended upgrade:
   `docker cp docker/itop-problem-rca-upgrade.xml <container>:/tmp/` and
   `docker exec -u www-data -w /var/www/html/setup/unattended-install <container> php unattended-install.php --param-file=/tmp/itop-problem-rca-upgrade.xml`.
   **Run it twice.** The first run compiles the new fields but updates the
   database from the previously compiled model, so the columns are missing
   until the second run (seen on the local iTop, 2026-10-23; each run is
   about a minute of maintenance mode). A failed run leaves iTop in
   maintenance: fix the cause, delete `data/.maintenance`, run it again.
4. `docker exec <container> apache2ctl graceful`, so the web server drops
   the model it has cached (the setup asks for a restart; a graceful reload
   lets requests in flight finish).
5. Check: `core/get` on a Problem with `output_fields=root_cause` returns the
   field, and `npm run e2e:problems` reports "this iTop has the
   arcus-problem-rca extension" and passes.

Installed on the shared local iTop (`:8080`, `itop_prod`) on 2026-10-23,
after a dump of `itop_prod` to `C:\Users\Venkatesh.V\itop-backups\`.

`npm run e2e:problems` keeps MFA on. It signs in as a staff test account
(on the local iTop: `e2e.problems`, Administrator + REST Services User)
whose login and password are in `backend/e2e.local.json` (git-ignored):
`{ "problems": { "login": "…", "password": "…", "totpSecret": "" } }`. On
its first run the script enrols the account in MFA and writes the secret
into that file; afterwards it answers the MFA step with codes made from it.
To start over (new iTop, lost file): create the account (from **Users**, or
in iTop), put its login and password in the file, and remove its MFA
enrolment from **Users** so the next run enrols again.

For production, add the folder to the iTop image's `extensions/` before the
first install, and `arcus-problem-rca` to the install's module list.

## Incidents: on hold, major incidents

On top of the incident screens (`modules/incidents/`) and, for user
requests, the generic record screens.

**On hold.** Putting an incident or a user request on hold needs a reason
(iTop's own `pending_reason`) and a **next-action date**, the day someone acts
on it again (today or later). Both show on the record ("On hold" banner), in
the incident list (under the status), and in the dashboard's My Assignments
(incidents and requests). Once the date has passed the ticket reads
**overdue**, in red and in words, and sorts first in My Assignments. The
incident list's "Show" filter has "Overdue holds".

| | |
| --- | --- |
| `POST /api/incidents/:id/transitions` | `{ action: "hold", pendingReason, nextActionDate: "YYYY-MM-DD", comment? }`: 400 without either, or with a date in the past |
| `POST /api/objects/UserRequest/:id/stimulus` | `ev_pending` with `fields: { pending_reason, next_action_date }`, same rules (the generic hold dialog asks for both). The same for `Incident`. Bulk `ev_pending` on these classes is refused: each needs its own reason and date |
| `GET /api/tickets/:class/:id/pending` | `{ pending: { reason, nextActionDate?, overdue } \| null, extrasAvailable }` for `Incident` or `UserRequest` |
| `GET /api/incidents?overdue=true` | on hold, next-action date before today (iTop's day) |

List rows, the detail and the My Assignments rows carry
`pending: { reason, nextActionDate, overdue }` while on hold.

**Major incidents.** An agent declares an incident major (and clears it);
major incidents carry a "Major" badge in the list, have a "Major incidents"
filter, and every open one is named in a red banner at the top of the
dashboard. Related incidents are linked to the major one as children
(iTop's own `parent_incident_id`); a child shows which major incident it
belongs to. **Stakeholder updates** go on the major incident's public log,
optionally on every open child's log, and optionally by email to the callers
of all of them and to further addresses, one message per address, with
`[I-000123]` in the subject so a reply lands back on the incident (see
"Email to ticket"). Email needs the BFF's SMTP settings (`SMTP_HOST`); without
them the log entries are still made and the answer says no email was sent.

| | |
| --- | --- |
| `PUT /api/incidents/:id/major` | `{ major: true \| false }` |
| `POST /api/incidents/:id/children` | `{ incidentIds: ["…"] }`: links them (an incident linked elsewhere moves); 400 for itself or its own parent |
| `DELETE /api/incidents/:id/children/:childId` | unlinks one |
| `POST /api/incidents/:id/stakeholder-updates` | `{ message, postToChildren?, notifyCallers?, notifyEmails? }` → `{ incident, postedTo, notified, notifyError? }`; 400 unless the incident is major |
| `GET /api/incidents/major` | open major incidents; the dashboard overview carries them as `majorIncidents` |
| `GET /api/incidents?major=true` | major incidents only |

The detail carries `major`, `parentIncident`, `childIncidents` and
`extrasAvailable`.

### The arcus-incident-extras iTop extension

iTop has a pending reason but no date to act again, and no way to mark an
incident as major. `itop-extensions/arcus-incident-extras/` adds
`next_action_date` (AttributeDate) to Incident and UserRequest and
`major_incident` (enum no/yes, default no) to Incident, in the "More
information" fieldset. It changes no other class and nothing in `iTop/`.

As with the problem RCA fields, the BFF reads and writes them itself
(`modules/incidents/ticket-extras.ts`) and they are **not** in
`cmdb-schema.json`, so an iTop without the extension keeps working: holds,
the major flag and stakeholder updates answer 409 naming the extension, the
filters answer an empty page, and the incident screen hides the major panel.
The BFF notices the extension within a minute of its installation, no
restart needed.

Installing it is the same upgrade as for arcus-problem-rca (see "Problems"
above), with `docker/itop-incident-extras-upgrade.xml`: back up the
database, copy the folder into the iTop's `extensions/` (owned by
`www-data`), make `conf/production/config-itop.php` writable, run the
unattended upgrade **twice**, make the config read-only again,
`apache2ctl graceful`. Check the response file's module list against the
iTop's installed modules first, and keep every `arcus-*` extension already
installed in it: an upgrade without a module uninstalls it.

Installed on the shared local iTop (`:8080`, `itop_prod`) on 2026-10-27,
after a dump of `itop_prod` to `C:\Users\Venkatesh.V\itop-backups\`. For
production, add the folder to the iTop image's `extensions/` before the
first install and `arcus-incident-extras` to the install's module list.

`npm run e2e:incidents` checks all of this live, and email to ticket below
(account: `{ "incidents": { "login", "password" } }` in
`backend/e2e.local.json`, MFA on, as for `e2e:problems`; or `E2E_LOGIN` /
`E2E_PASSWORD` against a BFF with `MFA_REQUIRED=off` and an account not
enrolled in MFA).

## Email to ticket

Mail sent to the support mailbox becomes an incident (or a service request:
`MAIL_INTAKE_TICKET=request`); a reply whose subject carries a ticket's ref
(`[I-000123]` or `[R-000123]`, or bare) is added to that ticket's public log
instead, without the quoted thread. It is a poller
in the BFF (`modules/mail-intake/`), running as the service account:

- the sender's address is looked up among the Persons: found, they are the
  caller and the incident is in their organisation; not found, the incident
  goes to `MAIL_INTAKE_ORG_ID` (else the default organisation) with the
  sender named in the description, or the mail is left alone with
  `MAIL_INTAKE_UNKNOWN_SENDERS=ignore`;
- the subject (without `RE:`/`FW:`) is the title, the text is the
  description, origin is "mail";
- the sender gets an acknowledgement with the ref in the subject (marked
  `Auto-Submitted`), so replying threads back (`MAIL_INTAKE_ACK=off` to stop);
- a reply to a **closed** ticket opens a new one of the same kind that says
  which it follows; a **resolved** one gets the reply on its log and, when the
  sender is a known contact, is reopened (`MAIL_INTAKE_REOPEN=off` to stop);
- a request must name its caller, so with `MAIL_INTAKE_TICKET=request` mail
  from an unknown address still becomes an incident;
- attachments are copied to the ticket, through the same file-type and
  malware checks and storage quota as an upload on screen; a refused file is
  named on the ticket. Pictures inside the text are copied too, except small
  ones (under 15 KB: signature logos), at most 20 files an email, and a file
  the ticket already has is not copied again;
- never a ticket: mail from the mailbox itself or from `MAIL_FROM`,
  auto-replies (`Auto-Submitted`, `Precedence: bulk`, `X-Autoreply`…),
  bounces (`mailer-daemon@`, `postmaster@`, `noreply@`) and list mail;
- processed mail is marked read (and moved, if
  `MAIL_INTAKE_IMAP_PROCESSED_FOLDER` is set); a message that fails is
  retried on the next runs and set aside after three.

Administrators can see the last run and start one: `GET /api/admin/mail-intake`,
`POST /api/admin/mail-intake/run`.

**Why not iTop's own mail-to-ticket.** Combodo's "Mail to Ticket Automation"
is a separate download (iTop Hub / GitHub), needs another multi-pass upgrade
of iTop, and polls from iTop's cron with iTop's own rules. The platform
already owns how a ticket is made (caller lookup, default organisation,
tenancy), and the local test mailbox, Mailpit, speaks no IMAP, so it could
not have been tested here. The BFF poller reads the real mailbox over IMAP
and Mailpit over its API, behind one interface.

| Setting | |
| --- | --- |
| `MAIL_INTAKE_SOURCE` | `imap` or `graph` (the real mailbox; Graph: see "Microsoft Graph" below), `mailpit` (local tests only), or unset/`off` |
| `MAIL_INTAKE_ADDRESS` | the support address; locally anything Mailpit receives, e.g. `support@arcus.test` |
| `MAIL_INTAKE_INTERVAL_SECONDS` | default 60 |
| `MAIL_INTAKE_BATCH` | most messages per run, default 25 |
| `MAIL_INTAKE_UNKNOWN_SENDERS` | `create` (default) or `ignore` |
| `MAIL_INTAKE_ORG_ID` | organisation for unknown senders |
| `MAIL_INTAKE_TICKET` | `incident` (default) or `request`: what a new email becomes |
| `MAIL_INTAKE_REOPEN` | `on` (default) or `off` |
| `MAIL_INTAKE_ACK` | `on` (default) or `off`; needs `SMTP_HOST` or `MAIL_OUTBOUND=graph` |
| `MAIL_INTAKE_MAILPIT_URL` | default `http://127.0.0.1:8025` |
| `MAIL_INTAKE_IMAP_HOST` / `_PORT` / `_SECURE` | default `outlook.office365.com`, 993, TLS |
| `MAIL_INTAKE_IMAP_USER` | default the address |
| `MAIL_INTAKE_IMAP_PASSWORD` | basic auth (not Microsoft 365) |
| `MAIL_INTAKE_OAUTH_TENANT_ID` / `_CLIENT_ID` / `_CLIENT_SECRET` | Microsoft 365 app-only OAuth (below) |
| `MAIL_INTAKE_IMAP_MAILBOX` | default `INBOX` |
| `MAIL_INTAKE_IMAP_PROCESSED_FOLDER` | move processed mail there (must exist) |

Locally: `MAIL_INTAKE_SOURCE=mailpit`, `MAIL_INTAKE_ADDRESS=support@arcus.test`,
and send mail to that address through Mailpit's SMTP (`127.0.0.1:1025`). Only
mail to that address is read; Mailpit's read flag marks it processed.

### What IT must give us for the Microsoft 365 mailbox

Microsoft 365 has turned off password (basic) sign-in for IMAP, so the BFF
signs in as an app (OAuth 2.0 client credentials) with access to that one
mailbox. From IT:

1. **The mailbox**: a shared mailbox, e.g. `servicedesk@intertecsys.com`
   (no licence needed), with IMAP enabled for it (`Set-CASMailbox
   -ImapEnabled $true`).
2. **An app registration** in Entra ID, with a client secret (and its expiry
   date, so it is renewed in time): we need the **tenant id**, the
   **client id** and the **secret**.
3. **API permission** on it: Office 365 Exchange Online → Application →
   `IMAP.AccessAsApp`, with admin consent.
4. **Access to the mailbox for that app**, in Exchange Online PowerShell:
   `New-ServicePrincipal -AppId <client id> -ObjectId <enterprise app object id>`,
   then `Add-MailboxPermission -Identity servicedesk@… -User <enterprise app object id> -AccessRights FullAccess`.
   This limits the app to that mailbox.
5. Optionally a folder for processed mail (e.g. `Processed`).
6. Outbound: the acknowledgements and stakeholder updates go through the
   BFF's SMTP settings (`SMTP_*`, see "Switching to the real mail server"),
   ideally sent as that same mailbox so replies come back to it.

Then: `MAIL_INTAKE_SOURCE=imap`, `MAIL_INTAKE_ADDRESS=servicedesk@…`, the
three `MAIL_INTAKE_OAUTH_*` values, and optionally
`MAIL_INTAKE_IMAP_PROCESSED_FOLDER`. The IMAP path was built against
Microsoft's documented flow but has not been run against a real Microsoft
365 mailbox yet; the first run's status (`GET /api/admin/mail-intake`) shows
a sign-in error plainly if a step is missing.

### Microsoft Graph (instead of IMAP and SMTP)

Where IT prefers Microsoft Graph to IMAP/SMTP (or has turned IMAP off), the
BFF reads and sends through Graph with the same app-only sign-in (OAuth 2.0
client credentials against
`https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token`, scope
`https://graph.microsoft.com/.default`; the token is cached until five
minutes before it expires). Code: `platform/auth/graph-mail.ts` (client and
`GraphMailer`) and `GraphSource` in `modules/mail-intake/sources.ts`.

- **Inbound** (`MAIL_INTAKE_SOURCE=graph`): unread messages in the mailbox's
  Inbox (or `MAIL_GRAPH_FOLDER`), oldest first, at most `MAIL_INTAKE_BATCH`; each message's MIME
  (`/messages/{id}/$value`) is parsed exactly as over IMAP, so the
  Message-ID, In-Reply-To/References and the ref in the subject thread
  replies the same way. Processed mail is marked read (`PATCH isRead`);
  `MAIL_INTAKE_IMAP_PROCESSED_FOLDER` does not apply.
- **Outbound** (`MAIL_OUTBOUND=graph`): every email the BFF sends (password
  reset, registration, acknowledgements, stakeholder updates, auto-close)
  goes to `POST /users/{sender}/sendMail` as MIME, so `Auto-Submitted` and
  `In-Reply-To` are kept (Graph's JSON form only allows `X-` headers). No
  `SMTP_*` settings are needed; `MAIL_FROM` and `APP_BASE_URL` still are,
  and `MAIL_FROM` should be the sender mailbox (or one it may send as).
  iTop's own notification emails go the same way with the mail relay
  (`MAIL_RELAY_PASSWORD`, "Mail relay" above); without it they keep iTop's
  own SMTP settings.
- 429 and 503/504 answers are retried up to three times after `Retry-After`
  (capped at 30 s, else a short backoff); a 401 renews the token once.
  Errors name Graph's error message, never the client secret.

| Setting | |
| --- | --- |
| `MAIL_GRAPH_TENANT_ID` | tenant id (GUID) or `contoso.onmicrosoft.com` |
| `MAIL_GRAPH_CLIENT_ID` / `MAIL_GRAPH_CLIENT_SECRET` | the app registration and its secret |
| `MAIL_GRAPH_MAILBOX` | mailbox read by intake; default `MAIL_INTAKE_ADDRESS` |
| `MAIL_GRAPH_FOLDER` | read only this folder (its display name, at the top of the mailbox or inside the Inbox); default the Inbox. For a test installation sharing production's mailbox: a mailbox rule moves the test mail there. A missing folder is an error, never the Inbox |
| `MAIL_GRAPH_SENDER` | mailbox sending outbound mail; default `MAIL_GRAPH_MAILBOX`, else `MAIL_FROM`'s address |
| `MAIL_OUTBOUND` | `smtp` (default; on when `SMTP_HOST` is set) or `graph` |

From IT, instead of steps 1, 3 and 4 above:

1. The mailbox (a shared mailbox is fine; IMAP need not be enabled).
2. The app registration, client secret and its expiry, as above.
3. API permissions: Microsoft Graph → **Application** → `Mail.ReadWrite`
   (inbound) and `Mail.Send` (outbound), with admin consent.
4. **Limit the app to the support mailbox**: without this, application
   permissions reach every mailbox in the tenant. In Exchange Online
   PowerShell, a mail-enabled security group holding only the mailbox, then
   `New-ApplicationAccessPolicy -AppId <client id> -PolicyScopeGroupId <group> -AccessRight RestrictAccess -Description "Service desk mailbox only"`,
   checked with `Test-ApplicationAccessPolicy -Identity servicedesk@… -AppId <client id>`
   (and denied for any other mailbox). Microsoft's newer RBAC for
   Applications (`New-ManagementRoleAssignment` with a management scope) does
   the same.

Then: `MAIL_INTAKE_SOURCE=graph`, `MAIL_INTAKE_ADDRESS=servicedesk@…`,
`MAIL_OUTBOUND=graph`, the three `MAIL_GRAPH_*` credentials and `MAIL_FROM`.
`node --import tsx --test test/mail-graph.test.ts` covers it against a
mocked Graph. Run against a real Microsoft 365 mailbox on 2026-12-16 (docs/testing/TEST_LOG.md):
intake, replies, attachments, acknowledgements, and iTop's notification and
approval emails through the mail relay. Throttling (429) under real load is
still only tested against the mock.

## Changes

Change management on top of the generic record screens (`modules/changes/`;
the change record, its form, links and other actions stay on
`/api/objects/<Class>`). In the frontend: a **CAB & plans** tab on every
change, **Awaiting CAB** in the sidebar, and **Change plan rules** under
administration.

**Plans required by change type.** A change has three plans: implementation,
rollback (iTop's own `fallback`) and test. An administrator decides, per type
(routine, normal, emergency) and per plan, whether it is required to plan,
required to implement, or optional. Defaults: every plan before a normal or
emergency change is planned; only the implementation plan for a routine one.
`ObjectsService` asks the changes service before applying any action
(`addTransitionGuard`), so **Plan** (and **Re-plan**) and **Implement** are
refused with a 409 naming the missing plans, from the record screen, a bulk
action or the API alike (`details: { reason: "plans_missing", gate, missing }`).
A rollback plan given with the action itself counts. The rules are kept per
tenant in the BFF database (`bff_change_plan_rules`, or memory with
`SESSION_STORE=memory`).

**CAB decisions.** A normal or emergency change in Planned waits for the
Change Advisory Board. A **Change Approver** (or an administrator) records
the decision: meeting date, attendees, approved / rejected / deferred,
conditions, notes. Approved applies iTop's Approve with its approval date
(the meeting) and comment ("CAB 2026-10-27: approved. Conditions: …");
rejected needs notes and applies Not approve with them as iTop's reason;
deferred leaves the change waiting. Both are made as the caller, so iTop
checks the Change Approver profile too and History shows them; if iTop
refuses the transition the decision record is removed again. Approve / Not
approve through the generic action is refused on these two types
(`reason: "cab_decision_required"`); the record screen opens the CAB tab
instead. Routine changes never go to the CAB. Every decision is kept, newest
first.

iTop's profiles decide who does what: Change Supervisor validates and
assigns, Change Implementor plans and implements, Change Approver approves.
iTop's REST API does **not** check these per-action grants (`core/apply_stimulus`
only checks that the caller may modify the class), so the changes guard
applies iTop's own change grants from `itop-profiles-itil` to every action on
a change (403, `reason: "profile_not_allowed"`, naming the profile needed;
Administrator and SuperUser may do everything). Other ticket classes still
rely on iTop alone and have the same gap.

| | |
| --- | --- |
| `GET /api/changes/:id/governance` | Type, status, the three plans, this type's rule, the plans missing to plan and to implement, the CAB: required, awaiting, whether the caller can decide, the decisions. `available: false` without the extension below |
| `PUT /api/changes/:id/plans` | `{ implementation?, rollback?, test? }`; writes only what changed. Implementation and test are 409 without the extension; the rollback plan works on any iTop |
| `POST /api/changes/:id/cab-decisions` | `{ meetingDate, attendees[], decision, conditions, notes }` → 201 with the governance. 403 unless Change Approver or Administrator; 400 for a routine change or a rejection without notes; 409 unless the change is planned |
| `GET /api/changes/cab` | Planned normal and emergency changes (at most 500), soonest first, with the last decision and the plans still missing to implement |
| `GET /api/admin/change-rules`, `PUT /api/admin/change-rules` | `{ rules: { routine \| normal \| emergency: { implementation \| rollback \| test: "plan" \| "implement" \| "optional" } } }`; the answer adds `defaults`, `updatedAt`, `updatedBy` |

### The arcus-change-cab iTop extension

`itop-extensions/arcus-change-cab/` adds what iTop's Change lacks, and
changes nothing in `iTop/`:

- `Change.implementation_plan` and `Change.test_plan` (AttributeText, like
  `fallback`), read and written by the BFF only; like the problem RCA fields
  they are **not** in `cmdb-schema.json`, so an iTop without the extension
  keeps working (only these features say so).
- `ChangeCabDecision`: `change_id` (deleted with the change), `meeting_date`,
  `attendees`, `decision`, `conditions`, `notes`, `recorded_by_id`,
  `recorded_at`. Only Change Approver gets write on it (user rights group
  `ChangeCab`); every profile reads it. Tenancy: the tenant's when its
  change is (`scope-rules.ts`).
- iTop's own "mandatory" on `fallback` in Planned is lifted for the three
  change types (it is still asked for at Plan), so the plan rules decide.
  The BFF applies the same at schema load (`relaxFlags` in `schema/load.ts`),
  so the action dialog does not insist on it either. Without the extension
  iTop still refuses a change planned without a rollback plan, with its own
  message.

Installing it is an upgrade, like arcus-problem-rca (above): back up the
database, `docker cp itop-extensions/arcus-change-cab <container>:/var/www/html/extensions/`
and `chown -R www-data:www-data` it, check the module list in
`docker/itop-change-cab-upgrade.xml` against the installed modules (it is the
local iTop's list, `arcus-problem-rca` and `arcus-incident-extras` included, plus
`arcus-change-cab`), copy
it in, run the unattended upgrade **twice**, then `apache2ctl graceful`.
Check: `core/get` on a Change with `output_fields=implementation_plan`
returns the field, and `core/get ChangeCabDecision` answers. Any later
upgrade of that iTop must keep every arcus module in its list.

`npm run e2e:changes` runs the whole flow against a BFF (default `:4020`,
MFA on) and an iTop with the extension, each step as the profile that owns
it. It uses four accounts, `e2e.chg.admin`, `.supervisor`, `.implementor`,
`.approver`, in a team "E2E change team": on its first run it creates them in
iTop as the BFF's service account (`ITOP_*` in `backend/.env`), enrols each
in MFA and keeps logins, passwords and TOTP secrets in `backend/e2e.local.json`
(git-ignored) under `"changes"`. The changes it raises are deleted at the
end; the plan rules are put back as they were.

## Change calendar, risk and reviews; knowledge workflow

None of this needed an iTop extension. What iTop has no field for is kept in
the BFF's own database, table `bff_documents` (tenant, kind, key, JSON body;
`shared/doc-store.ts`, created on first use; memory with `SESSION_STORE=memory`).

**Change calendar** — `GET /api/changes/calendar?from&to[&teamId&ciId&serviceId&orgId]`
(at most 100 days). Changes whose planned start/end overlap the window, with
their CIs (`lnkFunctionalCIToTicket`) and the services those CIs support
(`lnkFunctionalCIToService`). Two changes **clash** when they overlap in time
and share a CI or a service (rejected / not-approved ones never clash; a change
with no end counts as one hour). Clashes are found before filtering. **Blackout
windows** are set under `/api/admin/change-blackouts` and flagged on every
change inside one. Screens: Change calendar (month / week / day), Change
blackouts (admin).

**Risk questionnaire** — weighted questions per change type, answers scored
0–10; the change's score is the weighted share of the maximum (0–100) and the
thresholds make it low / medium / high. `GET|PUT /api/changes/:id/risk`,
model under `/api/admin/change-risk`. Enforced at Plan / Implement through the
changes guard (`ChangesService.addGateCheck`): a **high-risk routine change**
is refused (`risk_needs_cab`: raise it as a normal change, which goes to the
CAB); with "required before plan" set for a type, Plan is refused until it is
answered (`risk_missing`). Shown on the change's CAB & plans tab.

**Post-implementation review** — `GET|PUT /api/changes/:id/pir` once the change
is implemented, monitored or closed: outcome, what went well / badly (required
unless successful), incidents caused (by ref or id, read as the caller),
follow-up actions. `GET /api/changes/pir-due`: implemented or monitored
changes, and those closed in the last 90 days, without a review.

**Impact of a change** — `GET /api/changes/:id/impact?depth=1..10` (default 5,
`refresh=true` skips the cache). From the change's CIs (`lnkFunctionalCIToTicket`,
the first 50), one `core/get_related` call follows iTop's `impacts` relation
downwards from all of them at once (`key` is an OQL `SELECT FunctionalCI WHERE id
IN (…)`). Then: the services every CI in the graph supports
(`lnkFunctionalCIToService`); the **customers** whose `CustomerContract` covers
one of those services and is in force when the change starts (or today if it is
not scheduled: not obsolete, started, not ended); incidents not resolved or
closed on any of the CIs (the newest 100); and **clashes**: the change calendar
over the change's planned span (its own clashes, same CI or service) plus
changes in that span working on a CI this change affects. The answer also gives
a **reach** (`one-team` / `one-service` / `several` / `business`) that the risk
question "what is affected?" shows as a suggestion: a business process or two
customers is the business; two services or applications, several; one, one
service; otherwise one team. Everything is read as the caller; the answer is
cached two minutes per user, change and depth, because the CAB queue asks for
each change it lists and iTop's impact lookup is slow on a large CMDB. Screens:
the change's Impact tab, an Impact column on Awaiting CAB, the hint on the risk
questionnaire.

**Knowledge articles** — FAQs and known errors get a workflow:
draft → in review → published → retired (`/api/knowledge/articles`,
`…/:kind/:id`, `…/:kind/:id/actions`). Any FAQ or known error created through
the BFF starts as its author's draft (a create listener); ones the workflow
never saw count as published. Reviewers are holders of the profiles set under
`/api/admin/knowledge-settings` (default Document author) and administrators;
nobody but an administrator approves their own submission; sending back needs a
comment. Approving or "mark reviewed" sets the next review date (default 180
days); past it, the article is "review due". **Only published FAQs reach the
portal** (`PortalService.useFaqVisibility`). "Was this helpful?" —
`POST /api/portal/faqs/:id/feedback` and `POST /api/knowledge/articles/:kind/:id/feedback`,
one vote per person (a new one replaces it), published articles only; the
article page lists every vote and comment for the author.

Live check: `npm run e2e:change-knowledge` (BFF on :4090 by default; reuses the
`e2e:changes` accounts and makes a portal user once).

## Team dispatch and assignment rules

A ticket can go to a team before anyone in it is chosen; anyone in the team
then takes it (`modules/dispatch/`). In the frontend: **Dispatch to team**
next to Assign on `/incidents/:id` (and `ev_dispatch` on a request's record
screen), **My team's queue** (`/team-queue`) with **Take it**, and
**Assignment rules** under administration (`/assignment-rules`).

| | |
| --- | --- |
| `POST /api/incidents/:id/transitions` `{ action: "dispatch", teamId }` | Sends the incident to a team; `availableActions` offers `dispatch` from New, Escalated TTO and Dispatched (re-dispatch) |
| `POST /api/objects/UserRequest/:id/stimulus` `{ stimulus: "ev_dispatch", fields: { team_id } }` | The same for a request (also from Approved) |
| `GET /api/dispatch/queue` | `{ teams, items, available, truncated }`: tickets of the caller's teams that are Dispatched (or Escalated TTO, its TTO having run out while waiting) with no agent, oldest dispatch first |
| `POST /api/dispatch/:type/:id/take` | `type` = `incident` \| `request`. Assigns it to the caller with iTop's `ev_assign`: 403 `not_in_team` unless they are in its team, 409 `already_taken` once someone has, 400 if it waits in no queue |
| `GET` / `PUT /api/admin/assignment-rules` | `{ rules: [{ id, name, enabled, ticketType?, organizationId?, serviceId?, serviceSubcategoryId?, teamId }], notifyTeam }`, plus `available`, `mailConfigured`, `updatedAt`, `updatedBy` on read |
| `POST /api/admin/assignment-rules/test` | `{ ticketType, organizationId?, serviceId?, serviceSubcategoryId? }` → `{ rule? }`: which rule would route it |

**The rules.** Tried in order; the first enabled rule whose every set
criterion equals the new ticket's (category = incident or service request,
organisation, service, subcategory) dispatches it to its team. Unset criteria
match anything. A ticket nothing matches stays New for the service desk, and
so does one its creator already gave a team or an agent. They apply to every
create, whichever way the ticket arrives (staff form, records form, portal,
email to ticket): `ObjectsService.addCreateListener`. The rule acts, not the
person who raised the ticket, so `ev_dispatch` goes out as the service account
without a stimulus-rights check; a routing failure is logged and leaves the
ticket New. Stored per tenant in the BFF database (`bff_assignment_rules`), or
in memory with `SESSION_STORE=memory`.

**Notifying the team.** With `notifyTeam` on, every dispatch (by a rule or
by hand) emails the team through the BFF's mailer (SMTP, Mailpit locally): the
team's own `email`, or each member's when it has none. The subject starts with
`[ref]`, so a reply lands on the ticket (email to ticket).

### The arcus-ticket-dispatch iTop extension

iTop's lifecycle goes from New straight to Assigned, which needs a team and an
agent. `itop-extensions/arcus-ticket-dispatch/` adds, on Incident and
UserRequest:

- a `dispatched` state: New (and Escalated TTO; Approved for a request) →
  Dispatched by `ev_dispatch`, the team required and prompted, the agent not.
  From Dispatched: `ev_assign` → Assigned (an agent of that team, as usual),
  `ev_dispatch` again (another team), `ev_timeout` → Escalated TTO and
  `ev_autoresolve` → Resolved, as from New. TTO and TTR keep running in it.
- `dispatch_date`, set on every dispatch (the queue's "since").
- `ev_dispatch` for Service Desk Agent and Support Agent (iTop's SuperUser
  profile already had it); `shared/stimulus-rights.ts` carries the same.

Like the other arcus fields, none of this is in `cmdb-schema.json`; the BFF
adds the state at schema load (`withTicketDispatch` in `schema/load.ts`), so
the records screens offer it and prompt for the team. Our status vocabulary
gains `dispatched` ("With team"). Without the extension, `ev_dispatch` is a
409 saying what to install, the incident screen does not offer it, the queue
is empty and the rules route nothing.

Installing it is an upgrade like the others: back up the database, `docker cp`
the folder to `<container>:/var/www/html/extensions/` and `chown -R
www-data:www-data` it, copy `docker/itop-ticket-dispatch-upgrade.xml` (the
local iTop's full list, every arcus and Combodo business-hours module
included, plus `arcus-ticket-dispatch`), run the unattended upgrade twice and
`apache2ctl graceful`. Check: `SHOW COLUMNS FROM ticket_incident LIKE
'dispatch_date'`, and `status` lists `dispatched`. Any later upgrade must keep
`arcus-ticket-dispatch` in its list. Installed on the shared local iTop
(`:8080`) on 2026-10-29.

> **Nothing may precede `<itop_design>` in a `datamodel.*.xml`, not even a
> comment.** iTop takes the document's first node as the delta
> (`ModelFactory::LoadModule`: `childNodes->item(0)`), so a leading comment
> makes it skip the whole file without an error: the module is recorded as
> installed and its dictionary loads, but no class changes.

`npm run e2e:dispatch` (BFF on `:4050`, MFA on, Mailpit on `:8025`) checks it
live: rules saved, tried and applied to an incident (staff form) and a request
(records form) of its own organisation, a ticket of another staying New, each
team's queue, Take it (outsider 403, second taker 409), dispatch by hand,
re-dispatch, Assign from Dispatched, and the team emails. Its accounts
`e2e.dispatch.{admin,desk,a1,a2,b1}`, the "E2E dispatch org" and teams A / B
are made on the first run and kept (`"dispatch"` in `backend/e2e.local.json`);
its tickets are deleted and the rules put back at the end.

## Closing resolved tickets automatically

A resolved request or incident closes by itself when the customer neither
confirms nor reopens it in time (`modules/auto-close/`). iTop declares an
internal `ev_autoclose` stimulus on both classes but gives it no transition
and never applies it, and `cron.php` has no such job, so without this a
resolved ticket stayed Resolved forever.

| | |
| --- | --- |
| `GET` / `PUT /api/admin/auto-close` | `{ enabled, days, requests, incidents, remind, remindDaysBefore }`, plus `mailConfigured`, `checkEveryMinutes`, `updatedAt`, `updatedBy` and `lastRun` (this tenant's last check since the server started) on read. 400 unless `1 ≤ days ≤ 365` and, with `remind`, `remindDaysBefore < days` |
| `POST /api/admin/auto-close/run` | One check now, for the caller's tenant: `{ startedAt, finishedAt, outcomes: [{ class, id, ref, action: closed \| reminded \| failed, reason? }], truncated, error? }` |

**Defaults** (until an administrator saves, on the **Auto-close** page):
on, 7 calendar days, requests and incidents, a reminder 2 days before. They
live in `DEFAULT_AUTO_CLOSE` (`auto-close.service.ts`). Stored per tenant
("" without tenancy) in the BFF database (`bff_documents`, kind
`auto-close`), or in memory with `SESSION_STORE=memory`.

**The check.** The BFF runs it at start and then every
`AUTO_CLOSE_CHECK_MINUTES` (default 60; 0 = never, "Run now" still works),
outside any request, as the service account: per active tenant with its
settings, then once ("" settings) for organisations no tenant owns. It reads
`status = 'resolved' AND resolution_date < now − days` (iTop's clock), up to
500 per class per check, and applies `ev_close` with a public-log note
"Closed automatically after N days with no reply from the customer." It uses
`ev_autoclose` instead if the iTop lifecycle has a resolved → closed
transition for it (an extension could add one). A ticket that changed in the
meantime (the customer reopened or closed it) fails alone and is reported;
the others still close.

**The customer stays in charge until then.** Confirm (`ev_close`) and reopen
(`ev_reopen`) in the portal work as before. Reopening leaves Resolved;
resolving again sets a new `resolution_date`, so the count starts over.
Closed has no transitions: it is final. A comment alone does not stop the
count.

**The reminder.** With `remind` on and a mail server configured, the caller
(their Person's email) gets one email `remindDaysBefore` days before the
ticket closes, subject `[ref] Resolved: title` (a reply lands on the ticket
through email to ticket), with the closing day and a link to
`APP_BASE_URL/portal/requests/:id`. It is sent once per resolution (kept in
`bff_documents`, kind `auto-close-reminded`); a caller without an address is
reported once. A ticket already past its delay when the feature is turned on
closes without a reminder.

Run one BFF: two would both check, and a reminder could go twice.

## Ticket handling: priority override, duplicates, cancel, worklogs, drafts

Five things staff (and, for cancel and drafts, requesters) do to incidents
and user requests (`modules/ticket-handling/`). No iTop extension: each maps
onto iTop's own datamodel, and what iTop has nowhere to keep is in the BFF
database. In the frontend: a **Handling** card on `/incidents/:id` and on a
request's record screen (override, mark as duplicate, log time, cancel, and
what was done), **possible duplicates** and **Save draft** on the new
incident, new request and portal request forms, **Cancel request** in the
portal, **My drafts** (`/drafts`) and **Time logged** (`/time-logged`).

| | |
| --- | --- |
| `GET /api/ticket-handling/:class/:id` | `class` = `Incident` \| `UserRequest`. `{ priority, override?, duplicateOf?, duplicates, cancelled?, can, worklog }` |
| `PUT /api/ticket-handling/:class/:id/priority` | `{ priority, reason }`: override (open tickets; reason required) |
| `GET /api/ticket-handling/:class/:id/duplicates/suggestions` | likely originals of an existing ticket |
| `POST /api/ticket-handling/duplicates/suggest` | `{ class, title, orgId?, callerId?, serviceId?, ciIds? }`: likely duplicates of a ticket being written |
| `POST /api/ticket-handling/:class/:id/duplicate` | `{ originalClass, originalId, note? }` |
| `POST /api/ticket-handling/:class/:id/cancel` | `{ reason }` (staff) |
| `POST /api/portal/requests/:id/cancel` | `{ reason }` (the requester; offered as `cancel` in the ticket's `actions`) |
| `GET` / `POST /api/ticket-handling/:class/:id/worklogs` | entries with totals per agent; `{ minutes, note, workDate? }` |
| `DELETE /api/ticket-handling/worklogs/:entryId` | the author's own entry, or any for an administrator |
| `GET /api/ticket-handling/worklogs/report?from&to&userId` | totals per agent and per ticket (default: the last 30 days), limited to the organisations the account and tenant may see |
| `GET` / `POST /api/me/drafts`, `GET` / `PUT` / `DELETE /api/me/drafts/:id` | the signed-in user's drafts: `{ kind, title?, data }`, `kind` = `incident` \| `user-request` (staff) or `portal-request` (end users) |

**Priority override.** iTop computes `priority` from impact × urgency in
`ComputeValues` on *every* write (both ticket classes), so a priority written
directly is silently put back. The override therefore changes urgency (and
impact only where the matrix row lacks that priority: impact 1 has no P3,
impact 3 no P1) to the closest pair that gives it, and checks iTop computed
it. The ticket then really has that priority in iTop: TTO/TTR, queues, lists
and reports follow it. The reason (with what was changed) is written to the
private log; who, why, and the impact/urgency before are kept in
`bff_priority_overrides` and shown on the ticket. If someone later reassesses
impact or urgency, the override shows as no longer in force.

**Duplicates.** Linked through iTop's parent fields: `parent_incident_id`
(incident → incident, request → incident) and `parent_request_id`
(request → request). iTop has no request parent on an incident, so an
incident cannot be marked a duplicate of a request. The duplicate is resolved
with `ev_autoresolve` (iTop's own "resolved from a parent ticket" transition,
which every open state has, Dispatched included; `ev_resolve` exists only once
assigned), resolution code `other`, and a solution `Duplicate of <ref>: note`;
the original gets a private-log line. Marking needs the `ev_resolve` grant
(Support Agent, not Service Desk Agent). A ticket that is itself a duplicate
cannot be the original. Suggestions: open tickets (same organisation) with
the same caller, a shared CI, the same service, or a similar title (shared
meaningful words), scored and the top five shown; for an incident only
incidents, since only those can be its original.

**Cancel.** iTop has no cancelled state or "cancelled" resolution code, so a
cancelled ticket is resolved (`ev_autoresolve`, from any open state) with
resolution code `other` and the solution `Cancelled by <name>: <reason>`,
then closed (`ev_close`); the reason is also in the private log. Staff need
the `ev_resolve` and `ev_close` grants. A requester cancels from the portal
an open ticket in their portal scope that they may close (the Portal user's
`ev_close` grant); like every portal write it then runs as the service
account, naming them ("… (requester)").

**Worklogs** are in the BFF database (`bff_worklogs`), not iTop:
`Ticket.time_spent` is one duration iTop sets itself on resolve, and a
`WorkOrder` (the only per-ticket child with dates and an agent) is a task that
requires a team and would need invented start and end times for every entry.
An entry is minutes (1 to 24 h), a note, the day (not in the future, at most
a year back) and the agent; reading a ticket's entries first reads the ticket
as the caller, so iTop's own rights and the tenant decide who sees them.

**Drafts** (`bff_drafts`): the form's values as JSON (64 KB at most, 50 per
user), per user and tenant, never visible to anyone else. iTop has no draft
ticket: creating one starts its SLA and notifies. The draft id is in the
form's address (`?draft=…`); submitting the form deletes the draft.

The three tables are created on first use in the session database; with
`SESSION_STORE=memory` they are in memory and lost on restart.

## SLA dashboard

Open incidents and user requests against their SLAs (`modules/sla/`). In the
frontend: **SLA dashboard** in the sidebar (`/sla`), with totals, breakdowns by
team, priority and customer, and every count opening the tickets behind it
(the drill-down is in the URL, e.g. `/sla?state=breached&team=5`). Read-only:
contracts, SLAs and SLTs themselves are edited on the generic record screens.

| | |
| --- | --- |
| `GET /api/sla/dashboard?type=all\|incident\|request` | Counts per state (`within`, `atRisk`, `breached`, `none`) overall, `byTeam`, `byPriority`, `byCustomer` (worst group first; priorities in order). Reads at most 5,000 open tickets per class, else `truncated: true` |
| `GET /api/sla/tickets?type=&state=within\|at_risk\|breached\|none&team=<id>\|none&priority=1-4&org=<id>` | The tickets behind a count, most urgent first (at most 500), each with its TTO and TTR: state, deadline, share of the target used, the target |

How a ticket is classed, from iTop's own stopwatches (`tto`, `ttr`):

- **breached**: `sla_tto_passed` / `sla_ttr_passed` is yes, or the 100% deadline
  (`tto_escalation_deadline`, `ttr_escalation_deadline`) is behind us and iTop's
  cron has not flagged it yet;
- **at risk**: 75% or more of a TTO or TTR target used. iTop has a 75% threshold
  but does not expose it over REST, so the BFF works out the target itself the
  way iTop does (`RESPONSE_TICKET_SLT_QUERY`: the shortest SLT for the metric,
  request type and priority among the SLAs of the ticket organisation's
  customer contracts covering its service) and computes `1 − (deadline − now) / target`.
  A paused TTR (ticket pending) is judged on the time spent so far;
- **within target**: anything else with an SLT; a TTO stopped in time counts as met;
- **no SLA**: no SLT applies.

The ticket's state is the worse of its two stopwatches. Time is counted the
way iTop counts it: wall clock under iTop's default 24x7 computation, or, once
business hours are installed (below), only the open hours of the ticket's
coverage window with holidays left out.

`npm run e2e:sla` checks it live: it builds three services under SLAs with
TTO targets of 600, 1 and 2 minutes on a contract of the account's
organisation, opens an incident on each and a request with no SLT, waits
about 95 seconds, and expects within / breached / at risk / no SLA, the
breakdowns and every drill-down. The account is `{ "sla": { "login",
"password", "totpSecret" } }` in `backend/e2e.local.json`; it must be able to
create services, contracts, SLAs and SLTs. Everything is deleted at the end.

### Business hours

So that TTO and TTR count working time only (`modules/business-hours/`; in
the frontend: **Business hours** under administration, `/business-hours`).
iTop does the counting itself once Combodo's free "SLA considering business
hours" extension is installed; we only manage its data:

- **coverage windows** (`CoverageWindow`): open hours per weekday, several
  periods a day allowed, `24:00` for midnight (`CoverageWindowInterval`);
- **holidays** (`Holiday`, grouped in `HolidayCalendar`s): with the default
  `holidays_oql` (`SELECT Holiday`) every holiday applies to every window;
- **which window each customer contract's service runs in**
  (`lnkCustomerContractToService.coveragewindow_id`). A ticket counts in the
  window of its organisation's contract for its service; with none, 24x7.
  iTop sets a deadline when the stopwatch starts, so a change applies to
  tickets opened (or resumed) after it.

| | |
| --- | --- |
| `GET /api/admin/business-hours` | Windows with their hours and use, calendars, holidays, every contract service with its SLA and window. `available: false` without the extension |
| `POST` / `PUT /api/admin/business-hours/coverage-windows[/:id]` | `{ name, description, intervals: [{ weekday, start, end }] }`; overlapping or inverted periods are a 400. The intervals replace the window's whole set |
| `DELETE /api/admin/business-hours/coverage-windows/:id` | Moves the contract services in it to 24x7 first (iTop would otherwise delete them with it, `DEL_AUTO`); answers `{ detached }` |
| `POST` / `PUT` / `DELETE /api/admin/business-hours/calendars[/:id]` | `{ name }`. Deleting a calendar deletes its holidays (iTop's `DEL_AUTO`) |
| `POST` / `PUT` / `DELETE /api/admin/business-hours/holidays[/:id]` | `{ name, date: "YYYY-MM-DD", calendarId }` (`""` for none) |
| `PUT /api/admin/business-hours/assignments/:id` | `{ coverageWindowId }` (`""` for 24x7) on one contract service (the lnkCustomerContractToService id) |

Without the extension every write is a 409 saying what to install, and the
SLA dashboard counts 24x7. The SLA dashboard reads windows and holidays as
the service account (configuration every agent's dashboard needs).

**Installing the extension** (an upgrade, like the arcus extensions above;
back up first). The modules are Combodo's, AGPL like iTop, published on
GitHub; the iTop Hub store sells (for free) the same code as a package:

1. Fetch the tagged sources and unpack them as the module names:
   `https://github.com/Combodo/combodo-sla-computation/archive/refs/tags/2.4.7.tar.gz` →
   `combodo-sla-computation/`, and
   `https://github.com/Combodo/combodo-coverage-windows-computation/archive/refs/tags/2.1.4.tar.gz` →
   `combodo-coverage-windows-computation/`.
2. Back up the database (on the local iTop the dump runs inside the
   container: `mysqldump -h host.docker.internal -u root itop_prod`, password
   from `conf/production/config-itop.php`, into `C:\Users\Venkatesh.V\itop-backups\`).
3. `docker cp` both folders to `<container>:/var/www/html/extensions/`, then
   `chown -R www-data:www-data` them.
4. `docker cp docker/itop-business-hours-upgrade.xml <container>:/tmp/` (its
   module list is the local iTop's, every arcus module included, plus the two
   new ones) and run the unattended upgrade **twice**:
   `docker exec -u www-data -w /var/www/html/setup/unattended-install <container> php unattended-install.php --param-file=/tmp/itop-business-hours-upgrade.xml`.
5. `docker exec <container> apache2ctl graceful`, then check iTop answers 200
   and `npm run e2e:business-hours` takes the "with the extension" path.

Any later upgrade of that iTop must keep both modules in its list.

Installed on the shared local iTop (`:8080`, `itop_prod`) on 2026-10-28, after
a dump to `C:\Users\Venkatesh.V\itop-backups\` (`config-itop.php` made
writable for the setup and put back to read-only after).

`npm run e2e:business-hours` (BFF on `:4040`, the `"sla"` account, an
administrator): without the extension it checks the 409s; with it, it makes
a window open on one weekday only, puts a contract service in it, and
expects iTop's TTO deadline for a new incident an hour into that day, a week
later once that day is a holiday, the SLA dashboard counting it in working
time, and the contract service kept when the window is deleted.

## Data import and sync

`modules/data-import`, under `/api/admin/data-import` (administrators only).
The screens are **Data import** and **Sync sources** in the Administration
menu. Admins never need iTop's CSV import or Synchro screens.

**Import wizard** (Person, Organization, Team, Location, Server, PC,
NetworkDevice, ApplicationSolution, the software instances and Software;
knowledge articles: FAQ and KnownError; historical tickets: UserRequest and
Incident). `GET /classes` gives each class's `kind` (`records`, `knowledge`,
`historical_tickets`) and the `template` columns the screen offers as a CSV:

| Route | Does |
| ----- | ---- |
| `POST /read` | `{ fileName, content: base64, sheet? }` → headings and rows, from [any common kind of file](#files-an-import-reads). Nothing is kept. |
| `POST /:class/preview` | The dry run: `{ columns, rows, keys }` → per row `create` / `update` (with each field's old → new value) / `unchanged` / `error` (why). Writes nothing. |
| `POST /:class/run` | Plans again against iTop as it is now, then writes with REST `core/create` / `core/update` (changed fields only) in batches of 500, four at a time. One failing row never stops the others. Within the request: for small files and scripts. |
| `POST /:class/start`, `GET /jobs/:id` | The same run in the background (what the screen uses): `202` with a job, then its progress (`planning` / `writing`, rows processed, batches done) and, when `done`, its `reportId`. At most two run at once; jobs live in the BFF process's memory for an hour after they finish. |
| `GET /reports`, `/reports/:id`, `/reports/:id/download` | The last 50 runs per tenant, kept in `bff_import_reports` (memory without MySQL); the download is CSV. |

#### Files an import reads

One reader (`platform/transfer/table`) serves the import wizard, the sync
sources and the Import page of every list
(`POST /api/objects/:class/import/read`, same body and answer). It goes by
what the file holds, not by its name, and answers `{ fileName, kind, sheet?,
sheets?, headingLine, headings, rows }`.

| Kind | Read |
| ---- | ---- |
| Spreadsheets | `.xlsx`, `.xlsm`, `.xlsb`, `.xls` (Excel 95 and later), Excel's XML, `.ods`, `.fods`, `.numbers`, `.dbf`, `.slk`. The sheet with the most data unless `sheet` names another |
| Text | CSV, TSV, any of `, ; tab \|` as separator (or a `sep=` line); UTF-8, UTF-16, Windows Arabic or Western |
| Data | JSON (a list of records, also inside an object), one JSON record per line, XML with a repeated element |
| Documents | A table in a web page, a Word document (`.docx`) or a PDF with real text |

- Title lines above the headings are skipped; `headingLine` says where the
  headings are, and the preview names rows by the file's own lines
  (blank lines between rows are not counted).
- Refused, each with its own message: pictures and scanned PDFs, files with a
  password, the old Word format (`.doc`), damaged files, more than 10 MB.
- A file is parsed in a worker thread with none of the server settings, at most 25 s and
  384 MB, one file at a time, so a hostile or huge file can't stop the BFF.
- `import-values.ts` then turns dates, numbers and choices into iTop's form
  for the field they go to: `25/12/2026` → `2026-12-25` (day first when both
  readings are possible), `1,200` → `1200`, `In stock` → `stock`. A value it
  doesn't understand is left as it is, and the preview says what is wrong.
- The spreadsheet library (SheetJS) is vendored in `backend/vendor`: npm only
  has 0.18.5, which has known vulnerabilities; the maintainer publishes fixed
  versions on its own site. To upgrade, download the new `.tgz` from
  `cdn.sheetjs.com`, change `package.json` and run `npm install`.

A column target is an attribute code, `org_id` by id, or a reference matched
on a field of its target (`org_id->name`, `manager_id->friendlyname`,
`manager_id->email`). References are looked up in batches of 100, four
queries at a time; a value no
record has, or several have, is that row's error. Keys default to email for
people, name for organisations, name + organisation for the rest (name +
system for a software instance); a key that differs only in case matches
and is not an update. An empty cell leaves the field as it is. Most rows per
import: 50,000 (one REST call per written row, so ~20-60 min for the largest
file against a real iTop). A report of more than 5,000 rows keeps no
per-field changes for created rows (line, outcome, id and errors stay).

Knowledge articles are FAQs (matched on `title`, category by
`category_id->name`, which must exist) and known errors (matched on `name`):
the same records the knowledge module reads. iTop keeps no language on
them. An imported article never went through the editorial workflow, so it
counts as published.

Historical tickets (closed and resolved user requests and incidents from a
previous tool) are created once each, directly in their final state:
`status` is `closed` (default) or `resolved`, with the previous tool's
`start_date`, `resolution_date` and `close_date` (a stimulus would stamp
today's date and could notify the caller, so none is applied; iTop takes the
state on insert as its own CSV import does). The column `legacy_ref` (the
previous tool's reference) is required: iTop gives the ticket its own `ref`,
so the old one is written into the description as
`[Imported ticket ref: <ref>]`, and a re-run finds that marker and skips the
ticket (`unchanged`, with its id) instead of duplicating it. A private log
entry says it was imported and that no transitions ran. Only fields a
closed ticket has can be mapped (no SLA flags, no `ref`).

Rights and tenancy: every call runs as the signed-in admin through the
tenant guard, so iTop's profiles apply and a tenant's admin finds only their
organisations (another tenant's organisation is "not found"). Rights errors
show at the run, row by row; REST has no dry run of a write.

**Sync sources** are iTop's own Data Synchro (`SynchroDataSource`), so a feed
behaves exactly as one fed by a Combodo collector:

| Route | Does |
| ----- | ---- |
| `GET/POST /sync-sources`, `GET/PUT/DELETE /sync-sources/:id` | Define a source: target class, columns the feed provides (the rest are left alone), keys (`reconcile`), how a reference is given (`reconciliation_attcode`, e.g. org by name), what happens with no / several matches, and the delete policy (ignore, update e.g. `status:obsolete`, delete, update then delete after N days). Deleting a source drops its data table; the records stay. |
| `POST /sync-sources/:id/run` | `{ columns, rows, simulate }`: one column is `primary_key` (the feed's own id). Loads the file and synchronizes through `synchro/synchro_import.php`; `simulate` runs it all and rolls back. |
| `GET /sync-sources/:id/logs/:logId` | A run's `SynchroLog`, with iTop's trace when `synchro_trace` is on. |

What REST can't do, and the closest workable version:

- **Loading data and running the synchro** have no REST verb. The BFF calls
  `synchro/synchro_import.php` (iTop's HTTP entry point for collectors) with
  the caller's credentials, the way the CSV import calls `import.php`.
- **Scheduling** is not iTop's either: a synchro runs when a feed is posted.
  A recurring feed is a cron job or collector posting the file to
  `synchro_import.php` (or to `POST /sync-sources/:id/run`); runs from any
  sender show in the source's run list. `full_load_periodicity` only tells
  iTop how often to expect a full load.
- **Logs can't be sorted** by REST: the BFF reads the source's log ids and
  fetches the newest.
- Under tenancy a source spans every organisation, so sync sources are the
  platform operator's: a tenant's admin gets 403 (the class is not published
  and the script is refused to tenants).

`npm run e2e:data-import` (BFF on `:4060`, the `"dataImport"` account in
`e2e.local.json`, else `"sla"`; an administrator) imports a throwaway
organisation, servers (from `.xlsx`) and people, checks every preview
outcome and the kept report, defines a sync source, simulates and runs it,
checks the delete policy obsoletes a server that left the feed, and reads
the logs. With `E2E_TENANT_BFF` (a second BFF with `TENANCY=on` and the
`npm run tenants -- seed-test` tenants) it adds the tenant checks.
Everything it creates is deleted at the end.

## Integrations: public API, webhooks, Microsoft Teams

`src/platform/integrations/`. Customer-facing documentation is in `docs/api/` (the OpenAPI document, webhooks, Teams, the deprecation policy); this is how it works inside.

- **API clients** (`clients.ts`) are kept in the document store's `_platform` partition (the token endpoint must find a client before it knows the tenant); each names its tenant. The secret is a salted scrypt hash. `tokenVersion` rises on secret rotation, disable and scope changes, and tokens carry it, so those void tokens at once (other instances: within the 30 s client cache).
- **Tokens** (`tokens.ts`) are HMAC-SHA256-signed claims keyed from `SESSION_SECRET` (random per process without it: one instance only).
- **The guard** (`public-api.ts`, `registerPublicApiGuard`) runs right after the sign-in guard on `/api/public/v1/*`: bearer token, client still valid, IP allow-list, per-client rate limit (in memory, per instance, like the sign-in limits), the route's `config.scope`. It binds a caller `api:<client id>` with `enterServiceContext`, so every iTop call runs as the service account **with the client's tenant bound**: the tenant guard (`platform/tenancy/scoped-client.ts`) isolates exactly as for people. The sign-in guard skips `/api/public/`; the licence guard after it sees the client (read-only mode refuses API writes). Writes are audited (`api_request` in the sign-in audit log).
- **Resources** (`resources.ts`) map public paths to classes; reads and writes go through `ObjectsService`, so validation, create listeners (dispatch, knowledge drafts) and transition guards (change gates) apply. The OpenAPI document is generated from the same table (`openapi.ts`); `npm run api:openapi` rewrites `docs/api/openapi.json`, and a test fails when it is stale.
- **Webhooks** (`webhooks.ts`, `events.ts`): the scoped client reports every create, update and stimulus iTop accepted (`addWriteListener`); `EventSource` coalesces them per record for a second, re-reads the record unscoped as the service account, finds its tenant by `org_id`, and queues a delivery for each matching subscription. Subscriptions, the delivery log and the retry queue are documents in the tenant's partition (so contract-end deletion removes them). Signed per Standard Webhooks; retries after 30 s, 2 min, 10 min, 1 h, 6 h, 24 h; `WEBHOOKS_POLL_SECONDS` drives the retry loop. Destinations resolving to private addresses are refused at send time (a DNS-rebinding window remains between the check and the connect).
- **Teams** (`teams/`, `TEAMS=on`): `POST /api/integrations/teams/messages` checks the Bot Framework JWT (`bot-auth.ts`, keys from Microsoft's OpenID metadata, no extra dependency), then `TeamsService` handles `link`, `approvals`, approve/reject (Action.Submit), `new`. Replies go through `connector.ts` only to `TEAMS_SERVICE_URL_HOSTS`. Links live in `_platform` (`teams_link`), codes in `teams_code`. Actions run as the linked person via `runAs` + `runAsServiceAccount` with the tenant bound, after re-reading the iTop User (`status`, `contactid`).

Settings: `.env.example`, "Integrations". Tests: `test/integrations.test.ts` (auth, scopes, rate limit, IP allow-list, tenant isolation over a small two-tenant iTop, webhook signing, retries and SSRF, the Teams JWT and commands).

## Licensing

Arcus checks a licence signed by Intertec: which edition the customer
bought, for how long, and how much they may use. The design is the
*Arcus Licensing Module: Build Guide*; it lands in phases, and this section
grows with them.

The edition matrix and the limits (`src/platform/licensing/editions.ts`)
were confirmed by Product and Sales on 2026-11-17. Changing them is an edit
to that one file.

| | Essentials | Professional | Enterprise |
| --- | --- | --- | --- |
| Features | tickets, portal, SLAs, knowledge, CMDB, import/export, standard dashboards | adds problems, changes, approvals and forms, custom queries, AI, single sign-on | adds multiple organisations, audit and synchronised sources; premium support included |
| CIs included | 2,500 | 10,000 | 50,000 |
| AI actions per agent, a month | 0 | 300 | 500 |
| Storage (SaaS) | 100 GB | 250 GB | 500 GB |

Packs: 1,000 CIs, 5,000 AI actions a month (Professional and above), 100 GB.

### Where it lives

| Folder | Holds |
| ------ | ----- |
| `src/platform/licensing/sdk/` | The licence format, signing, verifying, term dates, binding and signed documents. Product-neutral and self-contained (only Node built-ins), so it can become a shared Intertec SDK. See its `README.md`. |
| `src/platform/licensing/editions.ts` | Arcus editions (ESS, PRO, ENT), the features each has, the default limits and pack sizes, the agent profiles. Shared by the product and the CLI. |
| `src/platform/licensing/licence.verify.ts` | Arcus on top of the SDK: product `arcus`, the `entitlements` check, the trusted keys of this build. |
| `src/platform/licensing/issuer/` | Issuing (Intertec only): building a licence from an order, the signers (development key, AWS KMS), the licence register. |
| `src/cli/licence.ts` | `npm run licence`. |

A licence's JSON carries the common fields (`product`, `licence_id`,
`customer_name`, `order_ref`, `licence_type`, `term_years`, `issued_at`,
`valid_from`, `expires_at`, `maintenance_until`, `grace_days`, `binding`,
`instances`, `key_version`, `alg`, `kid`) and an `entitlements` object with
the Arcus ones (`edition`, `deployment`, `named_seats`, `concurrent_seats`,
`ci_limit`, `node_limit`, `ai_actions_per_month`, `storage_gb`, `features`).

### The licence module: states and read-only mode

`LICENSING` (`off`, `warn`, `enforce`; default `off`) decides whether it is
loaded at all; `docs/deployment.md`, "Licensing", has the rollout. With it
on, `licence.service.ts` keeps one status per **scope** in memory: each
tenant with `TENANCY=on` (SaaS, binding `tenant:<id>`), else the
installation (binding `install:<installation id>`). Every minute it re-reads
the licences (a key saved on another instance applies everywhere) and works
out the state from the date:

| State | When | Blocked (with `enforce`) |
| --- | --- | --- |
| `valid` | verified, inside its dates | nothing |
| `expiring_soon` | the last 30 days | nothing; banner for administrators |
| `grace` | after the end date, within `grace_days` | nothing; banner for every agent |
| `read_only` | grace over | every change by an agent |
| `evaluation_mode` | no valid licence: edited, another tenant's or installation's, a non-production key on a production installation, the clock moved back more than a day, or (SaaS) none installed | as read-only, plus an audit event |
| `trial` | a deployed installation with no licence, first 30 days | nothing |
| `evaluation_expired` | an evaluation licence or the trial has ended | as read-only |

Non-production licences and lapsed maintenance are flags on the status,
not states: a non-production key shows a banner to everyone, always.

- **Read-only** (`licence.guard.ts`): one hook after the sign-in guard
  refuses any change by staff with `403 LICENCE_READ_ONLY`. Always allowed:
  every GET (reads, exports), sign-in and out, `/api/licence*`, the user's own `/api/me/*` (preferences, drafts; approval decisions change records and are refused),
  the requester portal, and the POSTs that only read (`/api/queries/run`,
  the delete plan, duplicate suggestions, the assignment-rule test, the
  root-cause draft). With `warn`, the refusal is recorded as `would_refuse`
  once a day per kind of request and the request goes through.
- **The clock**: the latest time ever seen is kept per scope; a current time
  more than a day earlier puts the scope in evaluation mode and the high
  water mark is used, so the term is never extended. It recovers when the
  clock is right again.
- **Several licences per scope** are kept, never overwritten: the newest one
  that verifies and has started wins, so a renewal can be installed early.
- **Tables** (created on first use, in the BFF database with
  `SESSION_STORE=mysql`): `bff_installation` (the installation id, a random
  UUID made on first start, and its report-signing key pair, the private
  half sealed with `SESSION_SECRET`), `bff_licences`, `bff_licence_state`,
  `bff_licence_events` (key uploaded, state changed, clock warning, tamper
  detected, refused, would refuse).

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /api/licence/status` | every signed-in user, requesters too | edition, features, state, days left, the banners for this user |
| `POST /api/licence/check` | administrators | checks a key without saving it: what it grants, what would change ("Edition PRO → ENT") |
| `PUT /api/licence` | the installation's administrators; with `TENANCY=on`, platform operators only | saves a checked key; it applies at once. A key issued before the one installed needs `confirmOlder: true` |

A key that fails the check is never saved. The frontend shows the banners in
the staff shell and the portal (`frontend/src/features/licensing/`); with
licensing off the status route does not exist and the app shows none.

### Edition gating

With `LICENSING=enforce`, a customer sees and reaches only what their edition
includes (FUN-03); a new key changes that within a minute, with no restart.
The features and which edition has each are in `editions.ts`.
Every door into a feature is gated, for staff (requesters are never gated):

| Door | How |
| --- | --- |
| 1. Business modules | Each entry in both registries has a `feature`. The module's routes (as it registers them, wherever they live) answer `403 LICENCE_FEATURE`; `GET /api/meta/modules` leaves it out; the frontend drops it from the sidebar and palette, and its routes show "Not included in your edition". |
| 2. Platform routes | `ROUTE_FEATURES` in `editions.ts`: saved queries (`analytics`; the standard overview dashboards are in every edition), approvals (`approvals_forms`), audit and synchronised sources (`audit_sync`), organisation admin (`multi_org`), the AI root-cause draft (`ai`). It also overrides a module's feature for one route. Single sign-on (`sso`) is checked at sign-in instead, once the user is known: requesters are never refused, and staff only when they can sign in with a password (otherwise it is recorded and allowed, so nobody is locked out). |
| 3. Record classes | `CLASS_FEATURES` in `editions.ts` (`Change` and its subclasses, `Problem`, `KnownError`, audit classes): any route with a `:class` (records, export, pickers, history, schema, import preview) and a saved query's `recordType`, also when a stored query is opened, run or exported by its id. `GET /api/meta/navigation` leaves those classes' menu entries out. |

A refusal is `403 {"error": {"code": "LICENCE_FEATURE", "message", "details": {"feature", "edition", "includedIn"}}}`
and a `refused` licence event (once a day per route). With `warn` nothing is
hidden or refused; it is recorded as `would_refuse`. Nothing is deleted: a
downgrade hides records, an upgrade brings them back, and an administrator
can still export a hidden class's records (`GET /api/objects/:class/export`
is never gated for administrators).

### Limits and metering

Each limit is checked where usage grows, counted live at that moment, and
kept as a daily figure (`usage.service.ts`, `usage.guard.ts`). The rule for
every limit (LIC-09): a warning at 80% and 100%, then 10% more is allowed,
then **new** use of that kind pauses with `403 LICENCE_LIMIT`
(`details: {metric, used, limit}`). Existing use is never taken away. With
`warn` the refusal is recorded as `would_refuse` and the request goes through.
The limits come from the licence; the defaults per edition are in `editions.ts`.

| Limit | Counted as | Checked |
| --- | --- | --- |
| Agents (`named_seats`) | enabled staff accounts holding an agent profile (`AGENT_PROFILES` in `editions.ts`), in the tenant | creating an account, enabling one, or adding an agent profile (`UsersService`): "All 60 agent seats are in use." |
| Agent sessions (`named_seats + concurrent_seats`) | agents with a request in the last 15 minutes (signing out frees one at once) | sign-in of an agent not already active (`SignInFlow`) |
| CIs (`ci_limit`) | `FunctionalCI` and its subclasses in the tenant | creating a CI record, a data import into a CI class, a synchronised source run; editing existing CIs always works |
| AI actions (`ai_actions_per_month`) | each AI root-cause draft that answered, per calendar month | just before the draft |
| Storage (`storage_gb`, SaaS) | bytes uploaded as attachments | a staff upload; requesters' uploads are counted, never refused |
| Monitored nodes (`node_limit`) | not counted: event management is not built | — |

- Warnings show to administrators as a banner and are recorded once a day as
  a `limit_warning` licence event, not on every request.
- `bff_usage_daily` keeps, per scope and day, agents, peak sessions, CIs, AI
  actions and bytes stored; written every hour and at shutdown, kept two years (when older days are dropped, their stored bytes are carried forward, so the storage total still counts those files).
- Seats and CIs shown in banners are at most five minutes old; the checks
  count live, so two administrators cannot both take the last seat.

### The licence page, the EULA and the usage report

**Administration → Licence** (`frontend/src/features/licensing/`, administrators only):

- **Summary**: customer, edition, licence type, dates, days left, state, licence id, order.
- **Usage against entitlement**: agents, agent sessions, CIs, AI actions this month, storage, with a bar coloured at 80% and 100%.
- **Install a licence**: paste the text or choose the `.lic` file. It is checked first (`POST /api/licence/check`) and the page lists what changes ("Agents 60 → 80") before **Install licence**. A key that fails the check is never saved. In SaaS a tenant administrator sees the licence read-only: the platform operator installs keys.
- **EULA (LIC-17)**: on a deployed installation, the first administrator to install a key accepts the end-user licence agreement with it (`acceptEula` on `PUT /api/licence`; without it the install is refused). In SaaS, the tenant's first administrator accepts the terms of service (`POST /api/licence/eula`); until then administrators see an "Accept the terms" banner. Acceptance is recorded with the name, time and agreement version on the licence row (`eula_version`) and as a licence event.

The texts are in `src/platform/licensing/eula.ts`: the end-user licence agreement for deployed installations, and the terms of service for SaaS. They are an **interim version** (`eula-2026-11-19`, `saas-terms-2026-11-19`), written until Legal's final agreements arrive.

**Replacing the text:** edit it in `eula.ts` and give it a new `version`. Only an acceptance of the current version counts:
- every tenant and installation sees an "Accept the …" banner for administrators;
- the Licence page shows the new text with an Accept button (`eula.outdated` is true);
- the next deployed key install asks for it.
- **Usage report (LIC-14)**: `GET /api/licence/usage-report?from=&to=` downloads a signed JSON document: the licence, the limits, the daily figures and the peaks, signed with the installation's own Ed25519 key (made on first start, in `bff_installation`). Intertec checks it against the public key the installation registered: `npm run licence -- verify-report usage.json --key installation-public.pem`. The page shows the installation id and that public key (deployed).
- **History**: keys installed, state changes, warnings, refusals, terms accepted (`bff_licence_events`).

`GET /api/licence` (administrators) returns all of it in one call; it answers 404 when licensing is off, and the page then says so.

### The licence desk: the operator's Licences page

**Administration → Licences**, for platform operators (`PLATFORM_LOGINS`) on
the platform's own address only (`/api/platform/licences*`; anyone else gets
403). The same code as the CLI (`issuer/desk.ts`):

- **Register** (LIC-02): every licence issued, re-issued or revoked, who, when
  and why, filterable by customer. Nothing is deleted.
- **Issue a licence** from an order. For a **new SaaS customer**, the form
  also creates the tenant (id, site host names, organisations) in the same
  step, and the licence is installed for it at once. The order is checked
  before anything is saved, so a refused order creates no tenant. A deployed
  customer's licence is downloaded as a `.lic` file to send to them.
- **Re-issue** (upgrade, more agents, moved): a new licence id that replaces
  the old one in the register, the same end date unless the term changes;
  SaaS licences are installed straight away.
- **Revoke**: SaaS revocation takes effect at once on this instance and at
  the next minute's refresh on the others (the licence module reads revoked
  ids from the register); the tenant goes to evaluation mode.
- **Renewals due** (SAS-03): current licences ending within 30, 60 and 90 days.

The server signs only with `LICENCE_SIGNER` set: `dev` on a development
build, `kms` in production, which needs `kms:Sign` on the licence key for the
server's role (not granted today: `deploy/aws/terraform/licensing.tf` gives
it to the issuer role only). Without a signer the page lists and revokes,
and licences are issued with the CLI.

### Deployed installations: binding, activation, revocation

A deployed licence is bound to the **installation id** (a random UUID made
on first start and kept in `bff_installation`, so it survives restarts,
container and server replacement: LIC-07) and, once Arcus runs in
Kubernetes, the **cluster id** (`LICENCE_CLUSTER_ID`, the namespace UID).

- **Activation** (Licence page → *Create activation request*,
  `POST /api/licence/activation-request`): the installation signs a small
  request with its own key: installation id, cluster id, its report public
  key, the version and release date, the order reference. **Online**
  (`LICENCE_ACTIVATION_URL` set), it is sent to Intertec's activation
  address and the licence that comes back is installed at once; if the
  address cannot be reached, the request comes back to download instead.
  **Offline**, the administrator downloads `arcus-activation-request.json`
  and carries it to Intertec, then installs the `.lic` that comes back.
- **Intertec's side**: `npm run licence -- activate request.json --type subscription --term 1 --edition PRO --agents 20`
  checks the request (signed by the key it carries, unaltered), issues the
  licence bound to `install:<id>[;cluster:<id>]`, records the installation's
  report key in the register (to check its usage reports), and writes the
  `.lic` response file. Intertec's online activation address itself is not
  part of this repository.
- **Moved to another cluster** (a restore elsewhere, LT-12): the licence
  keeps working for 14 days in the `reactivation` state, with a banner,
  while a re-issued licence is asked for; then evaluation mode. The window
  is kept in `bff_licence_rebind`.
- **Revocation**: SaaS reads the platform's register (above). A deployed
  installation that may reach the internet fetches Intertec's signed
  revocation list from `LICENCE_REVOCATION_URL` at start and daily; a list
  that does not verify against Intertec's keys is refused and recorded.
  Intertec signs it with `npm run licence -- revocation-list --out revoked.json`.
  Offline installations rely on expiry.
- **Perpetual licences** (LIC-11): `ARCUS_RELEASE_DATE` (set by the image
  build) is this release's date; a perpetual licence whose maintenance ended
  before it is refused (keep the earlier release, or renew maintenance).
  The release in use keeps running after maintenance ends. Unset: no check.

### Issuing licences: `npm run licence`

```bash
npm run licence -- dev-key        # once: a local development key pair in .licence-dev/
npm run licence -- issue --customer "Example Co" --order SO-45678 \
  --type subscription --term 3 --edition PRO --deployment saas \
  --binding tenant:acme --agents 60 --valid-from 2026-12-01 --out acme-2026.lic
npm run licence -- reissue ARC-2026-000001 --reason upgrade --edition ENT --agents 80
npm run licence -- revoke ARC-2026-000001 --reason "contract ended"
npm run licence -- list [--customer "Example Co"]
npm run licence -- verify acme-2026.lic [--tenant acme]
npm run licence -- verify-report usage.json --key installation-public.pem
npm run licence -- activate request.json --type subscription --term 1 --edition PRO --agents 20
npm run licence -- revocation-list --out revoked.json
```

- **Limits come from the edition and the packs** (`--ci-packs`, `--ai-packs`,
  `--storage-packs`), from `editions.ts`: PRO with 60 agents is 10,000 CIs and
  18,000 AI actions a month. AI packs are refused on Essentials (no AI there).
  Enterprise includes `premium_support` without `--addon`. `--concurrent`, `--addon byok|dedicated_instance|premium_support`,
  `--instances production,nonprod,standby` (default `1,1,1`).
- **Types:** `subscription` (`--term 1|3|5`; ends the day before the
  anniversary), `perpetual` (deployed only; maintenance for a year),
  `evaluation` (30 days, no grace), `nonprod`. Grace is 30 days unless `--grace-days`.
- **Binding:** `tenant:<id>` for SaaS, `install:<uuid>` for a deployed installation.
- **Re-issue** keeps everything from the old licence and changes only what
  you pass; the end date stays unless `--term`, `--valid-from` or `--expires`
  changes it. The new licence gets a new id and the register records which
  one it replaces.
- **The register** (LIC-02): every issue, re-issue and revocation, who and
  why. In the BFF database (`bff_licence_register`) with
  `SESSION_STORE=mysql`, else the file `LICENCE_REGISTER_FILE`
  (default `.licence-dev/register.json`). Rows are never deleted.
- **Signing.** `LICENCE_SIGNER=dev` (the default) signs with the local
  development key: licences carry `kid: dev`, and a production build
  (`NODE_ENV=production`, as the BFF image sets) refuses them, and refuses
  to sign with it. `LICENCE_SIGNER=kms` signs in AWS KMS (the AWS SDK, with
  whatever credentials the process has: the licence-issuer role on an
  operator's machine, the instance role on the server): `LICENCE_KMS_KEY_ID` (default
  `alias/arcus-licence-signing`), `LICENCE_KMS_KID` (the kid its public key
  has in `sdk/public-keys.ts`), `LICENCE_KMS_ALG` (`RSA-PSS-SHA256`, or
  `Ed25519`), `LICENCE_KMS_REGION`. The CLI needs no system-of-record settings.
- `.licence-dev/` and `*.lic` files are in `.gitignore`: never commit a key
  or a customer's licence.

The KMS key and the issuer role are in `deploy/aws/terraform/licensing.tf`.
**They exist since 2026-11-19** (`alias/arcus-licence-signing`, RSA 3072, kid
`arcus-2026-1`). The choices are in `deploy/aws/terraform/licensing.auto.tfvars`,
which is in Git because every apply needs them:
- issuers: VenkateshV;
- custodians: VenkateshV and Sai;
- `licence_server_signs = true`, so the server's instance role may sign too
  (the operator Licences page with `LICENCE_SIGNER=kms`).

Its public half is in `sdk/public-keys.ts`, so every build trusts it.

Issuing with the real key, from an operator's machine (PowerShell). Take on
the issuer role with an MFA code from an authenticator app; a passkey or
security key works only in the console:

```powershell
$code = Read-Host "MFA code"
$c = (aws sts assume-role --role-arn arn:aws:iam::557690608274:role/arcus-servicedesk-licence-issuer `
  --role-session-name licence-$env:USERNAME --serial-number <your MFA device ARN> --token-code $code `
  --output json | ConvertFrom-Json).Credentials
$env:AWS_ACCESS_KEY_ID = $c.AccessKeyId; $env:AWS_SECRET_ACCESS_KEY = $c.SecretAccessKey; $env:AWS_SESSION_TOKEN = $c.SessionToken
$env:AWS_REGION = "us-east-1"; $env:LICENCE_SIGNER = "kms"; $env:LICENCE_KMS_KID = "arcus-2026-1"
npm run licence -- issue ...
```

The credentials last an hour.

The pipeline stamps each BFF image with its build day (`ARCUS_RELEASE_DATE`,
in `deploy/aws/buildspec-build.yml` and `backend/Dockerfile`): a perpetual
licence refuses a release built after its maintenance ends.

### Live check

`npm run e2e:licensing` runs the licence journey against a running BFF and
the local system of record: Essentials installed, its gating (changes,
problems and custom queries refused; tickets and the standard dashboards
answer), an edited licence refused, the upgrade to Professional, the usage
counted live, the signed usage report. Start a BFF for it with
`PORT=4610 LICENSING=enforce LICENCE_SIGNER=dev`, and put a staff
Administrator enrolled in MFA in `e2e.local.json` under
`{ "licensing": { "admin": { "login", "password", "totpSecret" } } }`.
The licences it installs stay in the BFF database: on a shared development
database, drop the `bff_licence*`, `bff_installation` and `bff_usage_daily`
tables afterwards, so licensing starts from its trial again.

## Platform features: flags, packages, restore, encryption, orders, evaluations

Readiness items PAT-07, BKP-15/FUN-19, BKP-08/09, DPP-08, SAS-03, SAS-05,
FUN-12 and AI-13, all in `src/platform/` and registered by
`platform/product-routes.ts`. Each one is behind a feature flag
(`feature-flags/`); the risky ones are off by default. Full description:
[docs/product/15-product-features.md](../docs/product/15-product-features.md).

| Setting | What |
|---|---|
| `FEATURE_FLAGS` | environment defaults, e.g. `config_packages=on,help_tours=off` |
| `FIELD_ENCRYPTION_KEY` (+ `_KEY_ID`) or `FIELD_ENCRYPTION_KMS_KEY_ID` (+ `_KMS_REGION`) | the key that wraps each tenant's data key (DPP-08) |
| `ORDERS_NOTIFY_EMAIL`, `ORDERS_CHECK_HOURS` (24) | renewal reminder copies and frequency (SAS-03) |
| `EVALUATION_DAYS` (30), `EVALUATION_CHECK_HOURS` (6) | evaluation tenants (SAS-05) |
| `AI_MODEL_NOTICE_DAYS` (30) | least notice for an AI model change (AI-13) |

Every iTop call goes through `encryptingClient` (`field-encryption/encrypting-client.ts`)
wrapped round the tenant-scoped client: with no field chosen it passes
calls through unchanged. Tenant restore is command-line only
(`npm run data -- restore-plan | restore | restore-copy`,
[docs/operations/tenant-restore.md](../docs/operations/tenant-restore.md)).

## What this layer is actually for

Five upstream behaviours make a direct browser-to-iTop integration painful.
Each is handled here once, rather than in every frontend.

### 1. iTop returns HTTP 200 for everything

Failures come back as `200` with a `code` field in the body
(`RestResult.php`). A browser `fetch` sees success and a frontend has to
re-implement the mapping. `src/itop/codes.ts` maps those codes onto real
statuses, including two cases iTop collapses into the generic
`INTERNAL_ERROR` (100):

| iTop | Meaning | BFF status |
|---|---|---|
| `0` | OK | 200 |
| `1` | unauthorized / insufficient rights | 403 |
| `12` | UNSAFE — delete would cascade | 409 |
| `13` | invalid page | 400 |
| `100` + `"Invalid object …"` | object missing | **404** |
| `100` + `"Several items found …"` | ambiguous key | **409** |
| `100` otherwise | genuine upstream fault | 502 |
| `2`–`6`, `10`, `11` | malformed request — a bug *here* | 500 |

### 2. Writes silently require a `comment`

`RestUtils::InitTrackingComment` calls `GetMandatoryParam($oData, 'comment')`,
so **every** create / update / delete / stimulus fails without one. The BFF
always sends it, falling back to `ITOP_DEFAULT_COMMENT`.

### 3. `objects` has three different shapes

`core/get` returns:

- a **map** of `"Class::id" → object` for a single-class query
- an **array** of `{ alias → object }` when the OQL selects more than one class
- **`null`** when nothing matched — PHP leaves the property uninitialised

`src/itop/normalize.ts` collapses all three. Getting this wrong means a JOIN
query or an empty result set crashes the caller.

### 4. iTop cannot sort

OQL has no `ORDER BY` production (`core/oql/oql-parser.y`), and `core/get`
hardcodes `DBObjectSet`'s `$aOrderBy` to `[]`
(`restservices.class.inc.php:556`). There is no sort parameter to pass.

It does *order*, though: with no order given, `DBObjectSet` falls back to the
class default (`dbobjectset.class.php:691`), which is `friendlyname` unless the
datamodel declares one — `ref` ascending for tickets. So "the first page" is the
oldest rows, not the newest; the dashboard's recent-incidents list reads the
last page for that reason.

So `?sort=` is implemented **in the BFF**: it fetches the whole matching set
(capped at `SORT_ROW_CAP`, 2000 rows), orders it, and slices the page.
Responses carry `sortedInBff: true` so this is never invisible. Past the cap
you get a `400` telling you to narrow the query rather than a quietly
mis-sorted page.

Unsorted listing uses `limit`/`page` natively and stays cheap.

### 5. The total row count is only in prose

Pagination needs a total, and the only one available is the `"Found: N"` text in
`message`. `DBObjectSet::Count()` builds it with `limit=0`
(`dbobjectset.class.php:808`), so `N` *is* the across-all-pages total. Parsed in
`parseFoundCount`, with a fallback so a format change degrades instead of lying.

### 6. Datetimes have no time zone

iTop stores a DateTime as wall-clock text on its own clock
(`"2026-10-20 14:04:17"`, `timezone` in config-itop.php), with no offset. A
browser elsewhere would read that as its own local time and be hours out.
The BFF knows iTop's zone from `ITOP_TIMEZONE` (default `Europe/Paris`) and
converts at the edges, in `shared/itop-time.ts`:

- **Out:** every DateTime attribute, case-log entry date and stopwatch
  deadline goes to the browser as an exact ISO instant
  (`"2026-10-20T12:04:17.000Z"`): records (`ObjectsService`), tickets,
  the portal, history, the dashboard, the notification send log and the bell.
  Date-only attributes (AttributeDate) are calendar days and stay `YYYY-MM-DD`.
- **In:** a DateTime written or filtered on may be an ISO instant (what the
  frontend sends); it is moved onto iTop's clock. Wall-clock text and bare
  days are read as iTop's own, as before.
- **Days:** the dashboard's ranges, trend buckets and change week are iTop's
  calendar days, whatever zone the BFF host runs in.

Exports (`transfer`) are iTop's own files and keep iTop's wall-clock text.

---

## Schema-driven, and schema corrections

The API surface is generated from `cmdb-schema/cmdb-schema.json`, which covers
the **whole iTop datamodel** — 146 classes (40 CI, 8 ticket, 98 other), not just
the CMDB. This BFF is the frontend's only door to iTop, so a class missing from
that file does not exist as far as any consumer is concerned.
`extract-schema.py` excludes only iTop's own bookkeeping classes (audit trail,
event log, async tasks) and classes that appear as bare forward references
because the module defining them is not installed — `Problem` is one of those
in this instance.

Note the corollary: the compiled datamodel declares attributes that reach into
uninstalled modules (`Incident.parent_problem_id`). iTop's *running* model has
no such attribute and rejects the entire request if it is named in
`output_fields`, so those fields — and any `ExternalField` resolved through one
— are dropped from the automatic field sets.

Every field carries a `ui` category and a `widget`, so a frontend can render
forms generically:

| `ui` | meaning | writable? |
|---|---|---|
| `scalar` | plain editable value | yes |
| `picker` | `ExternalKey` → write the integer id | yes |
| `readonly` | `ExternalField`, computed via a key | **never** |
| `related` | `LinkedSet` — a related-objects tab | no |
| `ignored` | not data at all | no |

**Writes are filtered against this on the way through**
(`src/services/write-validation.ts`). Sending `brand_name` on a `Server` is
rejected with a message naming `brand_id` instead, because iTop computes
`brand_name` from that key.

### Corrections applied at load

`extract-schema.py`'s `ui_category()` only special-cases `ExternalField`,
`ExternalKey` and `LinkedSet*`, so two iTop types fall through to `scalar`
incorrectly. The BFF fixes both on load and reports them:

```bash
curl http://127.0.0.1:4000/api/meta/diagnostics
```

| Class.field | Problem | Corrected to |
|---|---|---|
| `Organization.parent_id`, `Group.parent_id` | `HierarchicalKey` is a foreign key to the same class. As `scalar` a generic form renders a text input and writes a string where an integer id belongs. | `picker` |
| `Organization.overview`, `Team.overview` | `Dashboard` is a rendered view, not stored data, but landed in `writable`. | `ignored` |
| `Organization.deliverymodel_id` → `DeliveryModel`<br>`Document.documenttype_id` → `DocumentType` | Target class absent from the export, so the dropdown has nothing to list. | flagged `targetAvailable: false` |

The first two are worth fixing upstream in `extract-schema.py`. The last two no
longer have an export fix available: the script now exports the whole datamodel,
so a target that is still absent means the iTop module defining it is not
installed. This layer compensates either way, and such fields are kept out of
`output_fields` so they cannot break a query.

---

## API

### Meta

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/meta/classes` | all classes, grouped into `ci` / `abstract` / `lookup` |
| `GET` | `/api/meta/classes/:class` | full field descriptors, lifecycle, writable/readonly split |
| `GET` | `/api/meta/classes/:class/fields/:attcode/options` | picker options, honouring the datamodel filter |
| `GET` | `/api/meta/diagnostics` | schema problems found at load |
| `GET` | `/api/meta/operations` | verbs this iTop build exposes |

### Screen endpoints

Unlike `/api/objects/*` these are not generic: they exist so one screen costs one
request instead of a dozen round trips, and they are where iTop's vocabulary is
translated into the frontend's (`assigned` -> `open`, priority `1` -> `critical`).

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/dashboard/overview?range=24h\|7d\|30d\|90d` | KPIs, trend, category split, SLA breakdown, recent incidents, catalogue, change calendar, FAQs |
| `GET` | `/api/nav/counts` | sidebar badge counts for the whole shell |

`myAssignments` is always empty today: the BFF authenticates as a single service
account, so there is no "me" to resolve until the auth module passes a caller
identity down.

### Objects

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/objects/:class` | list; see query params below |
| `GET` | `/api/objects/:class/:id` | one object, `fields=full` by default |
| `POST` | `/api/objects/:class` | create → `201` |
| `PATCH` | `/api/objects/:class/:id` | partial update |
| `DELETE` | `/api/objects/:class/:id` | `?simulate=true` to preview the cascade |
| `POST` | `/api/objects/:class/:id/stimulus` | lifecycle transition |
| `GET` | `/api/objects/:class/:id/links/:attcode` | objects across a `LinkedSet` |
| `POST` | `/api/objects/:class/:id/links/:attcode` | `{ targetId }`: n-n creates the link row, 1-n points the object here; honours `edit_mode` |
| `DELETE` | `/api/objects/:class/:id/links/:attcode/:itemId` | n-n deletes the link row, 1-n clears the key (refused when mandatory) |
| `POST` | `/api/objects/:class/bulk` | `{ action: update\|stimulus\|delete, ids, fields?, stimulus? }`, at most 500 ids; one call per record, per-record outcome |
| `GET` | `/api/objects/:class/export?format=csv\|xlsx\|pdf` | the list's rows (same `view`, `q`, filters), rendered by iTop's `webservices/export-v2.php`; optional `fields` |
| `POST` | `/api/objects/:class/import/read` | `{ fileName, content: base64, sheet? }` → headings and rows of [any common kind of file](#files-an-import-reads); 10 MB max |
| `POST` | `/api/objects/:class/import` | `{ csv, simulate, reconciliationKeys?, separator? }` → iTop's `webservices/import.php`, parsed into counts + per-line status; 10 MB max. Dates, numbers and choices are converted first |
| `POST` | `/api/objects/:class/bulk/delete-plan` | `{ ids }`: the combined deletion plan, nothing deleted |
| `GET` | `/api/objects/:class/:id/history` | change history from `CMDBChangeOp`, grouped per save, newest first |
| `GET` | `/api/objects/:class/:id/related` | impact graph (`relation`, `direction`, `depth`, `redundancy`) |

**List query parameters**

- `page` (default 1), `limit` (default 50, max 500)
- `q` — free-text, `LIKE` across the class's string attributes
- `sort` + `order` — BFF-side, see above
- `fields` — `summary` (list default) · `full` (detail default, excludes link
  sets) · `all` (iTop `*`, includes link sets) · or `name,status,org_id`
- `oql` — raw OQL escape hatch
- `view` — a navigation view id (`GET /api/meta/navigation`); the BFF supplies
  its OQL
- **any other parameter is an exact-match filter**, e.g.
  `/api/objects/Server?status=production&org_id=3`

- `criteria` — advanced search, a JSON array of `{ field, op, value?, value2?, values? }`
  (`contains`, `starts_with`, `equals`, `in`, `gt`, `between`, `empty`, …). Each is
  checked against the field's kind and turned into escaped OQL in
  `src/platform/objects/criteria.ts`; `GET /api/meta/classes/:class` publishes
  the operators each field takes under `criteria`. Exports accept it too.

`q` and filters **narrow** a `view` or `oql` rather than being ignored: the
base query is nested as `… AND id IN (<view OQL>)`, the same form iTop's own
tests use, so views written with aliases or JOINs need no rewriting.

`DELETE` on an id that matches nothing returns `404`. iTop itself answers
`code 0` with an empty plan in that case, which used to read as a success.

`id` and `friendlyname` are always included.

### Lookups

| Method | Path |
|---|---|
| `GET` | `/api/lookups/:class?q=&limit=` |

### Dependent pickers

Many pickers are constrained by an OQL filter referencing the object being
edited, e.g. `Server.model_id` is
`SELECT Model WHERE brand_id=:this->brand_id AND type=:this->finalclass`.
Those `:this->` placeholders cannot be evaluated server-side — during a create
there is no object yet. Pass the form's current values as query params:

```
GET /api/meta/classes/Server/fields/model_id/options?brand_id=7
→ { "options": [...], "dependsOn": ["brand_id"], "filter": "SELECT Model WHERE …" }
```

The simple `a = :this->x AND b = :this->y` form is translated. Anything with a
`JOIN` or `BELOW` — `Server.location_id` is the notable one — is **not**
mistranslated; the response sets `filterIgnored: true` so the UI can keep the
dropdown disabled rather than show wrong options.

### Errors

```json
{ "error": { "code": "bad_request", "message": "…", "itopCode": 100, "details": [] } }
```

---

## Security notes

- **OQL injection.** The REST API has no bind parameters — `key` is handed
  straight to `DBObjectSearch::FromOQL`. Every literal goes through
  `quoteString` in `src/itop/oql.ts`, which escapes `\` then `'` to match the
  lexer exactly (`oql-lexer.plex:172` allows only `\\` and `\'`, reversed by
  `stripslashes` at `oql-parser.y:199`). Every class and attribute code is
  checked against the compiled schema. `LIKE` terms get a second escaping layer
  so a search for `50%` does not match everything.
- **Credentials** live only in this service. Browsers never see iTop.
- **No retry on writes.** `rest.php` has already run `DBInsert` by the time a
  response could be lost, so retrying would duplicate objects. Only `core/get`,
  `core/get_related`, `core/check_credentials` and `list_operations` retry.
- **CORS** is an explicit allowlist (`CORS_ORIGINS`).
- 500 responses never include an internal message or stack.

---

## Layout

Organised **by module**, mirroring `frontend/src/features/`. A domain is one
folder on each side with the same name, so "where does this go?" has the same
answer in both repos.

```
backend/
├── src/
│   ├── index.ts              bootstrap, graceful shutdown
│   ├── app.ts                Fastify factory (injectable, for tests)
│   ├── services.ts           dependency wiring — builds every service once
│   │
│   ├── config/               ⚙️  configuration, no business logic
│   │   ├── env.ts            the ONLY reader of process.env / .env
│   │   └── modules.ts        ⭐ THE MODULE REGISTRY — see "Adding a module"
│   │
│   ├── core/                 framework-level helpers, domain-agnostic
│   │   ├── errors.ts         AppError + status mapping
│   │   ├── cors.ts
│   │   └── validate.ts       zod request parsing
│   │
│   ├── itop/                 🔌 the ONLY code that talks to iTop
│   │   ├── client.ts         transport: form POST, timeout, selective retry
│   │   ├── codes.ts          RestResult codes → HTTP
│   │   ├── normalize.ts      the three `objects` shapes, "Found: N"
│   │   ├── oql.ts            OQL builder + escaping
│   │   └── types.ts          wire types
│   │
│   ├── schema/               the iTop datamodel (146 classes)
│   │   ├── load.ts           loader + corrections
│   │   └── types.ts          Field / ClassInfo
│   │
│   ├── platform/             generic capability — always on, not a domain
│   │   ├── health/           liveness + upstream reachability
│   │   ├── meta/             schema & module introspection
│   │   ├── objects/          generic CRUD over ANY iTop class
│   │   └── lookups/          picker options, dependent filters
│   │
│   ├── modules/              ⭐ one folder per business domain
│   │   └── dashboard/
│   │       ├── dashboard.routes.ts    HTTP: validation, status codes
│   │       ├── dashboard.service.ts   business logic — decisions live here
│   │       └── index.ts               public API — the ONLY importable file
│   │
│   └── shared/               services two or more modules need
│       ├── relations.service.ts       impact graph
│       └── write-validation.ts        the readonly/writable guard
│
├── test/                     176 tests, no network required
└── scripts/
    ├── smoke.ts              live check against a real iTop
    └── pull-schema.mjs       vendor a schema snapshot for deployment
```

### Rules of the road

1. **Dependency direction:** `app → modules → platform → itop/schema → core`.
   `core/` and `itop/` must never import from `modules/`.
2. **Modules don't reach into each other.** Import from `modules/x/index.ts`
   only. If two modules need the same thing, it moves to `shared/`.
3. **Only `itop/` speaks iTop.** OQL, `auth_pwd`, RestResult codes and the
   `Class::id` key format stop there. A module sees DTOs, never iTop internals.
4. **Routes validate, services decide.** A `.routes.ts` file parses input and
   maps errors to status codes; it contains no business rules.
5. **DTOs are ours, not iTop's.** `status: "in_progress"`, never iTop's
   `assigned`/`ev_assign`. The mapping happens in the module's service, so the
   frontend never learns an iTop concept.
6. **`config/env.ts` is the only file that reads `process.env`.**

## Adding a module

`src/config/modules.ts` is the single source of truth for which business
modules this API exposes. `app.ts` builds the server from that list and names
no module itself.

**A module is registered only once it is built** — the same rule the frontend
registry follows. No endpoints that return 501, no stub routes. If it answers,
it works. A domain is done when it exists on *both* sides.

1. Create `src/modules/<module>/`:

   | File | Holds |
   | ---- | ----- |
   | `<module>.routes.ts` | HTTP layer — validation, status codes |
   | `<module>.service.ts` | business logic — the only place that decides |
   | `<module>.schemas.ts` | zod schemas for request/response |
   | `<module>.types.ts` | DTOs the frontend mirrors |
   | `index.ts` | public API — the ONLY file others may import |

2. Add one entry to `modules`:

   ```ts
   {
     id: "incidents",                       // matches the frontend module id
     basePath: "/api/incidents",
     description: "Unplanned interruptions to a service.",
     register: registerIncidentRoutes,
   }
   ```

Nothing else changes. The routes go live and `GET /api/meta/modules` reports
the module, so the frontend can confirm both sides agree it exists instead of
finding out via a 404.

`src/modules/dashboard` is the reference implementation — copy its shape.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | watch mode |
| `npm run build` / `npm start` | compile to `dist/`, run it |
| `npm test` | unit tests, no iTop needed |
| `npm run idp:dev` | a local OIDC identity provider for single sign-on |
| `npm run e2e:sso` | sign-in end to end: SSO, MFA, break-glass (dev IdP + local iTop) |
| `npm run typecheck` | `tsc --noEmit` over src + tests + scripts |
| `npm run smoke` | live read-only check (`-- --write` for full CRUD) |
| `npm run schema:pull` | vendor `cmdb-schema.json` into `schema/` |
| `npm run tenants -- <command>` | list / set / enable / disable / remove tenants; `seed-test` for a local iTop |
| `npm run licence -- <command>` | issue, re-issue, revoke, list and verify licences (see "Licensing") |
| `npm run e2e:tenancy` | live cross-tenant leak test (BFF on :4010 with `TENANCY=on`, after `seed-test`) |
| `npm run e2e:problems` | live problem management: root cause, known error, trends (BFF on :4050, MFA on; account and TOTP secret in `backend/e2e.local.json`, see "Problems"). Creates and deletes its own records |
| `npm run e2e:changes` | live change management: plan rules, CAB decisions, profile rights (BFF on :4020, MFA on; accounts created on the first run, see "Changes"). Creates and deletes its own changes |
| `npm run e2e:incidents` | live holds with next-action date, major incidents and stakeholder updates, email to ticket via Mailpit (BFF on :4010 with `MAIL_INTAKE_SOURCE=mailpit`; see "Incidents: on hold, major incidents"). Creates and deletes its own records and mail |
| `npm run e2e:rca` | live root-cause evidence: impact chain, changes in and out of the look-back, ranking, rights (BFF on :4090, MFA on; accounts in `backend/e2e.local.json` under `"rca"`, see "Problems"). Creates and deletes its own records |
| `npm run e2e:sla` | live SLA dashboard: within / at risk / breached from real stopwatches, breakdowns, drill-down (BFF on :4040, MFA on; account in `backend/e2e.local.json` under `"sla"`, see "SLA dashboard"). Creates and deletes its own records; takes about two minutes |
| `npm run e2e:business-hours` | live business hours: coverage windows, holidays and contract services, and iTop's deadlines in working time (BFF on :4040; checks the 409s only on an iTop without Combodo's business-hours modules; see "Business hours") |
| `npm run e2e:auto-close` | live auto-close: reminder (Mailpit), closing with the log note, confirm-first left alone, closed is final. Talks to iTop directly (no BFF) with the job's clock moved on, in an organisation of its own ("E2E auto-close"). Deletes its own tickets |
| `npm run e2e:ticket-handling` | live priority override, duplicates (suggested, marked from Dispatched), cancel (staff and portal), worklogs and drafts (BFF on :4070, MFA on; reuses `e2e:dispatch`'s accounts and makes a portal account the first time, both in `backend/e2e.local.json`). Removes its own tickets, entries and drafts |
| `npm run e2e:requests` | live request forms + target date check (BFF on :4040 with `MFA_REQUIRED=off`, or `E2E_STAFF_TOTP_SECRET`; `E2E_STAFF_PASSWORD`) |

## Known limitations

- **Sorting** is capped at 2000 rows (upstream cannot sort at all).
- **No lifecycle anywhere.** `extract-schema.py` reports `lifecycles: none` for
  every exported class, so `POST /stimulus` returns `400` for all of them today.
  The code path is complete and will work once a class with a lifecycle (a
  Ticket subclass) is exported.
- **Link classes outside the schema.** 27 `lnk*` classes plus `Ticket` and
  `User` are not in the export, so `/links/:attcode` falls back to iTop's `*`
  field list for them.
- **Writes are not transactional.** iTop exposes no batch verb; each call is
  independent.
- iTop itself should not be reachable by users: publish only the BFF and the
  frontend, so the console cannot be opened even by someone who knows its address.
