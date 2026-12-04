# Arcus ITSM

Arcus ITSM is an IT service management and service-desk product: incidents, service requests, problems, changes, approvals, SLAs, a knowledge base, a configuration database and a self-service portal, in one modern web app. It is built on **iTop as the hidden system of record**: iTop stores the data and owns the data model, while every screen people use is ours, served through our own API (the BFF). The same code runs as Intertec Servicedesk on AWS and as IRAOPS on Azure; product and company names are settings, not code.

![The staff dashboard (dark theme)](docs/screenshots/ui-redesign/after/dashboard-1440.png)

## What it does

- **Service desk:** incidents (holds with a next-action date, major incidents, stakeholder updates), service requests with per-service request forms and target dates, team dispatch and assignment rules, priority override, duplicates, worklogs and drafts.
- **Problems and changes:** root-cause analysis with evidence and an AI-drafted RCA, known errors, recurring-incident trends; change plans by type, CAB decisions, a change calendar with blackouts, risk questions and post-implementation reviews.
- **Approvals:** multi-level approval of requests by email and in the app (Combodo's approval extension).
- **Service levels:** SLAs and targets per customer contract, business hours and holidays, an SLA dashboard, automatic closing of resolved tickets with a reminder first.
- **Self-service portal** for end users: raise and follow requests, comment, browse the catalogue and FAQs; sign-up by work email where enabled.
- **Records and data:** every iTop class (CIs, contacts, contracts…) with search, saved queries, dashboards, an impact graph, CSV and Excel import, sync sources and exports; iTop's data-quality audit.
- **Notifications:** email rules and an in-app bell; email to ticket from a support mailbox.
- **Sign-in and security:** MFA (authenticator app) for staff, single sign-on with Microsoft Entra ID (OIDC), a break-glass account, a sign-in audit log, rate limits, a locked-down iTop.
- **Several customers on one platform:** strict isolation between customers, each with its own administration, branding, email domains and licence; English and Arabic (right to left), light and dark themes.
- **Licensing:** signed licences with editions, limits and usage reports.

The full catalogue, with the status of each feature, is in [docs/product/09-features.md](docs/product/09-features.md).

## Architecture in one picture

```mermaid
flowchart LR
  B[Browser] --> F["Frontend<br/>React 19 + Vite<br/>:5173 (dev)"]
  F -- "HTTP / JSON" --> BFF["BFF<br/>Fastify + TypeScript<br/>:4000"]
  BFF -- "REST form POST" --> I["iTop 3.4<br/>system of record<br/>:8080 (dev)"]
  I --> DB[("MySQL")]
  BFF --> DB
```

The browser never talks to iTop. The BFF holds every business rule, turns iTop's quirks into a normal HTTP API and is the only thing that speaks to iTop. Details: [docs/product/03-architecture.md](docs/product/03-architecture.md).

## Quick start

The frontend runs on its own with sample data, so you do not need the backend or iTop to build a screen:

```bash
cd frontend
```

```bash
npm install
```

```bash
VITE_API_MODE=mock npm run dev
```

(In PowerShell, put `VITE_API_MODE=mock` in `frontend/.env` instead and run `npm run dev`.) Open http://localhost:5173 and sign in with any login (a login starting with `portal` is an end user).

For real data you need iTop in Docker (`docker/docker-compose.local.yml`), MySQL on the host and the BFF. The full step-by-step, including the one iTop setting you cannot skip (the service account needs the **Administrator** and **REST Services User** profiles), is in **[docs/product/08-setup.md](docs/product/08-setup.md)**.

> **Use `docker/docker-compose.local.yml` for local iTop, never `docker/docker-compose.yml`.** The latter serves iTop from a Windows folder, which Docker reads about 100× slower (120 iTop files: 9.7 s against 0.1 s); every page then takes tens of seconds and the BFF times out.

## Repository layout

| Folder | What it is | Ours? |
| ------ | ---------- | ----- |
| **`frontend/`** | React 19 + TypeScript + Vite. The entire UI. | ✅ **yes** |
| **`backend/`** | Fastify + TypeScript. The BFF over iTop's REST API. | ✅ **yes** |
| `itop-extensions/` | Small iTop extensions: ours (`arcus-problem-rca`, `arcus-incident-extras`, `arcus-change-cab`, `arcus-ticket-dispatch`) and the Combodo modules we ship (business hours, approvals). Installed into an iTop's `extensions/`. | ✅ yes |
| `cmdb-schema/` | Generators that extract iTop's data model to JSON (146 classes), which the BFF reads. Run them, don't hand-edit the output. | tooling |
| `docker/` | Compose files (local development, production), the iTop images, php.ini, backups, MySQL init. | infra |
| `deploy/` | Production on AWS (`deploy/aws/`) and IRAOPS on Azure (`deploy/azure/`): Terraform, pipelines, server scripts, settings scripts. | infra |
| `security/` | Security scans, SBOMs and image signing, used by CI and the pipeline. | infra |
| `ops/` | Operator runbooks for iTop (adding a module). | infra |
| `docs/` | Product documentation (`docs/product/`), deployment, testing log, performance, design and screenshots. | docs |
| `iTop/` | Vendored upstream iTop. **Never edit.** | ❌ upstream |
| `weftbase-site/` | Unrelated marketing site. | — |

## Rules for contributors

### Where code goes

> **All feature development happens in `frontend/` and `backend/`.**
> If a change seems to need an edit inside `iTop/`, it belongs in `backend/` instead: that is what the BFF is for.
> The exception is a field iTop's data model does not have at all: that is a small extension in `itop-extensions/`, never an edit to `iTop/`.

### Modules

Both sides are organised **by business domain**, not by technical layer. A domain is one folder on each side, with the same name:

```text
frontend/src/features/incidents/     backend/src/modules/incidents/
├── api/         query hooks         ├── incidents.routes.ts    HTTP layer
├── components/  UI for this domain  ├── incidents.service.ts   business logic
├── pages/       route screens       ├── incidents.schemas.ts   zod
├── types.ts     DTOs        <──────>├── incidents.types.ts     same DTOs
└── index.ts     public API          └── index.ts               public API
```

Each side has a **module registry** that is the single source of truth:

| Side | Registry | Generates |
| ---- | -------- | --------- |
| frontend | `src/config/modules.ts` | sidebar nav, routes, Ctrl-K palette |
| backend | `src/config/modules.ts` | route registration, `GET /api/meta/modules` |

**A module is registered only once it is built.** Nothing is listed ahead of time: no dead nav items, no routes that lead to an apology screen, no endpoints that return 501. If you can see it, it works. So adding a module is one edit per side, two people can build two modules without touching the same file, and `GET /api/meta/modules` and the sidebar are an honest statement of what the product does.

**Adding a module, say Incidents.** Backend first, because the frontend needs something to call:

1. `backend/src/modules/incidents/`: routes, service, schemas, types, `index.ts`.
2. One entry in `backend/src/config/modules.ts`.
3. `npm test`; backend tests live in `backend/test/`.

Then the frontend:

4. `frontend/src/features/incidents/`: api, components, pages, `index.ts`.
5. An MSW handler in `frontend/src/mocks/handlers/`, so the screen works without the backend.
6. One entry in `frontend/src/config/modules.ts`.

The nav item, route, breadcrumbs and palette entry appear on their own, and so do cross-links pointing at the module (they are hidden until it exists). **Keep the DTOs identical on both sides:** `backend/src/modules/<m>/<m>.types.ts` and `frontend/src/features/<m>/types.ts` describe the same JSON; that pairing is the contract. `dashboard` is the reference implementation on both sides.

### Non-negotiables

- **No iTop concepts in the frontend.** No OQL, no `org_id`, no `Class::id` keys, no iTop status codes. The BFF translates; the UI speaks our DTOs.
- **No hardcoded colours in the frontend.** Use the design tokens; see `frontend/docs/ui-guidelines.md`.
- **`config/env.ts` is the only file that reads environment variables**, on both sides.
- **Every new backend endpoint gets an MSW handler**, so the UI is never blocked.
- **Never edit `iTop/`**, and never hand-edit the generated files in `cmdb-schema/`.
- **No secrets in the repository.** Settings live in `.env` files that git ignores, AWS Parameter Store or Azure Key Vault.
- **Every test run is documented** in `docs/testing/TEST_LOG.md`: automatically by a Claude Code hook, plus a dated entry by hand per session (see `CLAUDE.md` and [docs/product/13-testing-qa.md](docs/product/13-testing-qa.md)).

### Conventions

| Thing | Convention |
| ----- | ---------- |
| Folders | `kebab-case` (`user-requests/`) |
| Module id | identical on both sides (`incidents`) |
| React components | `PascalCase.tsx` |
| Pages | `<Name>Page.tsx` |
| Backend files | `<module>.routes.ts`, `<module>.service.ts` |
| Tests | frontend beside the file (`.test.tsx`); backend in `test/` |

New to the codebase? Read `backend/README.md`, "What this layer is actually for", first: it explains why the BFF exists at all and will save you a day of confusion about iTop's REST API.

## Documentation

Start at the index, **[docs/product/README.md](docs/product/README.md)**. Every document opens with a plain-language summary, then the technical detail.

| Document | What it covers |
| -------- | -------------- |
| [01-product.md](docs/product/01-product.md) | What Arcus ITSM is, for whom, and why |
| [02-design.md](docs/product/02-design.md) | The design system, themes and screens |
| [03-architecture.md](docs/product/03-architecture.md) | The parts and how they work together |
| [04-database.md](docs/product/04-database.md) | iTop's data model and the BFF's own tables |
| [05-api.md](docs/product/05-api.md) | The BFF's HTTP API |
| [06-agents.md](docs/product/06-agents.md) | AI features and agents |
| [07-project-implementation.md](docs/product/07-project-implementation.md) | Rolling Arcus ITSM out for a customer |
| [08-setup.md](docs/product/08-setup.md) | Local development, production on AWS, IRAOPS on Azure, backups, upgrades, configuration |
| [09-features.md](docs/product/09-features.md) | Every feature and its status |
| [10-authentication-security.md](docs/product/10-authentication-security.md) | Sign-in, MFA, single sign-on, security controls |
| [11-mcp-server-proposal.md](docs/product/11-mcp-server-proposal.md) | Proposal: an MCP server for Arcus ITSM |
| [12-integrations.md](docs/product/12-integrations.md) | Mail, identity providers, AI providers and other integrations |
| [13-testing-qa.md](docs/product/13-testing-qa.md) | Test strategy, CI, security scans, release QA, reporting bugs |
| [14-debugging.md](docs/product/14-debugging.md) | Logs, health checks and a troubleshooting runbook |

Exhaustive reference, kept beside the code:

| Where | What |
| ----- | ---- |
| `backend/README.md` | the BFF: API, sign-in, every module, iTop's quirks, scripts |
| `frontend/README.md` | stack, module registry, theme, tests, folder structure |
| `frontend/docs/ui-guidelines.md` | design system rules: read before building UI |
| `docs/deployment.md` | the platform and its own iTop on any server: compose, first install, backups, every setting |
| `deploy/aws/README.md`, `deploy/azure/README.md` | the two production installations and their pipelines |
| `security/README.md` | security scanning policy and accepting a risk |
| `docs/testing/TEST_LOG.md` | every test run and session |
