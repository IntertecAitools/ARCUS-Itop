# Arcus ITSM — Product overview

**Audience:** management, customers, sales, and engineers new to the product · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **What it is.** Arcus ITSM is a service-desk and IT service management (ITSM) product. Support teams use it to handle incidents, requests, problems and changes. Employees use its self-service portal to ask for help and follow their requests.
- **The problem it solves.** Mature ITSM tools are often powerful but hard to use, so people avoid them. Arcus ITSM keeps a proven, standards-based record system underneath (iTop) and gives every user a modern, simple screen on top. Nobody has to learn the old tool.
- **Who uses it.** Employees and customers (the portal), support agents, team leads and managers, change approvers and the Change Advisory Board (CAB), and administrators.
- **What it covers today.** Incidents (including major incidents), service requests with approvals and request forms, problems with root-cause analysis, changes with CAB, risk, calendar and reviews, the configuration database (CMDB) with impact analysis, knowledge articles, SLAs and business hours, data import and export, saved searches, dashboards, email-to-ticket, notifications, multi-customer administration with per-customer branding, and Arabic with right-to-left layout.
- **AI where it helps.** On a problem record, the product can draft a root-cause analysis from the evidence (related incidents, changes and logs). A person always reviews it before it is saved.
- **Editions.** Three editions: **Essentials**, **Professional** and **Enterprise**. Each adds capabilities on top of the previous one. Licences are signed digitally and checked by the product.
- **Where it runs.** Intertec's production runs on Amazon Web Services (AWS). A second installation, **IRAOPS**, runs the same code on Microsoft Azure in the UAE. The same software can be installed on a customer's own server.
- **Status.** The core service desk is built and in production. Discovery tools, report templates and some advanced SLA and change features are on the roadmap (see [Roadmap](#roadmap)).

## Contents

- [The problem and the vision](#the-problem-and-the-vision)
- [Personas](#personas)
- [Module map](#module-map)
- [How it works, in one picture](#how-it-works-in-one-picture)
- [Editions and licensing](#editions-and-licensing)
- [Deployment options](#deployment-options)
- [What sets it apart](#what-sets-it-apart)
- [Current status](#current-status)
- [Roadmap](#roadmap)
- [Glossary](#glossary)
- [Related documents](#related-documents)

---

## The problem and the vision

### The problem

iTop (by Combodo) is a capable open-source ITSM tool with a complete ITIL data model: 146 record types covering tickets, configuration items, contracts, services and people (`cmdb-schema/`). Its own console, though, is dense and dated, and its REST API is awkward to build on (it returns HTTP 200 for errors, cannot sort, and stores times without a time zone; see `backend/README.md`, [What this layer is actually for](../../backend/README.md#what-this-layer-is-actually-for)).

Organisations that adopt it usually end up with two problems: users avoid the tool, and every customisation becomes a fork of the vendor's code.

### The vision: nobody opens iTop

> **Every user — end user, agent, manager, approver, administrator — works only in our frontend. iTop is the hidden system of record.**

Three rules make this real:

1. **The browser never talks to iTop.** All traffic goes through our backend-for-frontend (the BFF, `backend/`), which translates iTop's data into clean JSON for the frontend (`frontend/`). The frontend has no iTop concepts in it: no OQL, no `org_id`, no iTop status codes (root `README.md`, "Non-negotiables").
2. **iTop is never edited.** The vendored copy in `iTop/` is upstream code. Where iTop's data model lacks a field, we add a small iTop extension in `itop-extensions/` instead (for example `arcus-problem-rca`, `arcus-change-cab`).
3. **Users never see the name iTop.** Messages, links and emails point at our frontend (PR #56, "Users never see the name iTop"). The name messages use for the system of record is a setting (`PUBLIC_NAME`).

Even approvers who receive an approval email answer in our screens, not in iTop's one-click page (`backend/src/platform/approvals/approvals.service.ts`).

---

## Personas

| Persona | Who they are | Where they work | What they do most |
|---|---|---|---|
| **End user / customer** | An employee of a customer organisation | The self-service portal (`/portal`) | Raise a request, follow it, reply to the support team, confirm the fix with a satisfaction rating or reopen it, read knowledge articles, update their phone numbers |
| **Approver** | A manager or budget holder named by an approval rule; often an end user | Portal **Approvals** (`/portal/approvals`) or staff **Approvals** (`/approvals`) | Approve or reject requests, with a comment |
| **Agent** | Service desk or support staff (iTop profiles *Support Agent*, *Service Desk Agent*) | The staff app | Work the team queue, take tickets, update and resolve incidents and requests, log time, link duplicates, keep drafts |
| **Team lead / manager** | *Service Manager*, *Problem Manager* | The staff app | Watch the SLA dashboard, problem trends, time logged, overview dashboards and saved queries; run problem management |
| **Change approver / CAB** | *Change Supervisor*, *Change Implementor*, CAB members | The staff app: **Awaiting CAB**, **Change calendar**, **PIR due** | Review planned changes, record CAB decisions, check clashes and blackouts, complete post-implementation reviews |
| **Configuration manager** | *Configuration Manager* | The staff app: CMDB records, **Data import**, **Audit** | Keep the CMDB accurate, load data, run data-quality checks, analyse impact |
| **Administrator** | A customer's own IT administrator | **Administration** pages in the staff app | Manage users, organisations, teams, branding, notifications, request forms, SLAs, business hours, assignment rules, change rules and the licence |
| **Platform operator** | Intertec staff running the platform (logins listed in `PLATFORM_LOGINS`) | The platform's own address | Issue licences on the licence desk (`/licences`), manage customers (tenants), change shared reference data |

The profiles that make a staff account a counted agent seat are listed in `AGENT_PROFILES` (`backend/src/platform/licensing/editions.ts`). Requesters and portal users are never counted.

```mermaid
journey
  title A request, seen by each persona
  section End user
    Raises a request in the portal: 5: End user
    Gets a target date: 4: End user
  section Approver
    Approves it from the portal: 4: Approver
  section Agent
    Takes it from the team queue: 4: Agent
    Resolves it: 5: Agent
  section End user again
    Confirms and rates the fix: 5: End user
  section Manager
    Sees it on the SLA dashboard: 4: Manager
```

---

## Module map

What the product contains today. Every item here exists in the code; the module registries (`frontend/src/config/modules.ts`, `backend/src/config/modules.ts`) list only built modules.

```mermaid
mindmap
  root((Arcus ITSM))
    Service operations
      Incidents and major incidents
      Service requests
      Problems and known errors
      Changes and CAB
      Team dispatch and queues
      Email to ticket
    Self-service
      Portal
      Request forms
      Approvals
      Knowledge base
    Service management
      SLA dashboard
      Service levels and contracts
      Business hours and holidays
      Auto-close
    Configuration
      CMDB records
      Impact analysis
      Data import and sync sources
      Data-quality audit
    Insight
      Home dashboard
      Overview dashboards
      Saved queries
      Problem trends
      Time logged
    Platform
      Sign-in, SSO and MFA
      Users and profiles
      Notifications and bell
      Multi-customer tenancy
      Branding and Arabic
      Licensing
```

Each module and its features are catalogued, with status labels and routes, in [09-features.md](09-features.md).

---

## How it works, in one picture

```mermaid
flowchart LR
  U["People<br/>(portal and staff app)"] -->|HTTPS| W["Web app<br/>React, served by nginx"]
  W -->|"JSON /api"| B["The BFF<br/>Fastify + TypeScript"]
  B -->|"REST, as a service account"| I["iTop 3.4<br/>system of record"]
  B --> S[("BFF database<br/>sessions, tenants, licences,<br/>rules, drafts, worklogs")]
  I --> M[("iTop database<br/>MySQL")]
  B -.->|"optional"| AI["Claude<br/>(Anthropic API or Amazon Bedrock)"]
  B -.->|"IMAP / SMTP"| E["Mail server"]
```

- **The web app** (`frontend/`, React 19 + Vite + TanStack Query) draws every screen.
- **The BFF** (`backend/`, Fastify + TypeScript) holds the business rules, checks who may do what, enforces customer boundaries and licences, and talks to iTop.
- **iTop** stores tickets, configuration items, contracts and people. It also runs its own background jobs (SLA clocks, notifications) in a cron container.
- **Generic record screens** are built from iTop's extracted data model (`cmdb-schema/`), so every iTop record type has a list, a detail page and a form from day one. Purpose-built screens (dashboard, portal, CAB queue, SLA dashboard…) sit on top for daily work.

The architecture is described in full in [03-architecture.md](03-architecture.md).

---

## Editions and licensing

### The three editions

The edition matrix is one table in the code, `backend/src/platform/licensing/editions.ts` (confirmed by Product and Sales on 2026-11-17). Each edition includes everything in the one before it.

| Capability (licence feature) | Essentials | Professional | Enterprise |
|---|:-:|:-:|:-:|
| Service desk: incidents, requests, portal, dashboards, notifications, email-to-ticket (`service_desk`) | ✅ | ✅ | ✅ |
| Service levels: SLAs, contracts, business hours, SLA dashboard (`service_levels`) | ✅ | ✅ | ✅ |
| Knowledge base (`knowledge`) | ✅ | ✅ | ✅ |
| CMDB and impact analysis (`cmdb`) | ✅ | ✅ | ✅ |
| Data import and export (`import_export`) | ✅ | ✅ | ✅ |
| Problem management (`problem`) | — | ✅ | ✅ |
| Change management with CAB (`change`) | — | ✅ | ✅ |
| Approvals and request forms (`approvals_forms`) | — | ✅ | ✅ |
| Saved queries / analytics (`analytics`) | — | ✅ | ✅ |
| AI root-cause drafting (`ai`) | — | ✅ | ✅ |
| Single sign-on (`sso`) | — | ✅ | ✅ |
| Multiple organisations / customer administration (`multi_org`) | — | — | ✅ |
| Data-quality audit and sync sources (`audit_sync`) | — | — | ✅ |

**Limits per edition** (`EDITION_LIMITS`):

| Limit | Essentials | Professional | Enterprise |
|---|--:|--:|--:|
| Configuration items included | 2,500 | 10,000 | 50,000 |
| AI actions per agent per month | 0 | 300 | 500 |
| Storage per customer (SaaS only) | 100 GB | 250 GB | 500 GB |

Extra capacity is sold in packs: 1,000 CIs per CI pack, 5,000 AI actions a month per AI pack, 100 GB per storage pack (`PACK_SIZES`). Add-ons a licence may carry are bring-your-own-key (`byok`), a dedicated instance and premium support; premium support is included in Enterprise (`EDITION_ADDONS`). Prices are not in the code and are not part of this document.

### How a licence works

- **Agents are counted, requesters are not.** A licence buys a number of named agent seats (and optionally shared concurrent seats).
- **Licence types:** subscription, perpetual, evaluation and non-production (`backend/src/platform/licensing/licence.types.ts`). A deployed installation with no licence runs a 30-day trial (`TRIAL_DAYS`).
- **Warnings before limits.** Administrators see banners at 80% and 100% of a limit; use may run 10% over before new use pauses (`WARN_AT`, `OVERAGE_PERCENT`). They are warned 30 days before a licence ends.
- **Grace, then read-only.** After an end date there is a grace period, then the service becomes read-only rather than stopping (`licence.service.ts`).
- **Gating in three places.** Each module names its licence feature in both registries; some API routes have their own feature (for example the AI draft route belongs to `ai`); and some record classes belong to a feature (Problem and Known Error to `problem`, Change to `change`). A screen the edition lacks answers "Not included in your edition".
- **Signed, verifiable keys.** Licences are signed; production signing uses a cloud key-management key (PRs #72, #73). The licence desk issues, re-issues and revokes licences; deployed installations activate and bind their licence (PR #69).
- **Rollout switch.** `LICENSING` is `off` (the default), `warn` (checks and reports, blocks nothing) or `enforce`. The production rollout plan — warn for about two weeks, then enforce — is in [`docs/licensing-go-live.md`](../licensing-go-live.md); production entered warning mode on 2026-11-20.

The technical detail is in `backend/README.md`, [Licensing](../../backend/README.md#licensing), and in [10-authentication-security.md](10-authentication-security.md).

---

## Deployment options

One set of container images runs everywhere: `bff`, `web` (nginx serving the frontend), `itop`, `itop-cron`, `db` (MySQL, optional) and `backup` (`docker/docker-compose.prod.yml`). The product's names are read when the containers start, so the same build runs as "Intertec Servicedesk" or as "IRAOPS" (`APP_NAME`, `PLATFORM_NAME`, `COMPANY_NAME`, `BRAND_MARK`, `PRODUCT_NAME`, `PUBLIC_NAME`; see `docker/prod.env.example` and `docs/deployment.md`, "The product's name").

| Option | Where | How it is released | Status |
|---|---|---|---|
| **AWS — Intertec production** | One EC2 server with Docker in `us-east-1`, behind CloudFront (HTTPS); built with Terraform (`deploy/aws/`) | Merge to `main` → CodePipeline builds, tests and scans → **a person approves** → deploy with backup, health check and automatic rollback | ✅ Built, in production |
| **Azure — IRAOPS** | One Azure VM with Docker in UAE North, behind Azure Front Door; its own databases, secrets and backups (`deploy/azure/`) | Same build and images as Intertec; its **own approval**; a release agent on the server pulls approved releases | ✅ Built (PRs #82–#84) |
| **On-premise / customer server** | Any Linux host with Docker, using the same compose file, with the bundled MySQL or an existing one (`COMPOSE_PROFILES=bundled-db`) | By the operator, following `docs/deployment.md`; licensing as a "deployed" installation with activation | ✅ Built (the "deployed" licence path exists; no customer on-premise installation is recorded in the repository) |

Secrets are never in the repository: on AWS they are in Systems Manager Parameter Store, on Azure in Key Vault, on a self-hosted server in the `prod.env` and `itop.env` files on the host. Setup steps are in [08-setup.md](08-setup.md).

---

## What sets it apart

| Differentiator | What it means for a customer | Where it lives |
|---|---|---|
| **A modern face on a proven record system** | The full ITIL data model of iTop without its learning curve; no fork to maintain | `backend/` (the BFF), `iTop/` untouched |
| **Every record type has a screen** | Nothing in the data model is out of reach: lists, details, forms, history, related records and lifecycle buttons for all classes, driven by the extracted schema | `frontend/src/features/records/`, `backend/src/platform/objects/` |
| **AI root-cause drafts with evidence** | Problem managers get a first draft citing the incidents, changes and log entries it used; a person reviews it, and the record's history says AI was used | `backend/src/modules/problems/rca-ai.ts` |
| **Multi-customer by design** | One platform serves several customer companies; every iTop call passes one enforcement point; each customer has its own branding, email domains and web address | `backend/src/platform/tenancy/` |
| **Arabic and right-to-left** | The portal, sign-in, shell, dashboard and customer administration are translated into Arabic and mirror correctly | `frontend/src/lib/i18n/locales/ar.ts` |
| **Accessible in light and dark** | Contrast meets WCAG 2.1 AA in both themes, including a customer's own brand colour | `frontend/src/lib/branding/palette.ts` |
| **Enterprise sign-in** | Single sign-on with Microsoft Entra ID or any OpenID Connect provider, authenticator-app MFA, break-glass accounts | `backend/src/platform/auth/` |
| **Controlled releases** | Every production deploy is approved by a person, scanned, signed and rolled back automatically if unhealthy | `deploy/aws/`, `.github/workflows/ci.yml` |

---

## Current status

As of 2026-12-03, 85 pull requests have been merged into `main` since the project started on 2026-10-05 (see [07-project-implementation.md](07-project-implementation.md) for the timeline).

| Area | Status |
|---|---|
| Service desk: incidents, requests, portal, dashboards, notifications | ✅ Built |
| Problems, changes, knowledge, SLAs, approvals | ✅ Built |
| CMDB records, impact analysis, import, export, audit | ✅ Built |
| Multi-customer tenancy, branding, Arabic | ✅ Built |
| Single sign-on, MFA, security pipeline | ✅ Built |
| Licensing (editions, limits, licence desk) | ✅ Built — production has run in multi-customer mode with licensing in **warning** mode since 2026-11-20 (Enterprise licence for Intertec); enforcement follows a review of the warning period (`docs/testing/TEST_LOG.md`) |
| Intertec production on AWS | ✅ Live |
| IRAOPS installation on Azure | ✅ Created |

---

## Roadmap

Built from the status check of 2026-11-30, confirmed against the code where possible. The features table in [09-features.md](09-features.md#gaps) has the full gap list.

### Partly built today

| Item | What exists | What is missing |
|---|---|---|
| CMDB relationship view | 🟡 Partly built — an impact-analysis graph per configuration item (Impact analysis tab, export to PDF or PNG) | A browsable map of the whole CMDB |
| Change approver mapping | 🟡 Partly built — CAB decisions recorded per change, with free-text attendees (`arcus-change-cab`) | Approvers chosen from a rule per change type or service |
| Change impact | 🟡 Partly built — clash and blackout detection on the change calendar | Impact assessment from the CIs and services a change touches |
| Contract start and end dates | 🟡 Partly built — editable on customer contracts | Not yet used by SLA calculations |
| Email | ✅ Built — inbound mail by IMAP or Microsoft Graph, outbound by SMTP or Microsoft Graph, both with Microsoft 365 app-only sign-in | A run against a real Microsoft 365 tenant (tested against a mocked Graph so far) |
| Mobile | 🟡 Partly built — the portal, agent workspace and approvals work in phone browsers and are tested on Android and iPhone screen sizes (Playwright `mobile-android`, `mobile-iphone`) | Native apps (below) |

### Not built yet

```mermaid
timeline
  title Roadmap themes (order not yet committed)
  Insight : Report templates for SLA, incident, problem, change, RCA and governance
          : Customer-facing SLA dashboard
  Service levels : SLAs per configuration item
                 : Contract dates driving SLA calculations
  Configuration : Cloud and on-premise discovery
                : Asset auto-classification on import
                : Scheduled imports
  Change : Post-facto changes
         : Approver mapping and CI-based impact
  AI : AI ticket categorisation
  Mobile : Native iOS and Android apps (target 2027 Q3)
```

| Item | Status |
|---|---|
| Cloud and on-premise discovery | ❌ Not built |
| SLA per configuration item | ❌ Not built |
| Customer-facing SLA dashboard (the SLA dashboard today is for staff; the portal shows each request's target date) | ❌ Not built |
| Report templates (SLA, incident, problem, change, RCA, governance) | ❌ Not built |
| AI ticket categorisation | ❌ Not built |
| Post-facto (retrospective) changes | ❌ Not built |
| Asset auto-classification on import | ❌ Not built |
| Scheduled imports (sync sources run when a person uploads a file) | ❌ Not built |
| Native mobile apps (iOS and Android): ticket list and detail, approvals, push notifications for assignments and approvals, offline reading of assigned tickets; built on the same public API | 🗺 Planned — target **2027 Q3** (proposed 2026-12-04; to be confirmed by the product owner) |
| MCP server for AI assistants | 🗺 Planned — a proposal, see [11-mcp-server-proposal.md](11-mcp-server-proposal.md) |

Only the native mobile apps carry a target date (proposed, not yet committed); the other items have none.

---

## Glossary

| Term | Meaning |
|---|---|
| **Agent** | A staff member who works tickets. A counted, licensed seat. |
| **Approval rule / scheme** | Who must approve a request (per service subcategory), and the record of one request's approval steps. Provided by Combodo's approval extension. |
| **BFF** | Backend for frontend: our Fastify server between the web app and iTop (`backend/`). |
| **Break-glass account** | An emergency account that can always sign in with a password, and must always use MFA. |
| **CAB** | Change Advisory Board: the group that reviews and decides on planned changes. |
| **CI** | Configuration item: anything the CMDB tracks — a server, an application, a network device, a contract. |
| **CMDB** | Configuration management database: the inventory of CIs and how they relate. |
| **Edition** | Essentials, Professional or Enterprise: a bundle of licence features. |
| **Impact analysis** | The graph of what a CI depends on and what depends on it. |
| **Incident** | An unplanned interruption to a service, or a reduction in its quality. |
| **iTop** | The open-source ITSM tool by Combodo that stores the data. Hidden from users. |
| **IRAOPS** | The second installation of the product, on Azure UAE North, under its own name. |
| **Known error** | A problem with a documented root cause and workaround. |
| **Licence desk** | The operator's Licences page, where licences are issued, re-issued and revoked. |
| **Major incident** | An incident with wide impact, managed with stakeholder updates and linked child incidents. |
| **MFA / TOTP** | Multi-factor authentication; here, a six-digit code from an authenticator app. |
| **OQL** | iTop's query language. Used only inside the BFF. |
| **PIR** | Post-implementation review of a change. |
| **Portal** | The self-service site for end users (`/portal`). |
| **Problem** | The underlying cause of one or more incidents. |
| **RCA** | Root-cause analysis. |
| **Service request** | A request for something (access, equipment, information), stored as an iTop `UserRequest`. |
| **SLA / SLT** | Service level agreement / target: the agreed time to own (TTO) and time to resolve (TTR) a ticket. |
| **SSO / OIDC** | Single sign-on using OpenID Connect, for example Microsoft Entra ID. |
| **Sync source** | An iTop Data Synchro source: a feed that keeps a set of records in step with an outside system. |
| **Tenant** | One customer company on a multi-customer platform, with its organisations, users, branding and licence. |
| **TTO / TTR** | Time to own (first taken by an agent) / time to resolve. |

---

## Related documents

- [02-design.md](02-design.md) — design principles, design system and main user flows
- [03-architecture.md](03-architecture.md) — system architecture
- [04-database.md](04-database.md) — databases and data model
- [05-api.md](05-api.md) — the BFF's API
- [06-agents.md](06-agents.md) — the AI inside the product
- [07-project-implementation.md](07-project-implementation.md) — how the product was built
- [08-setup.md](08-setup.md) — installing and running it
- [09-features.md](09-features.md) — the feature catalogue and gaps
- [10-authentication-security.md](10-authentication-security.md) — sign-in, security and licensing protection
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md) — proposed MCP server
- [12-integrations.md](12-integrations.md) — mail, identity, AI and other integrations
- [13-testing-qa.md](13-testing-qa.md) — testing and quality
- [14-debugging.md](14-debugging.md) — troubleshooting
- [Documentation index](README.md)
