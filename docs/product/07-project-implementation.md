# Arcus ITSM — How the product was built

**Audience:** management, customers doing due diligence, and engineers joining the project · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **Eight weeks from first commit to two live installations.** Work started on 2026-10-05. The first production release on AWS went out on 2026-11-03; the IRAOPS installation on Azure was created on 2026-11-24.
- **85 pull requests, 381 commits** on `main` by 2026-12-01. Every change after the first two days arrived through a reviewed pull request with automated tests.
- **Built on a proven system, not from scratch.** iTop, an established open-source ITSM tool, stores the data. We built a modern application and a translation layer (the BFF) on top, and never modified iTop's own code. That let us move to Combodo's latest iTop release, with ten security fixes, in a single day (PR #81).
- **Every screen from day one.** Instead of building hundreds of forms by hand, the product reads iTop's data model and generates list, detail and edit screens for every record type. Purpose-built screens were then added where people spend their day.
- **Several workstreams at once.** Independent features were built in parallel, each in its own isolated copy of the code, and merged one by one.
- **Nothing reaches production without a person approving it.** Each change is tested on every pull request; each release is scanned, signed and approved by a person before it is deployed, and rolled back automatically if it fails its health check.
- **Every test is recorded.** A running test log (`docs/testing/TEST_LOG.md`) holds 93 dated session entries plus an automatic entry for every test run.

## Contents

- [Timeline](#timeline)
- [Phases](#phases)
- [Key decisions and why](#key-decisions-and-why)
- [How work is done](#how-work-is-done)
- [Quality evidence](#quality-evidence)
- [What's next](#whats-next)
- [Related documents](#related-documents)

---

## Timeline

Dates are merge dates on `main` (`git log --merges --first-parent origin/main --date=short`, with titles from GitHub).

```mermaid
timeline
  title Arcus ITSM, October to December 2026
  section October
    05-07 Oct : Foundations - iTop vendored, BFF and frontend scaffolds, full datamodel extracted, incidents module
    19 Oct : PR 1-4 - frontend, iTop parity with sign-in and portal, forgot password
    20-22 Oct : PR 5-22 - notifications and bell, CI, production images, audit, security review, saved queries, browser tests, 50,000-ticket volume test, public look
    23-30 Oct : PR 23-44 - tenancy, SSO and MFA, approvals, request forms, problems, changes and CAB, SLAs, data import, dispatch, AI RCA, redesign, ticket handling, Arabic and RTL
  section November
    02-10 Nov : PR 45-62 - Bedrock, auto-close, AWS Terraform and CodePipeline, production fixes, service levels screen, sidebar by module
    17-20 Nov : PR 63-78 - licensing in seven phases, KMS signing, licence agreement, multi-customer production
    23-24 Nov : PR 79-84 - security pipeline, iTop refresh, product name setting, IRAOPS on Azure
  section December
    01 Dec : PR 85 - agent search by full name, approver fields
```

### Pull requests by date

| Date | PRs | What landed |
|---|---|---|
| 2026-10-05 – 10-07 | direct commits | Initial import of iTop; BFF and frontend scaffolds; full datamodel extraction (`cmdb-schema/`); backend organised by module; frontend theme, shell, module registry and dashboard; the incidents and directory modules |
| 2026-10-19 | #1 – #4 | Frontend; **iTop parity with sign-in and an end-user portal** (#2); persistent sign-ins and My Assignments (#3); forgot password by email (#4) |
| 2026-10-20 | #5 – #12 | Notification rules and conditions (#5, #6); iTop in-app notifications in the bell (#7); **tests on every pull request** (#8); dates in the viewer's time zone (#9); **production Docker images and deployment guide** (#10); audit screen (#11); export columns and import mapping (#12) |
| 2026-10-21 | #13 – #21 | Audit editing (#13); **security hardening before go-live** (#14); impact graph export (#15); production stack with its own iTop, cron and backups (#16); **public look** for landing, sign-in and portal (#17); saved queries (#18); **browser tests** of the main journeys (#19); staff app in the public look (#20); **production volume: 50,000 tickets measured** (#21) |
| 2026-10-22 | #22 | Sidebar and iTop dashboards redesigned |
| 2026-10-23 | #23 – #29 | **Multi-tenancy core** with one enforcement point and leak tests (#23); **SSO (OIDC/Entra ID), TOTP MFA, break-glass** (#24); **approvals** on Combodo's extension (#25); request forms and target dates (#26); **problems** with root-cause fields and trends (#27, #28); brand renamed to Servicedesk (#29) |
| 2026-10-27 – 10-30 | #30 – #44 | **Changes with CAB** (#30); major incidents and email to ticket (#31); iTop lifecycle rights enforced (#32); **contracts, SLAs, business hours** (#33); **data import wizard and sync sources** (#35); **team dispatch** (#36); **AI-drafted RCA** (#37); **UI redesign** in near-black and violet (#38); **ticket handling**: priority override, duplicates, worklogs, drafts (#39); change calendar, risk, PIR and knowledge workflow (#40); incidents on the full record screen (#41, #42); approvals on the main iTop (#43); **tenant admin, branding, Arabic/RTL, accessibility** (#44) |
| 2026-11-02 – 11-05 | #45 – #55 | Amazon Bedrock for the AI draft (#45); production image ships every iTop extension (#46); **auto-close** with a reminder (#47); shared table pager (#49); **AWS Terraform and CodePipeline with approval** (#50, #51); CSV separator detection (#52); fixes from production use (#53); type-to-search pickers that follow organisation and team (#54, #55) |
| 2026-11-09 – 11-16 | #56 – #62 | **Users never see the name iTop** (#56); service levels screen (#57, #58); sidebar organised by module (#59, #60); attachments visible across the ticket's organisation (#61); readable dark dropdowns (#62) |
| 2026-11-17 – 11-20 | #63 – #78 | **Licensing in seven stacked phases** — format and verifier, licence module and read-only mode, edition gating, limits and metering, licence page and EULA, operator licence desk, deployed activation (#63 – #69, merged via #70); production readiness (#71); KMS signing key (#72); key custodians (#73); interim licence agreement (#74); **multi-customer mode for production** (#76); pipeline re-release fix (#77); clearer validation errors (#78). #75 (runbook) was closed; its content shipped with #76 |
| 2026-11-23 – 11-24 | #79 – #84 | **Security pipeline**: scans, image gate, SBOMs, image signing (#79, #80); **iTop to Combodo's latest**, 10 CVEs patched, MySQL 8.4.13, PHP 8.4 (#81); **product name as a setting** (#82); **IRAOPS on Azure** (#83, #84) |
| 2026-12-01 | #85 | Agent search by full name; approver fields; iTop cron sign-in fix |

---

## Phases

```mermaid
flowchart LR
  P0["0. Foundations<br/>5-7 Oct"] --> P1["1. iTop parity<br/>to 19 Oct"]
  P1 --> P2["2. Production-ready platform<br/>20-22 Oct"]
  P2 --> P3["3. ITSM processes<br/>23-30 Oct"]
  P3 --> P4["4. Production on AWS<br/>2-16 Nov"]
  P4 --> P5["5. Licensing and<br/>multi-customer<br/>17-20 Nov"]
  P5 --> P6["6. Security and<br/>second installation<br/>23 Nov - 1 Dec"]
```

| Phase | Goal | Outcome |
|---|---|---|
| **0. Foundations** (5–7 Oct) | Decide the shape: iTop underneath, our own frontend and BFF on top | iTop vendored unmodified; datamodel extracted to JSON; both sides organised by business module with a registry each; first module (incidents) end to end, including an end-to-end API check |
| **1. iTop parity** (to 19 Oct) | Nothing a user needs should require opening iTop | Generic, schema-driven record screens for every class; iTop's navigation and dashboards rendered in our app; sign-in; the first end-user portal; password reset |
| **2. Production-ready platform** (20–22 Oct) | Make it safe and fast enough to run for real | CI on every PR; production images and deployment guide; security review with fixes (`docs/security-review.md`); volume test at 50,000 tickets with fixes (`docs/performance.md`); browser journeys; notifications; audit; saved queries; the public look |
| **3. ITSM processes** (23–30 Oct) | Cover the service-management processes customers expect | Multi-tenancy, SSO and MFA, approvals, request forms, problems with AI-drafted RCA, changes with CAB, risk, calendar and PIR, SLAs and business hours, data import, team dispatch, ticket handling, knowledge workflow, the redesign, Arabic and accessibility |
| **4. Production on AWS** (2–16 Nov) | Run it for Intertec with controlled releases | Terraform-built AWS environment; CodePipeline with a manual approval; first production release on 2026-11-03; auto-close; fixes found in production use; the name "iTop" removed from everything users see |
| **5. Licensing and multi-customer** (17–20 Nov) | Make it sellable to several customers | Signed licences with editions and limits, licence desk, KMS signing, licence agreement; production switched to multi-customer mode with licensing in warning mode |
| **6. Security and second installation** (23 Nov – 1 Dec) | Harden the supply chain; prove the product runs under another name and cloud | Source and image scans, SBOMs, signed images; iTop refreshed to the latest release; product names as runtime settings; IRAOPS on Azure UAE North with its own approval |

---

## Key decisions and why

### 1. A backend-for-frontend (the BFF) over iTop's REST API

**Decision.** The browser never talks to iTop. A Fastify + TypeScript server (`backend/`) is the only client of iTop's REST API and serves clean JSON to the frontend.

**Why.**
- iTop's REST API has quirks every screen would otherwise have to handle: it answers HTTP 200 for errors, silently requires a `comment` on writes, returns objects in three shapes, cannot sort, reports the total count only in prose, and stores datetimes without a time zone (`backend/README.md`, [What this layer is actually for](../../backend/README.md#what-this-layer-is-actually-for)).
- One place enforces the rules that matter: who may see what, customer boundaries (every iTop call passes the tenancy enforcement point, `backend/src/platform/tenancy/`), licence gating and iTop's own lifecycle rights (PR #32).
- iTop is never exposed to users: production publishes only the web app and the BFF.
- The frontend stays free of iTop concepts, so it could, in principle, sit on another system of record.

### 2. Never edit iTop

**Decision.** `iTop/` is upstream code and is never edited. A field iTop lacks becomes a small extension in `itop-extensions/` (`arcus-problem-rca`, `arcus-incident-extras`, `arcus-change-cab`, `arcus-ticket-dispatch`). Data iTop has no place for at all lives in the BFF's own database (for example `bff_documents` for change risk and PIRs, `bff_worklogs`, `bff_drafts`).

**Why.** Upgrades stay cheap and safe. When Combodo released a new iTop with security fixes, the product moved to it, with patched libraries, MySQL 8.4.13 and PHP 8.4, in one pull request (PR #81). A fork would have made that a project of its own.

### 3. Generic record screens driven by the extracted schema

**Decision.** `cmdb-schema/` extracts iTop's datamodel (146 classes), navigation and dashboards to JSON. The BFF loads it (`backend/src/schema/`) and the frontend renders list, detail, edit, history, related-records and lifecycle screens for any class (`frontend/src/features/records/`).

**Why.** iTop parity in days rather than months: every record type had a working screen from PR #2. Purpose-built screens (dashboard, portal, CAB queue, SLA dashboard, team queue…) were then added where the daily work is, and some record screens gained tabs of their own (Major incident, Root cause, CAB & plans, Impact analysis). Schema corrections are applied at load rather than by editing the output (`backend/README.md`, [Schema-driven, and schema corrections](../../backend/README.md#schema-driven-and-schema-corrections)).

### 4. Module registries: registered only once built

**Decision.** Each side has a single registry (`frontend/src/config/modules.ts`, `backend/src/config/modules.ts`). The sidebar, routes, command palette and `GET /api/meta/modules` are generated from them, and a module is listed only when it works.

**Why.** No dead links or "coming soon" screens; two people can build two modules without touching the same files; the registries are an honest statement of what the product does. The same registries later carried each module's licence feature.

### 5. Sessions in MySQL

**Decision.** Sign-in sessions live in the BFF's MySQL database (`bff_sessions`, `backend/src/platform/auth/session.mysql.ts`) when `SESSION_STORE=mysql`; an in-memory store remains for development and tests.

**Why.** Sign-ins survive a BFF restart or a release (PR #3, "persistent sign-ins"), and more than one BFF instance can serve the same users. Multi-customer mode requires it (`TENANCY=on` refuses to start without a durable store). Session ids are stored as hashes, and `last_seen` is written at most once a minute so each API call does not become a database write.

### 6. A mock API for the frontend

**Decision.** The frontend runs standalone on Mock Service Worker handlers (`frontend/src/mocks/`), and every backend endpoint gets a mock.

**Why.** Screens can be built and tested without iTop or the BFF running, and the browser journeys run in CI against the mocks (`npm run e2e`) while the same journeys run live locally (`npm run e2e:live`).

### 7. Parallel work in separate worktrees

**Decision.** Independent features were built at the same time by separate working sessions, each in its own git worktree, on its own branch (the `claude/<task>-<id>` branches visible in the PR history), with its own local ports for the BFF and frontend (the live check scripts take a port, for example `e2e:change-knowledge` on :4090).

**Why.** Parallel sessions never switch branches under each other or overwrite each other's files, and each feature lands as one reviewable PR. The 23 – 30 October phase merged 22 feature PRs this way.

### 8. CI plus a release pipeline with a human approval

**Decision.** GitHub Actions runs on every pull request; production releases go through AWS CodePipeline with a manual approval step; IRAOPS has a second, separate approval for the same build.

```mermaid
flowchart LR
  PR["Pull request"] --> CI["GitHub Actions<br/>typecheck, unit tests, build (BFF and frontend)<br/>browser journeys on mocks<br/>source scans, image build, scan and SBOM"]
  CI --> M["Merge to main"]
  M --> B["CodePipeline build<br/>tests, scans, images to ECR,<br/>SBOMs, image signing"]
  B --> A1{"Approval<br/>Intertec"}
  B --> A2{"Approval<br/>IRAOPS"}
  A1 --> D1["Deploy on AWS<br/>backup, signature check,<br/>iTop setup, health check,<br/>rollback if unhealthy"]
  A2 --> D2["Release agent on Azure<br/>pulls the approved release"]
```

**Why.** A person decides when production changes, with a backup taken first and an automatic rollback if the new release is unhealthy (`deploy/aws/README.md`, `deploy/azure/README.md`). One build serves both installations, so what was tested is what runs. The security pipeline (PR #79) adds source and image scans, an image gate, SBOMs and image signing.

### 9. Names, branding and licensing as runtime settings

**Decision.** Product and company names, the brand mark, tenancy and licensing are settings read at start-up (`PRODUCT_NAME`, `COMPANY_NAME`, `APP_NAME`, `BRAND_MARK`, `TENANCY`, `LICENSING`), not build options.

**Why.** One image runs as Intertec Servicedesk on AWS and as IRAOPS on Azure (PR #82). Licensing rolled out in stages — `off`, then `warn` for about two weeks, then `enforce` — without a code change (`docs/licensing-go-live.md`).

### 10. AI with a person in the loop

**Decision.** The AI root-cause draft (PR #37) gathers evidence in the BFF, sends it to Claude through the official SDK, and shows the draft for a person to review; saving it records in the problem's log and history that AI drafted it and who reviewed it. Amazon Bedrock was added as a provider (PR #45).

**Why.** Problem managers save time without handing over the decision. Credentials stay in the BFF, the browser never sees them, and Bedrock lets an AWS installation keep the call inside AWS. It can be switched off per installation or per customer (`RCA_AI`, `RCA_AI_DISABLED_TENANTS`). See [06-agents.md](06-agents.md).

---

## How work is done

### The flow of a change

```mermaid
sequenceDiagram
  actor Dev as Developer or working session
  participant WT as Own worktree and branch
  participant GH as GitHub PR
  participant CI as GitHub Actions
  participant Log as docs/testing/TEST_LOG.md
  participant CP as CodePipeline
  actor Ap as Approver
  Dev->>WT: Build the feature, backend first, then frontend
  Dev->>WT: Unit tests, typecheck, live checks against a local iTop
  WT->>Log: Hook appends each run, plus a dated narrative entry at the end
  Dev->>GH: Open a pull request
  GH->>CI: Typecheck, tests, build, journeys, scans
  CI-->>GH: Green
  GH->>CP: Merge to main starts the pipeline
  CP->>Ap: Email: approve this release?
  Ap->>CP: Approve
  CP-->>Dev: Deployed, health checked
```

### Conventions

| Practice | Where it is defined |
|---|---|
| Modules are folders on both sides with the same id; DTOs mirrored in `<module>.types.ts` and `types.ts` | Root `README.md` |
| Backend first (routes, service, schemas, types, registry entry, tests), then frontend (api, pages, MSW handler, registry entry) | Root `README.md`, "Adding a module" |
| No iTop concepts in the frontend; no hardcoded colours; `config/env.ts` is the only file reading environment variables | Root `README.md`, "Non-negotiables" |
| Design rules for every screen | `frontend/docs/ui-guidelines.md` |
| A local iTop 3.4 in Docker for live checks (port 8080, database `itop_prod`) | `CLAUDE.md`, `backend/README.md` |
| Every test run is recorded | `CLAUDE.md`, `.claude/hooks/record-test-run.mjs` |

### The test log

`CLAUDE.md` makes testing a documented activity:

- **Automatically**, a hook (`.claude/hooks/record-test-run.mjs`, configured in `.claude/settings.json`) appends an entry for every unit test, typecheck, build, smoke test, API check, `e2e*.mjs` script and Playwright journey run: time, branch and commit, counts and failing tests.
- **By hand**, each working session that tested something adds a dated entry with what ran, the bugs found and how they were fixed, and what was not covered — even when everything passed.

### Test layers

| Layer | Tooling | Runs |
|---|---|---|
| Backend unit tests | Node test runner with `tsx` (`backend/test/`) | Every PR |
| Frontend unit and component tests | Vitest, React Testing Library, axe-core | Every PR |
| Browser journeys | Playwright (`frontend/tests/journeys/`): staff, portal, records, pickers, MFA, bell, notifications, request forms, tenant, licence, accessibility | Every PR on mocks; locally against a live stack |
| Live API checks per module | `npm run e2e:<module>` in `backend/` (incidents, requests, problems, changes, SLA, dispatch, data import, licensing, tenancy…) | Locally against the Docker iTop |
| Smoke and API checks | `npm run smoke`, `npm run api:check` | Locally and after deploys |
| Security | Source scans, image scans and SBOMs (`security/scan-source.sh`, CI jobs) | Every PR and every pipeline build |

Details are in [13-testing-qa.md](13-testing-qa.md).

---

## Quality evidence

| Evidence | What it shows | Where |
|---|---|---|
| Security review before go-live (2026-10-21) | Every route, the auth guard, sessions and OQL building read and attacked in tests; one critical finding (percent-encoded paths bypassing the guard) and others fixed, each with a test | [`docs/security-review.md`](../security-review.md), PR #14 |
| Data-volume check (2026-10-21) | 50,000 tickets, 10,000 CIs, 2,000 people loaded; wrong answers and slow screens fixed; lists and records answer in 0.1–0.45 s, the dashboard in 1.1–2.3 s; server sizing recommended | [`docs/performance.md`](../performance.md), PR #21 |
| Accessibility | axe-core checks on shared components; a Playwright scan in dark, light and Arabic right-to-left looks | PR #44, `frontend/tests/journeys/a11y.spec.ts` |
| Tenancy leak tests | Customer boundaries tested at the single enforcement point | PR #23 |
| Multi-customer rehearsal | Production switch rehearsed locally before it was done (10/10 checks) | `docs/licensing-go-live.md`, `npm run e2e:tenancy-switch` |
| Supply-chain security | Scans, image gate, SBOMs and image signing in the pipeline | PR #79, `deploy/aws/README.md` |
| Test log | 93 dated session entries, plus automatic entries for every run | [`docs/testing/TEST_LOG.md`](../testing/TEST_LOG.md) |

---

## What's next

From the status check of 2026-11-30 and the open items in the repository:

| Item | Status |
|---|---|
| Licensing: review the warning-mode history, then switch production to `enforce` | 🗺 Planned (warning period ran from 2026-11-20 for about two weeks) |
| Microsoft Graph for mail, which Intertec IT requires | 🗺 Planned |
| Report templates (SLA, incident, problem, change, RCA, governance) | ❌ Not built |
| Customer-facing SLA dashboard; SLA per configuration item; contract dates in SLA calculations | ❌ Not built / 🟡 Partly built |
| Cloud and on-premise discovery; asset auto-classification on import; scheduled imports | ❌ Not built |
| Change approver mapping and CI-based change impact; post-facto changes | 🟡 Partly built / ❌ Not built |
| AI ticket categorisation | ❌ Not built |
| MCP server so AI assistants can use the product safely | 🗺 Planned — proposal in [11-mcp-server-proposal.md](11-mcp-server-proposal.md) |
| Refresh `frontend/docs/ui-inventory.md` and stale README sections to match the code | Documentation |

The full gap list is in [09-features.md](09-features.md#gaps).

---

## Related documents

- [01-product.md](01-product.md) — product overview and roadmap
- [02-design.md](02-design.md) — how the look evolved
- [03-architecture.md](03-architecture.md) — the architecture these decisions produced
- [08-setup.md](08-setup.md) — running it locally and in production
- [09-features.md](09-features.md) — what was built, module by module
- [10-authentication-security.md](10-authentication-security.md) — security design
- [13-testing-qa.md](13-testing-qa.md) — testing in depth
- `docs/deployment.md`, `deploy/aws/README.md`, `deploy/azure/README.md` — deployment
- [Documentation index](README.md)
