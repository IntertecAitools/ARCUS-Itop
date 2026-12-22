# Arcus ITSM — Feature catalogue

**Audience:** management, customers, pre-sales and engineers · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **A full service desk today.** Incidents (including major incidents), service requests, problems, changes, the configuration database, knowledge articles and SLAs are all in place and in production.
- **Self-service for employees.** People raise and follow requests in a simple portal, answer approvals there, read knowledge articles and confirm when their issue is fixed.
- **Less manual work for agents.** New tickets are routed to the right team automatically; emails become tickets; resolved tickets close themselves after a reminder; duplicates are suggested; drafts are saved.
- **Control for managers.** Live SLA dashboard, recurring-problem trends, time logged per agent, overview dashboards and saved searches that can be exported to Excel or PDF.
- **Change governance.** Required plans per change type, a weighted risk score, a CAB queue and decisions, a change calendar with clash and blackout warnings, and post-implementation reviews.
- **Built for several customers.** Each customer company has its own organisations, users, branding, email domains and licence, kept strictly apart.
- **What is not there yet.** Discovery, report templates, a customer-facing SLA dashboard, AI ticket categorisation and some advanced change and SLA features — see [Gaps](#gaps).

**Status labels:** ✅ Built · 🟡 Partly built · ❌ Not built · 🗺 Planned. "Edition" is the lowest edition that includes the feature (ESS = Essentials, PRO = Professional, ENT = Enterprise; see [01-product.md](01-product.md#editions-and-licensing)).

## Contents

- [How to read the routes](#how-to-read-the-routes)
- [Incidents](#incidents)
- [Requests](#requests)
- [Problems](#problems)
- [Changes](#changes)
- [CMDB and assets](#cmdb-and-assets)
- [Knowledge](#knowledge)
- [SLA and contracts](#sla-and-contracts)
- [Self-service portal](#self-service-portal)
- [Approvals](#approvals)
- [Notifications and mail](#notifications-and-mail)
- [Import and export](#import-and-export)
- [Integrations (public API, webhooks, Teams)](#integrations-public-api-webhooks-teams)
- [Search and saved queries](#search-and-saved-queries)
- [Dashboards and reporting](#dashboards-and-reporting)
- [Administration](#administration)
- [Security and sign-in](#security-and-sign-in)
- [Licensing](#licensing)
- [Branding and tenancy](#branding-and-tenancy)
- [Gaps](#gaps)
- [Related documents](#related-documents)

---

## How to read the routes

- **Screen routes** are paths in the web app, for example `/cab`. Staff screens come from the module registry (`frontend/src/config/modules.ts`); portal and sign-in screens from `frontend/src/app/router/routes.tsx`.
- **Generic record screens** serve every iTop class: `/records/:className` (list), `/records/:className/new`, `/records/:className/:id` (detail with tabs) and `/records/:className/import`. iTop's own sidebar entries ("Assigned to me", "Open", "Search for incidents"…) open these screens with a saved view.
- **API routes** are on the BFF under `/api`. The full API is in [05-api.md](05-api.md); exhaustive behaviour is in `backend/README.md`.

```mermaid
flowchart LR
  subgraph Portal["Portal /portal"]
    PH[Home] --- PR[My requests] --- PN[New request] --- PK[Knowledge base] --- PA[Approvals] --- PP[Profile]
  end
  subgraph Staff["Staff app"]
    D["/dashboard"] --- Q["/team-queue"] --- R["/records/..."]
    R --- C["/cab, /change-calendar, /pir-due"]
    R --- S["/sla, /problem-trends, /time-logged"]
    A["Administration<br/>/users, /organisation, /notifications, ..."]
  end
  Portal -->|"/api/portal/*"| BFF[The BFF]
  Staff -->|"/api/*"| BFF
  BFF --> iTop[(iTop)]
```

---

## Incidents

Unplanned interruptions to a service. Backend: `backend/src/modules/incidents/`, `ticket-handling/`, `dispatch/`, `mail-intake/`, `auto-close/`; iTop extensions `arcus-incident-extras`, `arcus-ticket-dispatch`. Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| New incident (full form) | Every field iTop offers for an incident, with type-to-search pickers where the caller follows the organisation and the agent follows the team | Agents | ✅ Built | `/incidents/new`; `POST /api/incidents` |
| Drafts of new tickets | Save an unfinished incident or request form and finish it later | Agents | ✅ Built | Draft bar on the form; `/drafts`; `/api/me/drafts` |
| Incident record screen | Details, Major incident, Attachments, case logs, related records and History tabs; lifecycle buttons | Agents, managers | ✅ Built | `/records/Incident/:id` (`/incidents/:id` redirects there) |
| Incident lists | Assigned to me, Open, Under escalation, Reported by me, Search for incidents, plus a hand-built list with filters | Agents | ✅ Built | Incident Management in the sidebar; `/incidents` |
| Lifecycle with rights | Assign, pend, resolve, close, reopen; buttons and transitions follow the user's iTop profile rights | Agents | ✅ Built | Transition dialog; `POST /api/objects/:class/:id/stimulus` (PR #32) |
| Pending with next-action date | A reason and a date when an on-hold ticket needs attention again | Agents | ✅ Built | Pending banner; `GET /api/tickets/:class/:id/pending` |
| Major incidents | Flag an incident as major; stakeholder updates; child incidents linked and unlinked; banner on the dashboard | Agents, incident managers | ✅ Built | Major incident tab; `/api/incidents/:id/major`, `…/stakeholder-updates`, `…/children`, `GET /api/incidents/major` |
| Team dispatch | New tickets go to a team ("Dispatched"); team members see them in one queue and press **Take it** | Agents, team leads | ✅ Built | `/team-queue`; `GET /api/dispatch/queue`, `POST /api/dispatch/:type/:id/take` |
| Assignment rules | Which team a new ticket goes to, by service, subcategory, organisation and category; test a rule before saving | Administrators | ✅ Built | `/assignment-rules`; `/api/admin/assignment-rules` |
| Priority override | Change the computed priority with a mandatory reason, kept on record | Agents | ✅ Built | Ticket handling panel; `PUT /api/ticket-handling/:class/:id/priority` |
| Duplicate detection | Similar open tickets suggested while typing and on the record; link as duplicate; duplicates resolved with the original | Agents | ✅ Built | `POST /api/ticket-handling/duplicates/suggest`, `…/:class/:id/duplicate` |
| Cancel a ticket | Cancel with a reason | Agents | ✅ Built | `POST /api/ticket-handling/:class/:id/cancel` |
| Worklogs | Log time spent on a ticket | Agents | ✅ Built | Ticket handling panel; `/api/ticket-handling/:class/:id/worklogs` |
| Email to ticket | Each new email to the support mailbox becomes an incident (or a request, by setting), with its attachments; replies quoting the reference (`[I-000123]`, `[R-000123]`) are added to that ticket's log and reopen it when resolved; auto-replies, bounces and our own mail are skipped | End users (by email), agents | ✅ Built — runs in the background; status and a manual run are API-only (no screen) | `backend/src/modules/mail-intake/`; `GET /api/admin/mail-intake`, `POST …/run` |
| Auto-close | Resolved tickets close by themselves after the customer's delay, with a reminder to the caller first | Administrators set it; callers receive it | ✅ Built | `/auto-close`; `/api/admin/auto-close` |
| Attachments | Upload, list, download and delete files on any ticket; visible to every user of the ticket's organisation | Agents, end users | ✅ Built | Attachments tab; `/api/objects/:class/:id/attachments` (PR #61) |
| AI ticket categorisation | Suggest category and service for a new ticket | — | ❌ Not built | — |

## Requests

Service requests (iTop `UserRequest`). Most of the staff side uses the generic record screens; requesters use the portal. Edition: ESS (request forms and approvals: PRO).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Request lists and record screen | Assigned to me, Open, Under escalation, Initiated by me, Search; record screen with the approval card, ticket handling panel and pending banner | Agents | ✅ Built | Helpdesk in the sidebar; `/records/UserRequest/:id` |
| New request (staff) | Raise a request on someone's behalf | Agents | ✅ Built | Helpdesk → New request (`/records/UserRequest/new`) |
| Request forms | Extra questions per service or subcategory, asked when a request is raised (text, long text, number, date or choice; optionally required) | Administrators define; requesters answer | ✅ Built | `/request-forms`, `/request-forms/:scope/:id`; `GET /api/request-forms/resolve` |
| Target date for the requester | "Expected to be resolved by…", with late and resolved-within messages | End users | ✅ Built | Portal request pages (PR #26) |
| Dispatch, priority override, duplicates, worklogs, drafts, auto-close | As for incidents | Agents | ✅ Built | See [Incidents](#incidents) |
| Service catalogue | Services and subcategories offered per organisation, chosen in the portal | End users; administrators maintain it | ✅ Built | `GET /api/portal/catalog`; Service management lists |

## Problems

Root causes of incidents. Backend: `backend/src/modules/problems/`; iTop extension `arcus-problem-rca`. Edition: PRO.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Problem records | New problem, My problems, All open problems, Search | Problem managers | ✅ Built | Problem management in the sidebar; `/records/Problem/:id` |
| Root cause tab | Root cause, workaround and solution fields | Problem managers | ✅ Built | Root cause tab; `GET\|PUT /api/problems/:id/analysis` |
| Root-cause evidence and likely causes | Related incidents, changes, CIs and log entries over a look-back window (default 72 hours), with scored likely causes | Problem managers | ✅ Built | `GET /api/problems/:id/rca-evidence` |
| AI-drafted RCA | Claude drafts a root-cause analysis citing the evidence; a person reviews and edits before saving; the log and history record the model and the reviewer | Problem managers | ✅ Built (PRO, `ai` feature; Anthropic API or Amazon Bedrock; can be turned off per installation or customer) | "Draft with AI"; `POST /api/problems/:id/rca-draft`; see [06-agents.md](06-agents.md) |
| Known error from a problem | Create a known error pre-filled from the problem | Problem managers | ✅ Built | `POST /api/problems/:id/known-errors` |
| Known errors | New, list, search | Problem managers, agents | ✅ Built | Problem management in the sidebar |
| Problem trends | Incidents that keep coming back, by service, CI or category | Problem managers, team leads | ✅ Built | `/problem-trends`; `GET /api/problems/trends` |

## Changes

Planned changes to services and CIs. Backend: `backend/src/modules/changes/`; iTop extension `arcus-change-cab`. Edition: PRO.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Change records | Routine, normal and emergency changes; New change, Changes assigned to me, Open, Awaiting approval, Awaiting acceptance, Search; "My changes" | Change implementors and supervisors | ✅ Built | Change management in the sidebar; `/records/NormalChange/:id` etc. |
| Required plans per change type | Implementation, rollback and test plans; the Plan and Implement steps are refused until the plans the type requires exist | Change managers; administrators set the rules | ✅ Built | CAB & plans tab; `PUT /api/changes/:id/plans`; `/change-rules` |
| Risk questionnaire | Weighted questions per change type, score 0–100 (low, medium, high); a high-risk routine change is refused and must go to the CAB | Change implementors; administrators define questions | ✅ Built | CAB & plans tab; `GET\|PUT /api/changes/:id/risk`; `/change-risk` |
| Awaiting CAB queue | Normal and emergency changes waiting for the board | CAB members | ✅ Built | `/cab`; `GET /api/changes/cab` |
| CAB decisions | Approved, deferred or rejected, with meeting date, attendees (free text), conditions and notes; moves the change's lifecycle | CAB, change supervisors | ✅ Built | CAB & plans tab; `POST /api/changes/:id/cab-decisions` |
| Change calendar | Changes by planned dates (month, week, day), filterable by team, CI, service and organisation; clashes (same CI or service at the same time) and blackout windows flagged | Change managers, CAB | ✅ Built | `/change-calendar`; `GET /api/changes/calendar` |
| Change blackouts | Periods closed to changes | Administrators | ✅ Built | `/change-blackouts`; `/api/admin/change-blackouts` |
| Post-implementation review | Outcome, what went well or badly, incidents caused, follow-up actions; a queue of changes still due a review | Change managers | ✅ Built | `/pir-due`; `GET\|PUT /api/changes/:id/pir` |
| Change approver mapping | Approvers chosen automatically per change type or service | — | 🟡 Partly built — CAB decisions record free-text attendees; no approver rules | — |
| Change impact assessment | Impact from the CIs and services a change touches | — | 🟡 Partly built — calendar clash detection only | — |
| Post-facto changes | Record a change after it was made (retrospective) | — | ❌ Not built | — |

## CMDB and assets

Configuration items and their relationships. Backend: `backend/src/platform/objects/`, `shared/relations.service.ts`, `platform/admin/audit.*`. Edition: ESS (audit: ENT).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| CI records for every class | Servers, PCs, network devices, applications, databases, middleware, software, contacts, locations, documents, groups — list, detail, new, edit, delete with a delete plan | Configuration managers, agents | ✅ Built | Configuration management in the sidebar; `/records/:className`; `/api/objects/:class` |
| Related records | Linked records per relationship, add and remove links | Configuration managers | ✅ Built | Related tabs; `/api/objects/:class/:id/links/:attcode` |
| History | Who changed what and when | Everyone with access | ✅ Built | History tab; `GET /api/objects/:class/:id/history` |
| Impact analysis graph | What a CI depends on and what depends on it, with grouping; export as PDF or PNG | Configuration managers, change managers | ✅ Built | Impact analysis tab; `GET /api/objects/:class/:id/related` (PR #15) |
| Whole-CMDB relationship map | Browse the relationships of the entire CMDB, not one CI at a time | — | 🟡 Partly built — per-CI graph only | — |
| Data-quality audit | Audit categories, rules and domains; run them and see the failing records | Configuration managers, administrators | ✅ Built (ENT) | `/audit`, `/audit/categories/:id`, `/audit/rules/:id`; `/api/admin/audit` |
| Overview dashboards | Configuration management overview dashboard | Configuration managers | ✅ Built | Configuration management → Overview (`/dashboards/:id`) |
| Cloud and on-premise discovery | Find CIs automatically in cloud accounts and networks | — | ❌ Not built | — |
| Asset auto-classification on import | Decide a CI's class from imported data | — | ❌ Not built | — |

## Knowledge

FAQs and known errors with a publishing workflow. Backend: `backend/src/modules/knowledge/`. Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Knowledge list | Articles by state: draft, in review, published, retired; review-due flags | Authors, reviewers | ✅ Built | `/knowledge`; `GET /api/knowledge/articles` |
| Article workflow | Draft → in review → published → retired; sending back needs a comment; nobody but an administrator approves their own submission | Authors, reviewers | ✅ Built | `/knowledge/:kind/:id`; `POST /api/knowledge/articles/:kind/:id/actions` |
| Review cycle | Approving or "mark reviewed" sets the next review date (default 180 days) | Reviewers | ✅ Built | Article page |
| Reviewers | Which profiles review articles, and the review interval | Administrators | ✅ Built | `/knowledge-settings`; `/api/admin/knowledge-settings` |
| "Was this helpful?" | One vote and optional comment per person on published articles; the author sees every vote | End users, agents; authors read them | ✅ Built | Portal article page and staff article page; `…/feedback` |
| Portal knowledge base | Only published FAQs, searchable and grouped by topic | End users | ✅ Built | `/portal/help`, `/portal/help/:id` |
| FAQ categories | Topics for FAQs | Authors | ✅ Built | Problem management → FAQ categories |

## SLA and contracts

Service levels on top of Combodo's SLA and coverage-window computation extensions. Backend: `backend/src/modules/sla/`, `service-levels/`, `business-hours/`. Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| SLA dashboard | Open incidents and requests within target, at risk or breached, by team, priority and customer; drill down to tickets | Team leads, managers | ✅ Built | `/sla`; `GET /api/sla/dashboard`, `GET /api/sla/tickets` |
| Service levels | SLA targets (time to own and time to resolve per request type and priority), SLAs that group them, customer contracts and the SLA each contract service runs under; folding sections and contract search | Administrators, service managers | ✅ Built | `/service-levels`; `/api/admin/service-levels` (PRs #57, #58) |
| Business hours and holidays | Coverage windows (open hours), holidays and which window each contract's service runs in, so TTO and TTR count working time only | Administrators | ✅ Built | `/business-hours`; `/api/admin/business-hours` |
| Contract and provider records | Customer contracts, provider contracts, service families, services, subcategories, delivery models | Service managers | ✅ Built | Service management in the sidebar |
| Contract start and end dates in SLA | Contract dates limit when an SLA applies | — | 🟡 Partly built — editable, not used by SLA calculations | — |
| SLA per configuration item | Different targets per CI | — | ❌ Not built | — |
| Customer-facing SLA dashboard | SLA performance shown to the customer | — | ❌ Not built — the portal shows each request's own target date | — |

## Self-service portal

For end users of customer organisations. Frontend: `frontend/src/features/portal/`; backend: `backend/src/platform/portal/`. Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Portal home | Greeting, "Raise a request", open requests, knowledge base, approvals waiting | End users | ✅ Built | `/portal` |
| Raise a request | Choose a service and subcategory (or skip), answer the request form, title, description and urgency in plain words | End users | ✅ Built | `/portal/new`; `POST /api/portal/requests` |
| My requests | Open and closed requests and incidents raised for the user, searchable by reference or title, with target dates | End users | ✅ Built | `/portal/requests` |
| Request conversation | Read the description and solution, write to the support team, add files | End users | ✅ Built | `/portal/requests/:id`; `…/comments`, `…/attachments` |
| Confirm, rate or reopen | "Is the problem solved?" — close with a satisfaction rating and comment, or reopen saying what is still wrong | End users | ✅ Built | `…/close`, `…/reopen` |
| Cancel a request | Withdraw an open request | End users | ✅ Built | `…/cancel` |
| Approvals in the portal | Requests waiting for the user's approval; approve or reject | Approvers | ✅ Built (PRO) | `/portal/approvals`, `/portal/approvals/:id` |
| Profile | Phone and mobile; other details are kept by the organisation | End users | ✅ Built | `/portal/profile`; `/api/portal/profile` |
| Self-registration | People at an email domain a customer claims create their own portal account, proved by a mailed link | End users | ✅ Built (when `SELF_REGISTRATION=on`) | `/register`; `POST /api/auth/register` |
| Arabic and light/dark | Language picker in the header; dark by default with a light look | End users | ✅ Built | Portal header |

## Approvals

On Combodo's approval extension (approval rules per service subcategory, approval schemes with levels). Backend: `backend/src/platform/approvals/`. Edition: PRO.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| My approvals (staff) | Requests waiting for the user's decision and those they decided; sidebar badge | Approvers who are staff | ✅ Built | `/approvals`, `/approvals/:id`; `/api/me/approvals` |
| Approve or reject | Answer with an optional comment; iTop records "Approved by <name>" and moves the request on, exactly as its email link would | Approvers | ✅ Built | `POST /api/me/approvals/:id/approve`, `…/reject` |
| Approval card on the request | Levels, approvers, answers and status on the request's record screen and portal page | Agents, requesters | ✅ Built | `GET /api/approvals/requests/:id`, `GET /api/portal/requests/:id/approval` |
| Substitutes | A substitute approver sees and answers the approval | Approvers | ✅ Built | `approvals.service.ts` |
| Approval notifications | Email to approvers, a bell entry, approved and rejected emails, all linking to our screens | Approvers, requesters | ✅ Built — set up once per iTop by an operator command, no screen | `POST /api/admin/approvals/notifications`, `backend/src/cli/approvals-setup.ts` |
| Approval rules editor | Define which request types need approval and who approves: up to two levels of the requester's manager, a team's members, a team's team leads or named people; how a level is decided; a time limit with an automatic answer and a stand-in; working hours. Writes iTop's approver queries, so nobody writes OQL; parts set up in iTop by hand are kept | Administrators | ✅ Built — applies to new requests only | `/approval-rules`, `/approval-rules/:id`; `/api/admin/approvals/rules`, `/api/admin/approvals/rule-options` |

## Notifications and mail

Backend: `backend/src/platform/admin/notifications.*`, `platform/inbox/`, `platform/auth/mailer.ts`, `modules/mail-intake/`. Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Notification rules | "When X happens to a Y, email Z": on create, update, delete, entering or leaving a state, an SLA threshold, a mention or a portal update; enable and disable. Recipients: the caller, the agent, the team, the agent's or the caller's manager (Manager on their contact record), the team's team leads, or named people | Administrators | ✅ Built | `/notifications`, `/notifications/:id`; `/api/admin/notifications/rules` |
| Team leaders | Mark which members lead a team, on the Members tab of the team's record; notification rules can email them | Administrators | ✅ Built | `/records/Team/:id`; `PATCH /api/teams/:id/members/:personId` |
| "Only when…" conditions | Conditions on field values for a rule | Administrators | ✅ Built | Rule editor (PR #6) |
| Sent log | What was sent, to whom | Administrators | ✅ Built (API) | `GET /api/admin/notifications/sent` |
| The bell | In-app notifications with unread count, mark read, mark all read, each opening its record | Staff, end users | ✅ Built | Topbar and portal header; `/api/me/notifications` |
| Outbound email | Password resets, notifications and approvals by SMTP; links always point at our app | Everyone | ✅ Built | `MAIL_*` settings; `nodemailer` |
| Inbound email | Email to ticket over IMAP, with Microsoft 365 app-only sign-in (OAuth client credentials) or a mailbox password | Agents, end users | ✅ Built | `MAIL_INTAKE_*` settings |
| Microsoft Graph mail | Read and send mail through Microsoft Graph instead of IMAP and SMTP; iTop's own emails go the same way through the mail relay | Everyone | ✅ Built | `MAIL_OUTBOUND=graph`, `MAIL_INTAKE_SOURCE=graph`, `MAIL_GRAPH_*`, `MAIL_RELAY_PASSWORD` |
| Ready-made notification rules | Received, assigned, updated, resolved, SLA at 75% and missed, for incidents and requests, in English and Arabic | Administrators | ✅ Built | `/notifications` → Add ready-made rules; `POST /api/admin/baseline/notifications` |

## Import and export

Backend: `backend/src/modules/data-import/`, `platform/transfer/`, `platform/objects/`. Edition: ESS (sync sources: ENT).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Data import wizard | Load people, organisations, teams, locations, servers, PCs, network devices, applications, databases, middleware, web servers and software from Excel, CSV, LibreOffice, JSON, XML, or a table in a Word or PDF document; dates, numbers and choices are converted; map columns; choose matching keys; preview per row; run; download the report | Administrators | ✅ Built | `/data-import`; `/api/admin/data-import` |
| CSV separator detection | Guesses the separator and warns when the chosen one looks wrong | Administrators | ✅ Built | Import screens (PR #52) |
| Import into any class | iTop's bulk loader for any class, from the same kinds of file, with a dry run first | Administrators | ✅ Built | `/records/:className/import`; `POST /api/objects/:class/import` |
| Sync sources | iTop Data Synchro sources for feeds that must stay in step with another system: define, run with a file (or simulate), read the logs | Administrators | ✅ Built (ENT) | `/data-import/sync-sources`, `/data-import/sync-sources/:id` |
| Scheduled imports | Load a feed on a timetable without a person | — | ❌ Not built — sync sources run when someone uploads a file | — |
| Export | Any list or saved query, every page of it, to CSV, Excel or PDF, with a column picker | Everyone with access | ✅ Built | Export menu; `GET /api/objects/:class/export`, `GET /api/queries/:id/export` |
| Bulk actions | Select rows to edit, delete (with a delete plan) or apply a lifecycle action | Agents, administrators | ✅ Built | Record lists; `POST /api/objects/:class/bulk` |

## Integrations (public API, webhooks, Teams)

Backend: `backend/src/platform/integrations/`. Customer documentation: [docs/api/](../api/README.md). Off unless `PUBLIC_API=on` / `TEAMS=on`.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Public REST API v1 | Tickets (incidents, requests, problems, changes), contacts, organisations, CIs and knowledge: list, read, create, update, lifecycle actions; OpenAPI 3.1 document | Customers' systems | ✅ Built (FUN-17) | `/api/public/v1/*`; `GET /api/public/v1/openapi.json`; `docs/api/openapi.json` |
| API clients | OAuth 2.0 client credentials; scopes, per-client rate limits, IP allow-lists; secret shown once, rotation; tenant-bound | Administrators | 🟡 Built — API only, no screen (SEC-14) | `POST /api/public/oauth/token`; `/api/admin/integrations/clients` |
| Webhooks | Per-tenant subscriptions to ticket, contact and CI events; Standard Webhooks signatures; retries with backoff for about 31 hours; delivery log and redeliver | Administrators, customers' systems | 🟡 Built — API only, no screen; production egress not opened | `/api/admin/integrations/webhooks`, `/api/public/v1/webhooks` |
| Teams channel notifications | Events as Adaptive Cards in a Teams channel through a Workflows webhook | Administrators | ✅ Built (FUN-09) | Webhook with `format: "teams"` |
| Teams bot | Approve or reject approvals, raise a request, from a chat with the bot | Approvers, end users | 🟡 Built behind `TEAMS=on`; not registered with a live tenant; the profile button to get a link code is not built | `/api/integrations/teams/messages`; `/api/me/teams/*`; [docs/api/teams.md](../api/teams.md) |
| Deprecation policy | 12 months' notice; Deprecation and Sunset headers; 410 after sunset | Customers | ✅ Built (PAT-13) | [docs/api/deprecation-policy.md](../api/deprecation-policy.md) |

## Search and saved queries

Edition: ESS (saved queries: PRO, `analytics`).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Command palette | Ctrl/⌘ + K: jump to any built module or iTop sidebar entry by typing | Staff | ✅ Built | Topbar search button |
| List search and advanced search | Quick text search and criteria on any record list; type-to-search pickers (agents found by full name) | Staff | ✅ Built | Record lists (PR #85 for full-name search) |
| Saved queries | iTop's query phrasebook in our app: create, edit, run, export and share searches over any record type | Managers, analysts | ✅ Built | `/queries`, `/queries/:id`, `/queries/:id/run`; `/api/queries` |
| Global search inside records | Find a ticket, asset or article by reference or text from one box | — | 🟡 Partly built — the palette navigates only, although its placeholder mentions tickets | — |
| Portal search | Search my requests; search the knowledge base | End users | ✅ Built | `/portal/requests`, `/portal/help` |

## Dashboards and reporting

Edition: ESS.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Home dashboard | Total and open incidents, SLA breached and compliance with trends; major-incident banner; incident trend; breakdown by category; SLA performance; recent incidents; my assignments; request shortcuts; change calendar; knowledge articles | Agents, managers | ✅ Built | `/dashboard`; `GET /api/dashboard/overview` |
| Overview dashboards | iTop's dashboards (Welcome, Configuration, Helpdesk, Incident, Problem, Change, Service management overviews) redrawn with our components | Managers | ✅ Built | `/dashboards/:id`; `/api/dashboards/:id/dashlets/:dashletId` |
| SLA dashboard | See [SLA and contracts](#sla-and-contracts) | Managers | ✅ Built | `/sla` |
| Problem trends | See [Problems](#problems) | Problem managers | ✅ Built | `/problem-trends` |
| Time logged | Time agents logged on incidents and requests, per agent and per ticket | Team leads | ✅ Built | `/time-logged`; `GET /api/ticket-handling/worklogs/report` |
| Sidebar counts | Badges such as pending approvals | Staff | ✅ Built | `GET /api/nav/counts` |
| Report templates | Ready-made SLA, incident, problem, change, RCA and governance reports | — | ❌ Not built | — |

## Administration

Most administration pages are offered only to administrators (`adminOnly`), and the BFF refuses their APIs to anyone else.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Users | Accounts, profiles, enabled or disabled, set a password; staff accounts get the REST profile automatically | Administrators | ✅ Built | `/users`, `/users/:id`; `/api/admin/users`, `/api/admin/profiles` |
| Reset a user's MFA | Remove a user's authenticator so they enrol again | Administrators | 🟡 Partly built — API only | `DELETE /api/admin/users/:id/mfa` |
| Sign-in audit | Who signed in, how, and failures | Administrators | 🟡 Partly built — recorded and available by API; no screen | `GET /api/admin/sign-in-audit` |
| Organisation admin | Organisations, teams and members, branding, email domains, site host names (operator) | Customer administrators, operators | ✅ Built (ENT) | `/organisation`; `/api/admin/tenants/:tenant/*` |
| Rules and settings pages | Notifications, request forms, assignment rules, auto-close, change plan rules, change risk questions, change blackouts, knowledge reviewers, service levels, business hours, data import, audit | Administrators | ✅ Built | Administration pages in each module of the sidebar |
| Licence | See [Licensing](#licensing) | Administrators | ✅ Built | `/licence` |
| Modules page | All sidebar modules and what each provides | Staff | ✅ Built | `/modules` |
| Diagnostics | Problems found when the BFF loaded the extracted schema, for operators | Operators | ✅ Built (API) | `GET /api/meta/diagnostics` |

## Security and sign-in

Backend: `backend/src/platform/auth/`, `core/`. Details in [10-authentication-security.md](10-authentication-security.md).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Password sign-in | Sign in with iTop credentials checked by the BFF; sign-in limits per address and per login | Everyone | ✅ Built | `/login`; `POST /api/auth/login` |
| Forgot and reset password | Reset by a mailed link | Everyone | ✅ Built | `/forgot-password`, `/reset-password` |
| Change password | From the user menu | Everyone | ✅ Built | `POST /api/auth/password` |
| Authenticator MFA (TOTP) | Enrol with an authenticator app, recovery codes; required for staff, administrators or nobody by setting; always for break-glass | Staff, administrators | ✅ Built | MFA step at sign-in; `/api/auth/mfa/*` |
| Single sign-on (OIDC) | Microsoft Entra ID or any OpenID Connect provider, with PKCE; MFA trusted from the identity provider or asked for | Staff (PRO); end users are never locked out | ✅ Built | "Sign in with …" button; `/api/auth/sso/start`, `/api/auth/sso/callback` |
| Break-glass accounts | Emergency accounts that can always use a password and always need MFA | Operators | ✅ Built | `BREAK_GLASS_LOGINS` setting |
| Persistent sessions | Sessions survive restarts (MySQL); an idle timeout (default 60 minutes) and a maximum lifetime | Everyone | ✅ Built | `bff_sessions`; `SESSION_IDLE_MINUTES` |
| Lifecycle rights | iTop's profile rights decide which transitions a user may make | Staff | ✅ Built | PR #32 |
| Customer isolation | Every iTop call scoped to the caller's customer through one enforcement point; leak tests | Everyone | ✅ Built | `backend/src/platform/tenancy/` |
| Hardening | Guard on matched routes, no raw OQL, security headers, CORS allow-list, trusted-proxy hops | — | ✅ Built | `docs/security-review.md`, `backend/src/core/` |

## Licensing

Backend: `backend/src/platform/licensing/`; frontend: `frontend/src/features/licensing/`. In every edition (the licence desk is for platform operators).

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Licence page | Edition, validity, seats and limits used, history ("would have refused" events), install a new key, accept the terms of service, signed usage report, activation request for deployed installations | Administrators | ✅ Built | `/licence`; `/api/licence/*` |
| Licence banners | Expiring soon, grace, read-only, trial, evaluation, non-production, limit warnings at 80% and 100%, terms to accept | Staff | ✅ Built | Above every staff page |
| Edition gating | Modules, routes and record classes outside the edition answer "Not included in your edition" | Everyone | ✅ Built | `EditionGate`, `licence.guard.ts` |
| Limits and metering | Named and concurrent agent seats, CIs, AI actions, storage; 10% overage before new use pauses | — | ✅ Built | `usage.service.ts`, `usage.guard.ts` |
| Licence desk | Every licence issued; issue, re-issue, revoke, download; create a new customer with its licence | Platform operators | ✅ Built | `/licences`; `/api/platform/licences` |
| Deployed activation | Binding, activation and revocation for installations on a customer's server | Operators, customer administrators | ✅ Built | `activation.routes.ts` |
| Issuing CLI | Issue licences outside the page, signing with the KMS key | Operators | ✅ Built | `npm run licence`, `backend/scripts/issue-licence.ps1` |

## Branding and tenancy

Backend: `backend/src/platform/tenancy/`; frontend: `features/tenant-admin/`, `features/branding/`. Multiple customers: ENT.

| Feature | What it does | Who uses it | Status | Where |
|---|---|---|---|---|
| Multi-customer mode | Several customer companies (tenants) on one platform, each with its organisations, users and licence | Operators | ✅ Built (`TENANCY=on`; on in production since 2026-11-20) | Operator CLI `npm run tenants` (`backend/src/cli/tenants.ts`); `/api/admin/tenants` |
| Per-customer branding | Product name, accent colour (made contrast-safe automatically), logo and favicon | Customer administrators | ✅ Built | `/organisation` → Branding; `GET /api/branding` |
| Email domains | Map email domains to organisations, used by self-registration and by email to ticket for unknown senders; public mail providers refused | Customer administrators | ✅ Built | `/organisation` → Domains |
| Site host names | Each customer's own web address resolves to its tenant | Operators | ✅ Built | `PUT /api/admin/tenants/:tenant/hostnames` |
| Installation names | Product, company and public names and the brand mark as runtime settings (Intertec Servicedesk, IRAOPS) | Operators | ✅ Built | `APP_NAME`, `PRODUCT_NAME`, `COMPANY_NAME`, `PUBLIC_NAME`, `BRAND_MARK` |
| Arabic and right-to-left | Arabic translation of the shell, sign-in, portal, dashboard and Organisation admin; layout mirrors | Everyone | 🟡 Partly built — other staff screens are English | Language picker; `PUT /api/auth/language` |
| Light and dark themes | Both designed; per-user preference | Everyone | ✅ Built | Theme toggle |

---

## Gaps

Everything that is not fully built, from the status check of 2026-11-30 and this review of the code.

| Area | Gap | Status | Notes |
|---|---|---|---|
| CMDB | Cloud and on-premise discovery | ❌ Not built | |
| CMDB | Asset auto-classification on import | ❌ Not built | |
| CMDB | Whole-CMDB relationship map | 🟡 Partly built | Impact graph per CI exists |
| Import | Scheduled imports | ❌ Not built | Sync sources run on upload |
| SLA | SLA per configuration item | ❌ Not built | |
| SLA | Customer-facing SLA dashboard | ❌ Not built | Portal shows per-request target dates |
| SLA | Contract start and end dates used by SLA | 🟡 Partly built | Dates are editable only |
| Reporting | Report templates: SLA, incident, problem, change, RCA, governance | ❌ Not built | Exports and saved queries exist |
| Changes | Post-facto changes | ❌ Not built | |
| Changes | Approver mapping per type or service | 🟡 Partly built | CAB decisions with free-text attendees |
| Changes | Impact assessment from CIs and services | 🟡 Partly built | Calendar clash detection only |
| AI | AI ticket categorisation | ❌ Not built | AI RCA draft exists |
| Mail | Microsoft Graph | ✅ Built | not yet switched on in production |
| Search | Global record search | 🟡 Partly built | Palette navigates only |
| Administration | Sign-in audit screen | 🟡 Partly built | API only |
| Administration | MFA reset from the Users screen | 🟡 Partly built | API only |
| Administration | Email-to-ticket status screen | 🟡 Partly built | API only |
| Languages | Arabic for every staff screen | 🟡 Partly built | Shell, sign-in, portal, dashboard, Organisation admin |
| Design | Help button destination | 🟡 Partly built | Button present, no target |
| AI assistants | MCP server | 🗺 Planned | Proposal: [11-mcp-server-proposal.md](11-mcp-server-proposal.md) |

---

## Related documents

- [01-product.md](01-product.md) — product overview, editions and roadmap
- [02-design.md](02-design.md) — screens and user flows
- [03-architecture.md](03-architecture.md) — how the modules are built
- [05-api.md](05-api.md) — every API route
- [06-agents.md](06-agents.md) — the AI root-cause draft in detail
- [10-authentication-security.md](10-authentication-security.md) — sign-in, MFA, SSO and isolation
- [12-integrations.md](12-integrations.md) — mail, identity provider and AI integrations
- `backend/README.md` — exhaustive behaviour per module, for example [Changes](../../backend/README.md#changes), [SLA dashboard](../../backend/README.md#sla-dashboard), [Data import and sync](../../backend/README.md#data-import-and-sync)
- [Documentation index](README.md)
