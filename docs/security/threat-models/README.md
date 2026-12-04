# Threat models (SEC-01)

**Status: DRAFT — first models, written 2026-12-04 from the code on `main`
(`0e494ffe`). Needs review by the Security lead and each component owner.**
*Internal* (they name the system of record and internal paths).

One model per major component. Each uses STRIDE (Spoofing, Tampering,
Repudiation, Information disclosure, Denial of service, Elevation of
privilege) over the component's entry points and trust boundaries, names the
mitigation that exists today with its source, and lists what is left as
**Open** with an owner. The secure development policy
([SEC-01](../SEC-01-secure-development-policy.md)) says when a model must be
updated (§4.1) and how it is reviewed at each feature release (§7).

| Model | Component | Code in scope (a PR touching these triggers a review) | Owner (role) |
|---|---|---|---|
| [TM-01](TM-01-web.md) | Web tier: nginx + single-page app | `frontend/`, `frontend/nginx/` | Frontend lead |
| [TM-02](TM-02-bff.md) | BFF: API, sign-in, sessions, tenancy, licensing | `backend/src/` (except `modules/*/` business rules unless they add routes) | Backend lead |
| [TM-03](TM-03-system-of-record.md) | System of record and its background jobs | `docker/itop-prod/`, `itop-extensions/`, `backend/src/itop/` | Backend lead |
| [TM-04](TM-04-data-and-backups.md) | MySQL, attachments, backups, restore | `docker/backup/`, `docker/mysql-init/`, `deploy/dr/`, `backend/src/platform/data-rights/` | Cloud Operations lead |
| [TM-05](TM-05-integrations.md) | External integrations: identity provider, mail, AI, public API, webhooks, Teams, licence service | `backend/src/platform/auth/sso*`, `backend/src/modules/mail-intake/`, `backend/src/platform/integrations/`, `backend/src/modules/problems/rca-ai.ts`, `backend/src/platform/licensing/` | Backend lead |
| [TM-06](TM-06-hosting-and-pipeline.md) | Hosting (AWS, Azure, customer-deployed) and the build/release pipeline | `deploy/`, `.github/workflows/`, `security/`, `docker/docker-compose.prod.yml` | Cloud Operations lead |

## The system in one picture

```
 Internet ──TLS──> CDN / customer proxy ──> web (nginx) ──/api──> BFF ──form POST──> system of record ──> MySQL
                                                                   │  └──> arcus_bff DB (sessions, licences, settings)
                                                                   ├──> identity provider (OIDC)       ├──> SMTP / IMAP
                                                                   ├──> AI provider (Bedrock/Anthropic) └──> webhooks / Teams
                                                                   └──> licence service (optional)
 Trust boundaries: (1) internet → proxy; (2) web → BFF; (3) BFF → internal network
 (system of record, MySQL; `itop` network is internal-only); (4) BFF → third parties;
 (5) operators → hosting (SSM / customer remote access); (6) developers → pipeline.
```

## Cross-cutting open items

Collected from the six models; each is also listed in its model.

| # | Open item | Model | Owner |
|---|---|---|---|
| X1 | TLS between the CDN and the origin on the Intertec SaaS (HTTP inside AWS today) | TM-06 | Cloud Operations lead |
| X2 | Independent penetration test not yet done | all | Security lead |
| X3 | Container log retention not fixed (proposed 30 days app / 1 year audit) | TM-06 | Cloud Operations lead |
| X4 | Containers run without `read_only` root file systems and dropped capabilities | TM-06 | Cloud Operations lead |
| X5 | Backups on a deployed installation are on the same host until the customer copies them off | TM-04 | Customer (DEP-01 §F) / Delivery |

## Review log

Add one row per feature release (SEC-01 §7). "Models reviewed" lists the
models whose scope a merged PR touched; their own "Last reviewed" line is
moved too.

| Release | Date | Models reviewed | Changes to models | Reviewer | Result |
|---|---|---|---|---|---|
| (initial) | 2026-12-04 | TM-01 … TM-06 | Created | **[pending: Security lead]** | — |
