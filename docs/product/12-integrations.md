# Arcus ITSM — Integrations

**Audience:** management and customers (At a glance); integration engineers, IT administrators and security reviewers (everything after it) · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **iTop is the engine underneath.** Arcus ITSM stores and processes every record in iTop through iTop's own web services. Users never see iTop.
- **Email works both ways today.** Mail sent to the support mailbox becomes a ticket, and replies land on the right ticket (Microsoft 365 over Microsoft Graph or IMAP, both with secure app-only sign-in). The product sends password-reset, team and stakeholder emails over Microsoft Graph or SMTP, and iTop sends its notification emails.
- **Microsoft Graph mail is built** (Mail.ReadWrite, Mail.Send, OAuth 2.0 client credentials) and tested against a mocked Graph; the first run on a real Microsoft 365 tenant is still open.
- **Single sign-on with Microsoft Entra ID** (or any OpenID Connect provider), with multi-factor authentication either from the identity provider or from an authenticator app.
- **AI help on problems.** "Draft with AI" sends a redacted summary of a problem's evidence to Claude, through the Anthropic API or Amazon Bedrock, and returns a draft that a person reviews. It is optional and can be turned off per customer.
- **Data in and out.** CSV and Excel imports with a preview, recurring feeds through iTop's Data Synchro, and CSV, Excel and PDF exports. Automatic discovery from cloud or on-premise sources and scheduled imports are ❌ Not built.
- **Licences are signed in AWS KMS.** The signing key never leaves AWS; the Azure installation signs through a keyless trust between Azure and AWS.
- **Public API, webhooks and Teams.** A versioned REST API (`/api/public/v1`) with OAuth 2.0 client credentials, scopes, per-client rate limits and IP allow-lists; signed outbound webhooks with retries and a delivery log; Microsoft Teams channel notifications and a bot for approvals and new requests. Built behind `PUBLIC_API` and `TEAMS` (off by default); the Teams bot is not registered with a live tenant yet. Customer documentation: [docs/api/](../api/README.md).

## Contents

1. [Integration map](#1-integration-map)
2. [iTop](#2-itop)
3. [Email](#3-email)
4. [Single sign-on and MFA](#4-single-sign-on-and-mfa)
5. [AI: Claude through the Anthropic API or Amazon Bedrock](#5-ai-claude-through-the-anthropic-api-or-amazon-bedrock)
6. [Import feeds and sync sources](#6-import-feeds-and-sync-sources)
7. [Exports](#7-exports)
8. [Licence signing: AWS KMS, Azure federation, activation](#8-licence-signing-aws-kms-azure-federation-activation)
9. [Delivery and hosting integrations](#9-delivery-and-hosting-integrations)
10. [Webhooks and other outbound calls](#10-webhooks-and-other-outbound-calls)
11. [Status summary](#11-status-summary)
12. [Related documents](#related-documents)

---

## 1. Integration map

```mermaid
flowchart LR
  subgraph Arcus["Arcus ITSM installation"]
    bff["BFF"]
    itop["iTop"]
    cron["itop-cron"]
  end

  bff <-->|"REST/JSON + scripts<br/>user or service credentials"| itop
  idp["Identity provider<br/>OIDC (Entra ID)"] <-->|"Auth code + PKCE"| bff
  m365in["Microsoft 365 mailbox<br/>IMAP + OAuth"] -->|"poll every 60 s"| bff
  bff -->|"SMTP (TLS)"| smtp["SMTP server<br/>e.g. Microsoft 365"]
  cron -->|"SMTP (TLS)<br/>queued notifications"| smtp
  bff -->|"HTTPS"| claude["Claude<br/>Anthropic API or Bedrock"]
  bff -->|"kms:Sign"| kms["AWS KMS<br/>licence key"]
  bff -.->|"HTTPS, optional"| lic["Intertec activation +<br/>revocation addresses"]
  msgraph["Microsoft Graph<br/>(planned)"]:::planned -.-> bff
  classDef planned stroke-dasharray: 5 5
```

| Integration | Purpose | Direction | Protocol and auth | Status |
|---|---|---|---|---|
| iTop REST and scripts | System of record | BFF → iTop | HTTP form POST; the user's own iTop credentials, the SSO header, or the service account | ✅ Built |
| Microsoft 365 inbound mail | Email to ticket | Mailbox → BFF (polled) | IMAP over TLS; OAuth 2.0 client credentials (XOAUTH2) or password | ✅ Built |
| SMTP from the BFF | Resets, registration, team, stakeholder, auto-close and acknowledgement mails | BFF → SMTP | SMTP with STARTTLS or TLS, required | ✅ Built |
| SMTP from iTop | Notification rules, approvals | iTop → SMTP | SMTP (iTop's own transport) | ✅ Built |
| Microsoft Graph mail | Instead of IMAP/SMTP: inbound (`MAIL_INTAKE_SOURCE=graph`, Mail.ReadWrite) and outbound (`MAIL_OUTBOUND=graph`, Mail.Send) | both | HTTPS, OAuth 2.0 client credentials | ✅ Built |
| OpenID Connect SSO | Staff and end-user sign-in | Browser ↔ IdP ↔ BFF | OIDC Authorization Code + PKCE | ✅ Built |
| Authenticator-app MFA | Second factor | inside the BFF | TOTP (RFC 6238) | ✅ Built |
| LDAP accounts | Directory passwords | iTop → LDAP | iTop's `authent-ldap` module | 🟡 Partly built |
| Claude (Anthropic API) | AI RCA draft | BFF → Anthropic | HTTPS, API key | ✅ Built |
| Claude (Amazon Bedrock) | AI RCA draft | BFF → Bedrock | HTTPS, Bedrock API key or AWS credentials | ✅ Built |
| CSV import | Bulk load | BFF → iTop `import.php` | HTTP, user's credentials | ✅ Built |
| Import wizard (CSV, Excel) | Guided bulk load | Browser → BFF → iTop REST | as above | ✅ Built |
| Data Synchro sources | Recurring feeds | BFF → iTop `synchro_import.php` | HTTP, operator's credentials | ✅ Built (runs started by hand) |
| Scheduled imports | Automatic feeds | — | — | ❌ Not built |
| Cloud and on-premise discovery | Automatic CI discovery | — | — | ❌ Not built |
| Exports (CSV, Excel, PDF) | Data out | iTop `export-v2.php` → BFF → browser | HTTP, user's credentials | ✅ Built |
| AWS KMS | Licence signing | BFF or CLI → KMS | AWS SigV4; instance role, operator role, or Azure federation | ✅ Built |
| Licence activation and revocation service | Online activation, revocation list | BFF → Intertec | HTTPS | 🟡 Partly built (client built; Intertec's online service not built) |
| Webhooks | — | — | — | ❌ Not built |

## 2. iTop

### 2.1 What the BFF calls

| Endpoint | Used for | Retries | Timeout | Source |
|---|---|---|---|---|
| `webservices/rest.php` (JSON in a form field `json_data`) | `core/get`, `core/create`, `core/update`, `core/delete`, `core/apply_stimulus`, `core/get_related`, `core/check_credentials`, `list_operations` | Reads only, up to `ITOP_RETRIES` (default 2), back-off 250 ms → 2 s, on network faults and 408/429/502/503/504 | `ITOP_TIMEOUT_MS` (default 30 s) | `backend/src/itop/client.ts` |
| `webservices/export-v2.php` | CSV, Excel, PDF exports | Never | 300 s | `platform/transfer/transfer.service.ts` |
| `webservices/import.php` | CSV import (simulate, then load) | Never (a write) | 300 s | same |
| `synchro/synchro_import.php` | Data Synchro runs | Never | 300 s | `modules/data-import/sync-sources.service.ts` |
| `env-production/approval-base/approve.php` | Recording an approval decision with the approver's token | Never | default | `platform/approvals/approvals.service.ts` |

### 2.2 Whose credentials

```mermaid
flowchart TB
  call["iTop call"] --> svc{"Marked as service<br/>or inside runAsServiceAccount?"}
  svc -->|yes| sa["Service account<br/>ITOP_USER / ITOP_PASSWORD"]
  svc -->|no| staff{"Signed-in staff,<br/>MFA complete?"}
  staff -->|"password sign-in"| pw["auth_user / auth_pwd of the user<br/>(held in the sealed session)"]
  staff -->|"SSO sign-in"| hdr["Login in ITOP_EXTERNAL_AUTH_HEADER<br/>(iTop 'external' login, UserExternal)"]
  staff -->|"no staff caller"| refuse["Refused: 401 or 403<br/>(AUTH_REQUIRED=true)"]
```

- The **service account** needs the **Administrator** and **REST Services User** profiles; it is used for sign-in look-ups, the self-service portal, mail intake, auto-close and iTop's cron. Staff accounts created from the app receive REST Services User automatically. See [backend/README.md, "iTop accounts the BFF needs"](../../backend/README.md#itop-accounts-the-bff-needs).
- **SSO header:** the header name (for example `X-Arcus-Remote-User`) is written into iTop's `ext_auth_variable` by `docker/itop-prod/configure.php`. nginx removes it from every browser request (`frontend/nginx/default.conf.template`), and iTop is reachable only on the internal Docker network, so only the BFF can set it.
- Every write carries a comment (`ITOP_DEFAULT_COMMENT`) so iTop's history shows where it came from.

### 2.3 Settings

| Setting | Default | Meaning |
|---|---|---|
| `ITOP_BASE_URL` | `http://localhost:8080` | iTop's address as the BFF sees it (production: the internal `itop` container) |
| `ITOP_USER`, `ITOP_PASSWORD` | — (required) | Service account; secret kept in SSM Parameter Store / Azure Key Vault / `.env` |
| `ITOP_REST_VERSION` | `1.4` | REST API version (1.0–1.4) |
| `ITOP_TIMEOUT_MS`, `ITOP_RETRIES` | `30000`, `2` | Per-call timeout and read retries |
| `ITOP_TIMEZONE` | iTop's default | iTop's wall-clock zone, used to turn its dates into exact instants |
| `ITOP_EXTERNAL_AUTH_HEADER` | unset | Header for SSO users' iTop calls; unset means staff cannot use SSO |
| `ITOP_DEFAULT_COMMENT` | `via intertec-backend` | Change-log comment on writes |
| `ITOP_DEFAULT_ORG_ID` | unset | Organisation for new records when none is given |

### 2.4 Failure behaviour

| Failure | What the user sees | Notes |
|---|---|---|
| iTop unreachable | 502 `upstream_unavailable`, generic message | Reads retried first; `/health/upstream` answers 503 |
| iTop slow | 504 `upstream_timeout` | |
| iTop refuses (rights, validation, state) | 400 / 403 / 404 / 409 with iTop's message (product name instead of "iTop") | `backend/src/itop/codes.ts` |
| PHP error or HTML login page instead of JSON | 502 `upstream_error` | Raw body only in logs |
| Write lost in transit | Never retried | Avoids duplicate records |

iTop's own background work (SLA stopwatches, escalations, queued email, approval timeouts) runs in the `itop-cron` container; if it stops, SLA timers and iTop's emails stop with it ([docs/deployment.md, "Background jobs (itop-cron)"](../deployment.md#background-jobs-itop-cron)).

## 3. Email

### 3.1 Inbound: email to ticket (✅ Built)

`backend/src/modules/mail-intake/`. Active when `MAIL_INTAKE_SOURCE` is set.

```mermaid
sequenceDiagram
  autonumber
  participant P as Poller (BFF, every 60 s)
  participant E as Microsoft Entra ID
  participant M as Microsoft 365 mailbox (IMAP)
  participant I as iTop
  P->>E: POST /oauth2/v2.0/token (client credentials, scope outlook.office365.com/.default)
  E-->>P: access token
  P->>M: IMAP XOAUTH2 login, search UNSEEN (up to 25)
  M-->>P: messages
  loop each message
    P->>P: skip own mail, auto-replies, bounces, list mail, duplicates
    alt subject names an open incident [I-000123]
      P->>I: add public log entry "Email from ..."
    else new
      P->>I: find Person by sender, create Incident (origin mail)
      P->>P: send acknowledgement with the ref (if MAIL_INTAKE_ACK=on)
    end
    P->>M: mark Seen (and move to the processed folder if set)
  end
```

| Setting | Default | Meaning |
|---|---|---|
| `MAIL_INTAKE_SOURCE` | off | `imap` or `graph` (real mailbox) or `mailpit` (local test mailbox only) |
| `MAIL_GRAPH_TENANT_ID`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_MAILBOX` | —, —, —, the address | Microsoft Graph app-only OAuth (`Mail.ReadWrite`, limited to the mailbox by an application access policy). The client secret is a secret: SSM / Key Vault |
| `MAIL_GRAPH_FOLDER` | the Inbox | Read only this folder, so a second installation can share the mailbox. A missing folder is an error |
| `MAIL_INTAKE_ADDRESS` | — | The support address; mail from it is never turned into a ticket |
| `MAIL_INTAKE_IMAP_HOST`, `_PORT`, `_SECURE` | `outlook.office365.com`, `993`, TLS on 993 | IMAP server |
| `MAIL_INTAKE_IMAP_USER` | the address | Mailbox login |
| `MAIL_INTAKE_OAUTH_TENANT_ID`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_SCOPE` | —, —, —, `https://outlook.office365.com/.default` | Microsoft 365 app-only OAuth (the Entra app needs `IMAP.AccessAsApp` and access to the mailbox). The client secret is a secret: SSM / Key Vault |
| `MAIL_INTAKE_IMAP_PASSWORD` | — | Basic authentication instead of OAuth (other IMAP servers) |
| `MAIL_INTAKE_IMAP_MAILBOX`, `_PROCESSED_FOLDER` | `INBOX`, unset | Folder to read; where to move processed mail (else only marked read) |
| `MAIL_INTAKE_INTERVAL_SECONDS` | `60` (10–3,600) | Poll interval |
| `MAIL_INTAKE_BATCH` | `25` (1–200) | Messages per run |
| `MAIL_INTAKE_UNKNOWN_SENDERS` | `create` | `create` a ticket anyway, or `ignore` mail from unknown addresses |
| `MAIL_INTAKE_ORG_ID` | default organisation | Organisation for unknown senders (with tenancy: the tenant that claims the sender's domain first) |
| `MAIL_INTAKE_ACK` | `on` | Reply with the ticket reference so replies thread back |

**Failure behaviour.** If the mailbox or token cannot be reached, the run is logged and retried at the next interval; nothing is lost because unread mail stays unread. A message that fails to file stays unread and is retried; after 3 failed attempts it is set aside (marked processed) and reported in the run's outcomes. Every Message-ID handled is kept in the platform database (90 days), so a restart, a second server or a mailbox that delivers a message twice never files it twice; if the service stops while filing a message, the next run first checks whether the ticket was already written before writing anything (HA-08). The body is cut at 9,000 characters; quoted replies are stripped. Attachments in emails are not imported. Administrators see the last run and totals at `GET /api/admin/mail-intake` and can start a run with `POST /api/admin/mail-intake/run`. There is one mailbox per installation. Details: [backend/README.md, "Email to ticket"](../../backend/README.md#email-to-ticket) and "What IT must give us for the Microsoft 365 mailbox".

### 3.2 Outbound from the BFF (✅ Built)

`backend/src/platform/auth/mailer.ts` (nodemailer) and `graph-mail.ts`. Enabled when `SMTP_HOST` is set, or with `MAIL_OUTBOUND=graph` (Microsoft Graph `sendMail` as `MAIL_GRAPH_SENDER`, default `MAIL_GRAPH_MAILBOX`; `Mail.Send` permission; the same `MAIL_GRAPH_*` credentials).

| Mail | Sent by | When |
|---|---|---|
| Password-reset link | `platform/auth/password-reset.service.ts` | Forgot password; after answering, so timing reveals nothing |
| Self-registration link | `platform/portal/registration.service.ts` (through password reset) | `SELF_REGISTRATION=on` |
| Team notification on dispatch | `modules/dispatch/dispatch-mail.ts` | Assignment rule with "notify team" |
| Major-incident stakeholder update | `modules/incidents/stakeholder-mail.ts` | An agent posts an update and chooses recipients |
| Auto-close reminder | `modules/auto-close/auto-close-mail.ts` | Before a resolved ticket closes itself |
| Acknowledgement | `modules/mail-intake` | A new ticket from email |

| Setting | Default | Meaning |
|---|---|---|
| `SMTP_HOST`, `SMTP_PORT` | unset, `587` | Server (Microsoft 365: `smtp.office365.com`) |
| `SMTP_SECURE` | true on 465 | Implicit TLS; otherwise STARTTLS |
| `SMTP_REQUIRE_TLS` | `true` | Refuse to send without encryption (off only for a local test mailbox) |
| `SMTP_USER`, `SMTP_PASSWORD` | — | Mailbox credentials (secret) |
| `MAIL_FROM` | — (required with SMTP) | Sender, `Label <address>` |
| `NOTIFICATION_FROM` | `MAIL_FROM` | Sender of iTop notification rules created from the app |
| `APP_BASE_URL` | — (required with SMTP) | Links in mails point to the app, never to iTop |
| `PASSWORD_RESET_MINUTES` | `30` | Reset-link lifetime |

**Failure behaviour.** Without `SMTP_HOST`, mail features switch off visibly: forgot-password and registration answer 404, screens show `mailConfigured: false`, stakeholder updates return `notifyError`. A send failure is logged and never undoes the ticket action.

**Outbox and retries (HA-08, HA-09).** Every email the platform sends goes through an outbox in the platform database: it is tried at once and, if the mail server does not take it, retried after 1, 5, 15 and 60 minutes and then every 4 hours, up to 10 attempts, before it is set aside and logged as an error. While the mail server is down, tickets, assignments, reminders and resets carry on; only the email waits. Reminders, acknowledgements and team notices carry a key, so a job that is stopped and runs again never queues the same email twice. The stored copy is encrypted (it can hold a reset link). `MAIL_OUTBOX=off` sends directly, as before.

### 3.3 iTop's notification mail (✅ Built)

iTop sends the emails defined by notification rules (`/api/admin/notifications/*`, iTop `Trigger*` + `ActionEmail`) and approval requests. Its SMTP settings come from `itop.env` and are written into iTop's configuration by `docker/itop-prod/configure.php`; iTop queues mail and `itop-cron` sends it.

| Setting (`itop.env`) | Meaning |
|---|---|
| `ITOP_SMTP_HOST`, `ITOP_SMTP_PORT`, `ITOP_SMTP_ENCRYPTION` | Server, port (587), `tls` / `ssl` / `none` |
| `ITOP_SMTP_USER`, `ITOP_SMTP_PASSWORD` | Mailbox credentials (secret) |
| `ITOP_MAIL_FROM_ADDRESS`, `ITOP_MAIL_FROM_LABEL` | Sender |

Without `ITOP_SMTP_HOST` or the mail relay (3.4), iTop sends no email (the set-up log says so). Sent mails are listed at `GET /api/admin/notifications/sent`. The mail values per installation are in [deploy/aws/README.md, "Mail, once IT provides the mailbox"](../../deploy/aws/README.md#mail-once-it-provides-the-mailbox).

### 3.4 Microsoft Graph and the mail relay (✅ Built)

Where IT allows mailbox access only through Microsoft Graph, with the application permissions **Mail.ReadWrite** and **Mail.Send**:

- **In:** `GraphSource` (`modules/mail-intake/sources.ts`, `MAIL_INTAKE_SOURCE=graph`) reads unread mail and marks it read.
- **Out, the BFF's emails:** `GraphMailer` (`platform/auth/graph-mail.ts`, `MAIL_OUTBOUND=graph`).
- **Out, iTop's emails** (notification rules, approvals): iTop speaks only SMTP, so it hands them to the BFF's **mail relay** (`platform/auth/mail-relay.ts`, on when `MAIL_RELAY_PASSWORD` is set), on the internal network only. The relay requires sign-in, replaces the sender with `MAIL_FROM`, and queues each email in the outbox, which retries.

Settings: [backend/README.md](../../backend/README.md), "Microsoft Graph" and "Mail relay".

## 4. Single sign-on and MFA

### 4.1 OpenID Connect (✅ Built)

`backend/src/platform/auth/sso.service.ts`, `sso.routes.ts` (openid-client). Written against the OIDC standard; Microsoft Entra ID is the configured provider.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant F as BFF
  participant P as IdP (Entra ID)
  participant I as iTop
  B->>F: GET /api/auth/sso/start?returnTo=/incidents
  F->>P: discovery (.well-known/openid-configuration)
  F-->>B: 302 to authorize URL (state, nonce, PKCE S256) + sealed cookie intertec_sso
  B->>P: user signs in (IdP MFA policy)
  P-->>B: 302 /api/auth/sso/callback?code&state
  B->>F: callback + intertec_sso cookie
  F->>P: token request (code + PKCE verifier [+ client secret])
  P-->>F: ID token
  F->>F: verify signature, issuer, audience, expiry and nonce, then read the email claim
  F->>I: find the enabled account with that email (service account)
  F->>F: MFA rule (SSO_MFA), licence sso feature, tenant check
  F-->>B: 302 to returnTo + session cookie (or to MFA step)
```

| Setting | Default | Meaning |
|---|---|---|
| `OIDC_ISSUER` | unset (SSO off) | e.g. `https://login.microsoftonline.com/<tenant-id>/v2.0`; must be HTTPS (`OIDC_ALLOW_HTTP=true` only for the local test IdP `backend/scripts/dev-idp.mjs`) |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | —, unset | App registration; no secret = public client with PKCE only. The secret is kept in SSM / Key Vault |
| `OIDC_REDIRECT_URI` | — | `<public address>/api/auth/sso/callback`, registered at the IdP |
| `OIDC_SCOPES` | `openid profile email` | Requested scopes |
| `OIDC_EMAIL_CLAIMS` | `email,preferred_username,upn` | Claims tried for the user's email |
| `OIDC_LABEL` | `Sign in with Microsoft` | Button text |
| `OIDC_APP_URL` | `APP_BASE_URL` | Where the browser lands after sign-in |
| `SSO_MFA` | `idp-or-totp` | `idp-or-totp`: trust the IdP's `amr` claim when it shows MFA, else ask for our code; `idp`: refuse staff without MFA in `amr`; `off` |
| `OIDC_MFA_AMR` | `mfa,otp,hwk,sms,fido` | `amr` values that count as MFA |
| `PASSWORD_SIGN_IN` | `all` | `all`, `portal` (staff must use SSO) or `break-glass` (only break-glass accounts use a password) |
| `ITOP_EXTERNAL_AUTH_HEADER` | unset | Needed for SSO staff (section 2.2) |

Accounts are matched by email to an existing enabled iTop account; with `SELF_REGISTRATION=on` and `TENANCY=on`, an unknown address at a domain a tenant claims gets an end-user account. Staff signing in with SSO use iTop `UserExternal` accounts.

**Failure behaviour.** If the IdP cannot be reached or refuses, the browser returns to `/login?sso_error=<message>` and the refusal is written to the sign-in audit log. Password sign-in remains available according to `PASSWORD_SIGN_IN`; break-glass accounts (`BREAK_GLASS_LOGINS`) always can, with MFA, and every request they make is audited.

### 4.2 Multi-factor authentication (✅ Built)

- Built-in TOTP (authenticator apps, RFC 6238) with recovery codes (`platform/auth/totp.ts`, `mfa.service.ts`); enrolment shows a QR code; secrets are sealed in `bff_mfa`.
- `MFA_REQUIRED`: `staff` (default), `admin` or `off`; `MFA_ISSUER` names the account in the app.
- After SSO, the IdP's MFA can count instead (see `SSO_MFA`).

### 4.3 LDAP (🟡 Partly built)

iTop's `authent-ldap` module is installed (`docker/itop-prod/install.xml.tpl`) and the user screens can create `ldap`-type accounts (`platform/admin/users.service.ts`). Sign-in checks credentials through iTop (`core/check_credentials`), which supports LDAP accounts. Our deployment does not configure an LDAP server in iTop, and no LDAP integration is tested.

Full detail of sign-in and sessions: [10-authentication-security.md](10-authentication-security.md).

## 5. AI: Claude through the Anthropic API or Amazon Bedrock

`backend/src/modules/problems/rca-ai.ts`, `rca.service.ts`, `rca-evidence.ts`. The behaviour of the AI feature itself is described in [06-agents.md](06-agents.md); this section covers the connection.

```mermaid
flowchart LR
  pm["Problem manager clicks<br/>Draft with AI"] --> bff["BFF: gather evidence<br/>(problem, incidents, changes, CIs)"]
  bff --> red["Redact: emails, phone numbers,<br/>log authors; private logs only if allowed"]
  red --> sdk["Anthropic SDK<br/>structured JSON output"]
  sdk -->|"RCA_AI_PROVIDER=anthropic"| api["Anthropic API"]
  sdk -->|"RCA_AI_PROVIDER=bedrock"| br["Amazon Bedrock (region)"]
  api --> back["Draft: root cause, workaround,<br/>resolution, confidence, citations"]
  br --> back
  back --> edit["Shown for editing;<br/>nothing saved until the user saves"]
```

| Setting | Default | Meaning |
|---|---|---|
| `RCA_AI` | `on` | `off` hides the button everywhere |
| `RCA_AI_PROVIDER` | `anthropic` | `anthropic` or `bedrock` |
| `ANTHROPIC_API_KEY` | — | Anthropic API key (secret; without it the AI is off) |
| `AWS_REGION` | — | Bedrock region (required with Bedrock) |
| `AWS_BEARER_TOKEN_BEDROCK`, or AWS credentials (`AWS_ACCESS_KEY_ID`, `AWS_PROFILE`) | — | Bedrock credentials, read by the Bedrock SDK (secret in SSM on AWS). AI drafting turns on only when one of these settings is present: a server's instance role or managed identity alone leaves it off (`rcaConfig` in `backend/src/config/env.ts`; see [06-agents.md](06-agents.md)) |
| `RCA_AI_MODEL` / `BEDROCK_MODEL_ID` | `claude-opus-5-5` / `anthropic.claude-opus-5-5` | Model |
| `RCA_AI_EFFORT` | `high` | `low` … `max` |
| `RCA_AI_PRIVATE_LOGS` | `off` | Also send incidents' private logs |
| `RCA_AI_DISABLED_TENANTS` | — | Tenants that turned the AI off |
| `RCA_LOOKBACK_HOURS` | `72` | How far back changes count as suspects |

- Requests use adaptive thinking, a 16,000-token output limit and a JSON schema for the answer; the client timeout is 180 s with 2 retries. On the Anthropic API a safety decline is retried on a fallback model server-side; Bedrock has no such fallback.
- What was sent is logged for audit, without the key. The browser never sees the credentials.
- With licensing on, each draft counts as one AI action against the licence's monthly allowance (`LICENCE_LIMIT` when used up); the Essentials edition has no AI feature.

**Failure behaviour.** Credentials refused → 502 with a hint naming the setting; provider busy → 429 "try again in a minute"; slow → 504; provider unreachable → 503 "try again later"; declined or cut off → 502 with "write it by hand" or "try again". The rest of the problem screen, including the non-AI evidence and scoring, keeps working (tested with the provider down, HA-09).

## 6. Import feeds and sync sources

| Path | How | Limits | Status |
|---|---|---|---|
| **CSV import** on any record list (`POST /api/objects/:class/import`) | CSV text → iTop `import.php`; `simulate: true` first, then load; optional column mapping and reconciliation keys | 10 MiB; 5,000 rows (1,000 for tickets); 300 s | ✅ Built |
| **Import wizard** (`/api/admin/data-import/*`) for people, organisations, teams and CIs | Reads CSV or Excel in the BFF, previews row by row, writes through REST, keeps a report (`bff_import_reports`) | 10 MiB file; 2,000 rows per run | ✅ Built |
| **Data Synchro sources** (`/api/admin/data-import/sync-sources*`) | Defines iTop `SynchroDataSource` objects (reconciliation, delete policy, lookups) and runs a load through `synchro/synchro_import.php`, simulate first | 10,000 rows per run; platform operator only | ✅ Built — runs are started by hand from the screen |
| Scheduled or automatic feeds | — | — | ❌ Not built |
| Cloud discovery (AWS, Azure) and on-premise discovery | — | — | ❌ Not built |

Excel parsing has a 60 MB unpacked-size guard against zip bombs (`modules/data-import/table.ts`). With tenancy on, imports run only as a user that iTop itself limits to the tenant's organisations. Details: [backend/README.md, "Data import and sync"](../../backend/README.md#data-import-and-sync).

## 7. Exports

| Export | Format | Produced by | Status |
|---|---|---|---|
| Any record list (`GET /api/objects/:class/export`) | CSV (UTF-8 with BOM, formula cells defused), Excel (`.xlsx`), PDF | iTop `export-v2.php`, with the caller's rights and the list's filters | ✅ Built |
| Saved query (`GET /api/queries/:id/export`) | CSV, Excel, PDF | same | ✅ Built |
| Import report | CSV | BFF | ✅ Built |
| Impact graph | PNG or PDF | Browser (`frontend/src/features/records/lib/graph-export.ts`, jsPDF) | ✅ Built |
| Licence usage report | Signed JSON | BFF (`GET /api/licence/usage-report`) | ✅ Built |
| Report templates | — | — | ❌ Not built |

Exports have no row cap; the bound is 300 s in the BFF and nginx (about 50,000 tickets in 17 s on a quiet machine, [docs/performance.md](../performance.md)).

## 8. Licence signing: AWS KMS, Azure federation, activation

```mermaid
flowchart TB
  subgraph AWS["AWS us-east-1"]
    key["KMS asymmetric key<br/>alias/arcus-licence-signing<br/>RSA-PSS-SHA256, kid arcus-2026-1"]
  end
  op["Licence desk on the operator platform<br/>(Intertec, EC2 instance role)"] -->|"kms:Sign"| key
  cli["npm run licence<br/>(licence-issuer role)"] -->|"kms:Sign"| key
  az["IRAOPS VM (Azure)<br/>managed identity token"] -->|"AssumeRoleWithWebIdentity"| role["IAM role iraops-azure-server"]
  role -->|"kms:Sign"| key
  lic[".lic file"] --> verify["Any installation verifies offline<br/>with the public keys built into the BFF"]
```

| Part | How | Settings |
|---|---|---|
| Signing | `@aws-sdk/client-kms` `Sign` with `MessageType: RAW`; the private key never leaves KMS (`platform/licensing/issuer/signers.ts`) | `LICENCE_SIGNER=kms`, `LICENCE_KMS_KEY_ID` (default `alias/arcus-licence-signing`), `LICENCE_KMS_KID`, `LICENCE_KMS_ALG` (default `RSA-PSS-SHA256`), `LICENCE_KMS_REGION` |
| Who may sign | The server's instance role (`server_signs_licences`) and the issuer role, in `deploy/aws/terraform/licensing.tf`; extra signers such as the Azure role are named in the key policy (`licence_extra_signers`) | Terraform |
| Azure federation | The VM's managed identity token is exchanged by AWS for the role `iraops-azure-server` through an IAM OIDC provider (`deploy/azure/aws/main.tf`); the BFF container reads it via `AWS_WEB_IDENTITY_TOKEN_FILE` (`deploy/azure/server/docker-compose.azure.yml`). No AWS keys are stored on the VM | — |
| Verification | Offline, against the public keys compiled into the BFF (`platform/licensing/sdk/public-keys.ts`); development keys (`kid dev`) are refused on production builds | `NODE_ENV=production` |
| Online activation | The installation signs an activation request and posts it to Intertec (20 s timeout); otherwise the request is downloaded and carried to Intertec | `LICENCE_ACTIVATION_URL` |
| Revocation list | Fetched at start and daily, verified against Intertec's keys; a bad list is refused and recorded; on failure the last list stays | `LICENCE_REVOCATION_URL` |

Status: KMS signing and Azure federation ✅ Built. The client side of activation and revocation ✅ Built; Intertec's online activation and revocation service is ❌ Not built (not part of this repository) — offline activation and expiry are used. `LICENSING` is off in production today. See [backend/README.md, "Licensing"](../../backend/README.md#licensing) and [docs/licensing-go-live.md](../licensing-go-live.md).

## 9. Delivery and hosting integrations

These connect the product's pipeline and hosting, not its users' data.

| Integration | Purpose | Auth | Where |
|---|---|---|---|
| GitHub → AWS CodePipeline | Source of every release | CodeStar connection (AWS Connector app on the GitHub organisation) | `deploy/aws/terraform/pipeline.tf` |
| Amazon ECR | Image registry for `arcus-bff`, `arcus-web`, `arcus-itop` | IAM roles; Azure VM via federation (read only) | `main.tf` |
| Amazon SNS (email) | Approval requests and pipeline failure notices | Subscription confirmed by each approver | `main.tf`, `pipeline.tf` |
| SSM Parameter Store / Azure Key Vault | Settings and secrets for each installation | Instance role / managed identity | `deploy/aws/scripts/set-setting.ps1`, `deploy/azure/scripts/set-setting.ps1` |
| Amazon S3 / Azure Storage | Backups (90 days); release bundles; Azure release control | Instance role / managed identity | Terraform |
| CloudWatch Logs / Azure Monitor | Deploy logs, server health alarms | — | `server.tf`, `deploy/azure/terraform/main.tf` |
| AWS KMS (image signing) | cosign signatures on images, checked before each release | Build role signs, server role verifies | `image-signing.tf` — 🟡 Partly built (off until enabled) |
| Security scanners | gitleaks, Trivy, Semgrep, CycloneDX SBOMs in the build | — | `security/README.md` |

## 10. Webhooks and other outbound calls

Inbound, the BFF takes the public API (`/api/public/v1`, bearer tokens from `/api/public/oauth/token`) and, with `TEAMS=on`, the Bot Framework's calls to `/api/integrations/teams/messages`. Outbound, it calls these systems:

| Destination | From | Why |
|---|---|---|
| iTop (internal network) | BFF | Every record operation |
| The IdP's discovery, authorize and token endpoints | BFF (and the browser for authorize) | SSO |
| `login.microsoftonline.com` token endpoint | BFF | Mail-intake OAuth token |
| The IMAP server | BFF | Email to ticket |
| The SMTP server | BFF and iTop | Outbound mail |
| `api.anthropic.com` or the Bedrock regional endpoint | BFF | AI draft |
| AWS KMS | BFF (licence desk) | Licence signing |
| `LICENCE_ACTIVATION_URL`, `LICENCE_REVOCATION_URL` | BFF | Only when configured |
| Customers' webhook addresses (any public HTTPS host) | BFF | Webhooks (`PUBLIC_API`/webhooks configured by a customer); private addresses refused |
| `login.botframework.com`, `login.microsoftonline.com`, `smba.trafficmanager.net` | BFF | Teams bot: signing keys, app token, replies (`TEAMS=on`) |

On AWS the server's security group admits inbound traffic only from CloudFront and allows outbound traffic for updates, ECR, S3, SSM, Bedrock and Microsoft 365 mail; on Azure the network security group admits only Front Door. The browser talks only to the app's own origin (CSP `connect-src 'self'`), so no integration is reachable from the browser except the IdP's sign-in page.

> **Before turning on webhooks or the Teams bot in production:** the egress rules above do not yet allow HTTPS to arbitrary hosts (webhooks) or to the Bot Framework hosts. Opening them is an infrastructure change (Terraform in `deploy/aws` and `deploy/azure`) that has not been made; agree it with the service owner first.

## 11. Status summary

| Capability | Status |
|---|---|
| iTop REST, export, import, synchro, approvals | ✅ Built |
| Email to ticket (IMAP, Microsoft 365 OAuth) | ✅ Built |
| Outbound SMTP from the BFF and from iTop | ✅ Built |
| Microsoft Graph for mail | 🗺 Planned |
| OIDC single sign-on (Entra ID) | ✅ Built |
| Authenticator-app MFA; IdP MFA | ✅ Built |
| LDAP sign-in through iTop | 🟡 Partly built |
| AI RCA draft (Anthropic API, Bedrock) | ✅ Built |
| AI ticket categorisation | ❌ Not built |
| CSV import, import wizard, Data Synchro sources | ✅ Built |
| Scheduled imports | ❌ Not built |
| Cloud and on-premise discovery | ❌ Not built |
| CSV, Excel, PDF exports | ✅ Built |
| Report templates | ❌ Not built |
| Licence signing in KMS, Azure federation | ✅ Built |
| Intertec online activation and revocation service | ❌ Not built (client ready) |
| Image signing | 🟡 Partly built (off) |
| Public REST API v1 (OAuth 2.0 client credentials, scopes, rate limits, IP allow-lists) | ✅ Built (`PUBLIC_API=on`; no admin screen yet, API only) |
| Webhooks (signed, retried, delivery log) | ✅ Built (egress rules not opened yet) |
| Microsoft Teams: channel notifications, bot for approvals and new requests | 🟡 Built behind `TEAMS=on`; not registered with a live tenant; link button in the profile screen not built |

## Related documents

- [01-product.md](01-product.md) — what the product is
- [02-design.md](02-design.md) — design system
- [03-architecture.md](03-architecture.md) — system context and deployment
- [04-database.md](04-database.md) — where integration data is stored
- [05-api.md](05-api.md) — the routes behind each integration
- [06-agents.md](06-agents.md) — the AI feature in detail
- [07-project-implementation.md](07-project-implementation.md) — delivery
- [08-setup.md](08-setup.md) — setting up mail, SSO, AI and licensing
- [09-features.md](09-features.md) — feature catalogue
- [10-authentication-security.md](10-authentication-security.md) — SSO, MFA, secrets
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md) — a proposed AI-assistant integration
- [13-testing-qa.md](13-testing-qa.md) — `e2e:sso`, mail-intake and other integration tests
- [14-debugging.md](14-debugging.md) — diagnosing integration failures
