# FUN-02 — Customer-facing claims that are not built (or not true as worded)

**Status:** landing page corrected in this delivery pack; comparison workbook changes proposed (not edited) · **Checked on:** 2026-12-03 against `main` at `711c578a` plus this branch

## What was checked

| Source | Where | Result |
|---|---|---|
| Landing page (public page of every installation) | `frontend/src/features/landing/pages/LandingPage.tsx` | 13 corrections, **made** (table A) |
| Competitor comparison workbook (sales) | `docs/comparison/Arcus vs Freshservice Comparison v2 2026-11-19.xlsx` | Mostly accurate and already marks planned items; 2 corrections **proposed** (table B) |
| Older comparison workbook | `docs/comparison/Arcus vs Freshservice Comparison 2026-11-19.xlsx` | Superseded by v2; propose deleting it so it is not sent by mistake |
| Delivery pack (this folder) | `docs/delivery/` | Written to claim only what is built; gaps named (table C) |
| Marketing site | `weftbase-site/` | Not checked: the repository README says it is an unrelated site |
| Decks | — | No slide decks are in the repository |
| Capability deck, slide 15 (delivery roadmap, "build-ready" wording) | Held outside the repository | **Owner to correct** and record here |
| Module count (13 vs 12) across collateral | Held outside the repository | **Owner to correct** and record here |

Each claim was checked against the code (module registry, backend modules) and `backend/README.md`.

## A. Landing page — corrected

| # | Section | Old wording | Problem | New wording |
|---|---|---|---|---|
| A1 | Integrations | "Microsoft Teams — P1 alerts straight into the on-call channel." | Not built (the comparison workbook lists Teams as planned) | Removed; replaced by "OpenID Connect — Single sign-on with any OpenID Connect provider." (built) |
| A2 | Integrations | "Slack — Route updates to the right channel." | Not built | Removed |
| A3 | Integrations | "LDAP / Active Directory — People and teams kept in sync." | No LDAP/AD people sync exists | "Sync sources — Repeated feeds from an HR or inventory tool, reconciled." (built) |
| A4 | Integrations | "REST API — Automate anything the screens can do." | The API is internal to the product; no published customer API, keys or reference | Removed; "Impact analysis — See what depends on a server before you touch it." added (built) |
| A5 | Integrations | "Monitoring alerts — Turn alerts into incidents automatically." | Not built (workbook: "Not included today") | Removed; "In-app bell" added (built) |
| A6 | Integrations heading | "Mail, identity, chat and your existing records plug in" | No chat integration | "Mail, identity and your existing records plug in" |
| A7 | Integrations | "Data import — Bring CSV and scheduled syncs in, mapped." | Import is CSV or Excel; syncs are a separate feature (A3) | "Data import — CSV or Excel, mapped, with a dry run first." |
| A8 | Solutions card | "…and escalate before a breach, not after." | There is no automatic escalation (reassignment); notification rules warn at 75 % / 100 % of a target | "…and warn the team before a breach, not after." |
| A9 | Solutions card | "Assignments, approvals, CAB decisions and root causes land in one feed" | No single activity feed exists | "Assignments, approvals and CAB decisions are recorded on the ticket and reach the people involved by email and the bell" |
| A10 | Solutions card | "SLA compliance by team and service" | The SLA dashboard breaks down by team, priority and customer, not service | "by team, priority and customer" |
| A11 | Capabilities | Major incidents: "then run a bridge when one outage hits hundreds of people" | No bridge / conference call feature | "then declare a major incident and update everyone affected at once" |
| A12 | Capabilities | SLAs "on each team's calendar and holidays" | Business hours are set per customer contract's service, not per team | "counted in each contract's business hours and holidays" |
| A13 | Editions | Enterprise lists "Single sign-on and MFA"; blurb "your own identity provider" | Single sign-on is in **Professional** (edition table, `editions.ts`); MFA is in every edition | SSO added to Professional; Enterprise now "Multi-tenancy · Data-quality audit and sync sources · Premium support included"; blurb "Many organisations on one desk, each with its own branding and administration." |
| A14 | Logo strip | Eight invented company names (Northgate, Halcyon, …) under "Built for IT teams in…" | Read as customer logos; they are made up | Replaced with sector names (Banking, Healthcare, Logistics, …) |
| A15 | Stories | First-person quotes ("Our P1s are owned in minutes…", "CAB went from an hour to fifteen minutes") attributed to job titles | Presented as customer testimonials; no customer said them | Rewritten as goals per role ("Own every P1 in minutes, not hours." — "For IT operations leads"); chip "Who it helps" |

Left as they are (true today): self-service portal, email to ticket (it creates incidents), Microsoft Entra ID sign-in, MFA, multi-tenancy, problems and root cause, changes and CAB, request forms and approvals (by role or the requester's manager), CMDB with contracts, smart dispatch (assignment rules), business-hours SLA clocks, the FAQ answers.

## B. Comparison workbook (v2) — proposed corrections, not yet made

| # | Row | Current | Problem | Proposed |
|---|---|---|---|---|
| B1 | Chatbot | "Pragyna, the Arcus chatbot." — verdict *Both* | No chatbot exists in the product code | "Not included today." — verdict *Freshservice* (or *Planned in Arcus* if Product confirms a date) |
| B2 | Hosting in the UAE | "Cloud hosting in the UAE is offered." | Our multi-tenant SaaS runs in AWS N. Virginia (us-east-1). UAE hosting exists only as a dedicated installation (as for IRAOPS on Azure UAE North) | "A dedicated cloud installation in the UAE (for example Azure UAE North), or the customer's own data centre. The shared SaaS is hosted in the United States today." |

Also worth Product's eye: row 31 says sync sources are Enterprise; the edition table puts import/export in Essentials and "audit and sync" in Enterprise — consistent, but the landing page now says the same, so keep them in step.

## C. Gaps named in the delivery pack (not claims, but customers will ask)

| Gap | Where it is named |
|---|---|
| No tool to copy a tenant's configuration from staging to production | IMP-06 section 0 |
| The import wizard does not load tickets (open tickets / history need a scripted load) | IMP-01 phase 5, IMP-06 step 14 |
| No separate staging platform for SaaS (a second tenant is used) | IMP-01 phase 1, IMP-06 |
| Arabic guides and training materials | DOC-02, SUP-11 |
| No published customer API / webhooks, Teams or Slack, monitoring alerts, scheduled email reports, chatbot, status page | GTM-01 "Do not demo or promise" |

## Decisions for Product / Marketing

1. Approve the landing page wording above (it is in this PR; revert any line you disagree with).
2. Approve B1–B2 and who edits the workbook.
3. Delete the superseded v1 comparison workbook?
4. When real customers agree, replace the sector strip and the role goals with real logos and attributed quotes.

## Sign-off

This register is the collateral review checklist (FUN-02). It is complete when
the deck rows above are corrected and the owner signs here.

| Role | Name | Date |
|---|---|---|
| Presales owner | | |
| Product owner | | |
