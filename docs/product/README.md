# Arcus ITSM — Product documentation

Audience: everyone · Last updated: 2026-12-03 · Based on commit 711c578a

This folder is the reference documentation for **Arcus ITSM**: what the product
is, how it is designed and built, how to run, test and support it, and what is
still to come. It covers both installations of the same code: **Arcus** on AWS
and **IRAOPS** on Azure.

## How to read these documents

Every document is written in two layers:

1. **At a glance**: a plain-language summary at the top, for management,
   customers and anyone new to the product. You can stop there.
2. **The detail**: the sections below it, for engineers, operators and
   reviewers, with file paths, settings, diagrams and tables.

Every statement was written from the code on `main` (commit 711c578a). Where
the code and an older document disagreed, these documents follow the code; see
[Older documents that are out of date](#older-documents-that-are-out-of-date).

## The documents

| # | Document | What it answers | Main readers |
|---|---|---|---|
| 01 | [Product overview](01-product.md) | What Arcus ITSM is, who it is for, editions and licensing, deployment options, status and roadmap | Management, customers, everyone |
| 02 | [Design](02-design.md) | Design principles, the design system, the staff and public looks, navigation, user flows, accessibility, branding | Product, design, frontend |
| 03 | [Architecture](03-architecture.md) | The components, how a request flows, the BFF and frontend structure, the AWS and Azure topologies, key decisions | Engineers, architects |
| 04 | [Data and database](04-database.md) | The iTop data model the product relies on, the BFF's own tables, encryption, retention and backups | Engineers, DBAs, operators |
| 05 | [BFF API reference](05-api.md) | All 273 BFF routes: who may call them, parameters, responses, errors, limits | Frontend and integration engineers |
| 06 | [AI in Arcus ITSM (Agents)](06-agents.md) | The AI root-cause draft: how it works, what is sent, redaction, logging, cost; what is *not* AI | Management, security, engineers |
| 07 | [How the product was built](07-project-implementation.md) | Timeline of PRs, phases, key decisions and the delivery process | Management, engineers |
| 08 | [Setup, deployment and operations](08-setup.md) | Local development, AWS production, the IRAOPS installation on Azure, settings, backups, upgrades | Engineers, operators |
| 09 | [Feature catalogue](09-features.md) | Every feature by module with its status, users and screen, plus the gaps | Management, customers, product |
| 10 | [Authentication and security](10-authentication-security.md) | Sign-in, SSO, MFA, sessions, roles, request protections, secrets, supply chain, audit, known gaps | Security reviewers, IT, engineers |
| 11 | [MCP server (proposal)](11-mcp-server-proposal.md) | **Proposal, not built:** how AI assistants could work with Arcus through MCP, safely | Management, architects |
| 12 | [Integrations](12-integrations.md) | iTop, Microsoft 365 mail, single sign-on, AI providers, licence signing, imports and exports | IT, integration engineers |
| 13 | [Testing and QA](13-testing-qa.md) | The test layers, how to run them, CI, how test runs are recorded, the release checklist | Engineers, QA |
| 14 | [Debugging](14-debugging.md) | Where the logs are, health checks, and a symptom → cause → fix runbook | Operators, support, engineers |
| 15 | [Platform features](15-product-features.md) | Feature flags, configuration packages, orders and renewals, evaluation tenants, help and tours; index of restore, field encryption, migration, AI notices, releases | Engineers, operators, product |

## Reading paths

- **Management or a customer:** 01 Product, 09 Features, the "At a glance"
  part of 06 AI and 10 Security, then 11 MCP proposal.
- **A new developer:** the root [README](../../README.md), then 03
  Architecture, 08 Setup, 05 API, 13 Testing, 14 Debugging.
- **Operations and support:** 08 Setup, 14 Debugging, 04 Database (backups),
  12 Integrations.
- **A security or IT review:** 10 Security, 06 AI, 12 Integrations, 04
  Database.

## Conventions

| Label | Meaning |
|---|---|
| ✅ Built | Works today on `main` |
| 🟡 Partly built | Some of it works; the document says what is missing |
| ❌ Not built | Not available |
| 🗺 Planned | Agreed as future work, not started |

- **Names.** "Arcus ITSM" is the product, "the BFF" is our backend
  (`backend/`), "iTop" is the system of record underneath, and "IRAOPS" is the
  second installation on Azure. Product and company names are settings
  (`PRODUCT_NAME`, `COMPANY_NAME`, `PUBLIC_NAME`), so an installation can show
  its own.
- **Editions.** Essentials (ESS), Professional (PRO) and Enterprise (ENT).
- **No secrets.** These documents never contain passwords, keys or account
  identifiers; they say where each secret is kept.
- **Diagrams** are written in Mermaid and render on GitHub. All 43 were checked
  with Mermaid 11.

## Other documentation in the repository

These documents summarise and link to the detailed material that lives with the
code:

| Where | What |
|---|---|
| [`backend/README.md`](../../backend/README.md) | Exhaustive BFF reference: every module, setting and design note |
| [`frontend/README.md`](../../frontend/README.md), [`frontend/docs/`](../../frontend/docs/) | Frontend structure, UI guidelines and inventory |
| [`deploy/aws/README.md`](../../deploy/aws/README.md), [`deploy/azure/README.md`](../../deploy/azure/README.md) | Step-by-step cloud setup |
| [`docs/security-review.md`](../security-review.md), [`docs/performance.md`](../performance.md), [`docs/licensing-go-live.md`](../licensing-go-live.md) | Security review, performance measurements, licensing go-live |
| [`docs/testing/TEST_LOG.md`](../testing/TEST_LOG.md) | Every test run, recorded automatically and by session |

The upstream iTop REST API (every iTop operation and its parameters) is
described in a separate document, the *iTop Backend API Reference*, kept by the
product owner.

## Older documents that are out of date

Writing these documents turned up places where older documentation no longer
matches the code. These documents follow the code; the older files should be
corrected:

| File | What is out of date |
|---|---|
| `frontend/README.md` | Says staff screens are under `/agent` (they are at the root), that the default API mode is `mock` (it is `live`), and that the module registry holds only `dashboard`; suggests the slow Windows-folder iTop setup |
| `backend/README.md` | "Known limitations" says lifecycle actions always fail (they work since PR #32); says `test/` holds 176 tests (it is over 1,000); `CLAUDE.md` and others point to a "Local iTop" heading that does not exist (the steps sit in the Notifications section) |
| `frontend/docs/ui-inventory.md`, `frontend/docs/ui-guidelines.md` | Describe an older version of the screens and colours |
| `docs/deployment.md`, `docker/backup/backup.sh` | Say losing the `arcus_bff` database "only signs people out"; it now holds tenants, MFA enrolments, licences, rules and more (see [04-database.md](04-database.md)) |
| `backend/README.md`, `backend/.env.example` | Say the server's AWS role is enough for Bedrock; the code needs a stored credential (see [06-agents.md](06-agents.md)) |
| `backend/.env.example` | `ITOP_DEFAULT_COMMENT` example differs from the code's default |
