# IMP-01 — Arcus Service Desk standard implementation method

**Status:** draft for Delivery and Product review · **Owner:** Delivery lead · **Applies to:** every new customer, SaaS or dedicated installation

This is the method we follow to take a customer from signed order to a live service desk. It has nine phases. Each phase ends with named deliverables and a sign-off, so the customer and we always agree on where the project stands.

> Customer-facing wording rule: the product is **Arcus Service Desk**. The data store behind it is "the service desk platform" or "the system of record". Do not name the underlying engine in anything the customer sees.

---

## At a glance

| # | Phase | Typical length (Professional, ~50 agents) | Exit sign-off |
|---|---|---|---|
| 1 | Initiate | 1 week | Project charter signed |
| 2 | Design workshops | 1–2 weeks | Solution design signed |
| 3 | Configure | 1–3 weeks | Configuration walkthrough accepted |
| 4 | Integrate | 1–2 weeks (parallel with 3) | Integration test passed |
| 5 | Migrate | 1–2 weeks (parallel with 3–4) | Trial load reconciled |
| 6 | Test (SIT + UAT) | 1–2 weeks | UAT sign-off |
| 7 | Train | 1 week (overlaps 6) | Training completion report |
| 8 | Go-live | 1 day–1 weekend | Go/no-go decision; go-live confirmation |
| 9 | Hypercare | 2–4 weeks | Hand-over to support |

**Typical totals:** Essentials 3–5 weeks · Professional 6–10 weeks · Enterprise (several organisations, SSO, audit) 10–16 weeks. These are planning figures, not commitments; the signed project plan from phase 1 is the commitment.

### Roles

| Role | Side | Responsibility |
|---|---|---|
| Executive sponsor | Customer | Owns the outcome, breaks ties, signs phase exits |
| Customer project lead | Customer | Day-to-day decisions, gets people to workshops, owns UAT |
| Process owners (incident, request, change…) | Customer | Decide how each practice works |
| Customer IT (identity, mail, network) | Customer | SSO app registration, mailbox, DNS, firewall |
| Delivery lead | Arcus | Plan, risks, status, phase exits |
| Solution consultant | Arcus | Workshops, design, configuration |
| Integration / data engineer | Arcus | SSO, email-to-ticket, imports and sync |
| Trainer | Arcus | Courses (SUP-11) |
| Support engineer | Arcus | Joins in phase 8, owns the customer from the end of hypercare |

RACI per deliverable: see the table at the end.

---

## 1. Initiate

**Goal:** agree what we are doing, by when, with whom, and how we decide.

Activities
- Kick-off meeting (sponsor, project lead, delivery lead).
- Confirm the order: edition, number of agents, term, add-ons (dedicated instance, BYOK, premium support), hosting (our SaaS or a dedicated installation).
- Confirm the scope: which practices go live first (for example incident + request, then change in a second wave).
- Collect contacts, the customer's calendar constraints (freeze periods, Ramadan hours, year-end) and the target go-live date.
- Provision a **staging tenant** for the customer so workshops can show the real product: on SaaS, a second, non-production tenant of the customer on the platform (there is no separate staging platform today); for a dedicated installation, its test installation (every installed licence covers a test and a standby installation).
- Agree the status rhythm: weekly status report, fortnightly steering.

Deliverables
- **Project charter** — scope, objectives, success measures, out-of-scope list.
- **Project plan** — phases, dates, milestones, owners.
- **RAID log** — risks, assumptions, issues, decisions (kept for the whole project).
- **Contact and escalation list** for both sides.
- **Staging tenant** with the customer's name and logo, ready for workshops.

Exit: charter and plan signed by the sponsor.

---

## 2. Design workshops

**Goal:** decide how the customer will use the product, practice by practice. We start from the product's standard set-up and record only the differences.

Workshops (half a day each, run in the staging tenant)

| Workshop | Decides |
|---|---|
| Organisation and people | Organisations and locations, teams, who is an agent, who approves, end-user population |
| Sign-in and access | Single sign-on (OIDC, e.g. Microsoft Entra ID) or password + MFA; break-glass accounts; staff profiles |
| Incident | Categories, priority matrix (impact × urgency), major-incident criteria, on-hold reasons, auto-close period |
| Service request | Service catalogue, request forms and their fields, approvals (who, when), target dates |
| Problem | When a problem is raised, root-cause recording, known errors |
| Change | Change types (standard / normal / emergency), CAB members and meeting rhythm, risk questions, blackout windows, post-implementation review |
| Knowledge | Article types, review and publish workflow, what the portal shows |
| Service levels | SLA targets per priority, business hours and holidays, contracts per customer organisation |
| Assignment and notifications | Assignment rules and team dispatch, which emails and bell notifications go to whom, email-to-ticket mailbox |
| Configuration items | Which CI classes are tracked, source of CI data (import file or sync source), owners |
| Reporting | Dashboards and saved queries each role needs |
| Branding and portal | Logo, colours, portal home, languages (English / Arabic, right-to-left) |

Deliverables
- **Solution design document** — one section per workshop: the decision, the reason, and anything that differs from the standard set-up.
- **Configuration workbook** — the values to load: teams, categories, SLA targets, business hours, forms, approval rules, notification list.
- **Integration specification** — identity provider, mailbox, any source systems for people or CIs.
- **Data migration plan** — what moves from the old tool (open tickets only, or history too), the mapping, and the cut-off rules.
- **Gap list** — anything requested that the product does not do, with the agreed handling (workaround, later release, out of scope). Never promise an unbuilt feature here without Product sign-off.

Exit: solution design and gap list signed.

---

## 3. Configure

**Goal:** set the product up to match the design, using the product's own administration screens only.

Activities (all in the Administration menu)
- Users and teams; staff profiles and rights.
- Request forms, service catalogue, approvals.
- Service levels, business hours, contracts.
- Assignment rules, team dispatch, auto-close.
- Change rules, change risk questions, blackout windows, CAB.
- Knowledge settings.
- Notifications and the bell.
- Branding, portal content, interface language.
- Dashboards and saved queries.
- Weekly configuration walkthrough with the process owners in the staging tenant.

Deliverables
- **Configured staging tenant**, matching the configuration workbook.
- **Configuration record** — the workbook updated with what was actually set, and the date.
- **Walkthrough notes** with any changes the process owners asked for.

Exit: process owners accept the final walkthrough.

---

## 4. Integrate

**Goal:** connect the product to the customer's identity, mail and data sources.

Typical integrations

| Integration | What the customer provides | What we do |
|---|---|---|
| Single sign-on (OIDC) | App registration, client id/secret, allowed domains | Configure sign-in, test staff and end-user sign-in, MFA policy, break-glass |
| Email-to-ticket | A shared mailbox (Microsoft 365) and the permission for it | Connect the mailbox, test new ticket and reply-to-ticket |
| Outbound mail | Sender address, SPF/DKIM approval | Configure the sender, test notifications |
| People and organisations | A file export or a sync source | Set up an import or a sync source; schedule it |
| Configuration items | Discovery or asset tool export | Same as above, per CI class |
| Your own domain (optional) | DNS record for the portal host name | Add the host name to the tenant |

Deliverables
- **Integration test report** — each integration, the test, the result, evidence (screenshot or log extract).
- **Credentials hand-over record** — who holds which secret; secrets are never sent by email or kept in documents.
- **Scheduled sync configuration** (if any) with owner and frequency.

Exit: every integration in scope passes its test.

---

## 5. Migrate

**Goal:** move the data the customer needs into the product, accurately, and prove it.

Activities
- Extract from the old tool (customer, or us with access).
- Clean and map to the product's import templates (people, organisations, teams, locations, CIs, software).
- **Trial load** into staging with the import wizard: dry run first (it shows create / update / unchanged / error per row), then the real run.
- Reconcile: counts per type, a sample of records checked field by field by the customer.
- Repeat until clean. Record the timings; they plan the cutover (IMP-06).
- Agree what happens to tickets still open in the old tool at cutover (move, or finish in the old tool).
- Note: the import wizard loads people, organisations, teams, locations, CIs and software, not tickets. Moving open tickets or ticket history needs a scripted load by Arcus engineering, scoped and priced in phase 1; most customers re-raise the few open tickets by hand and keep the old tool read-only for history.

Deliverables
- **Mapping sheet** — old field → new field, with transformation rules.
- **Trial load report(s)** — the import reports downloaded from the product, plus the reconciliation sheet.
- **Cutover data steps** with measured timings (feeds IMP-06).

Exit: last trial load reconciled and signed by the customer's data owner.

---

## 6. Test

**Goal:** prove the configured product works for the customer's people and processes.

Two levels
1. **System integration test (SIT)** — run by Arcus: every configured rule, form, SLA, notification and integration, end to end, in staging.
2. **User acceptance test (UAT)** — run by the customer's process owners and a few agents and end users, using the UAT script library (**IMP-05**), adapted to their configuration.

Rules
- Every defect goes in the defect log with severity (1 blocker – 4 cosmetic).
- Go-live needs: no open severity 1 or 2; severity 3 with an agreed workaround and date.
- Retest after each fix; the retest result goes in the log.

Deliverables
- **SIT report.**
- **Adapted UAT scripts** and the **executed UAT record** (pass / fail per step, tester, date).
- **Defect log** with the final status of each defect.
- **UAT sign-off** by the customer project lead.

Exit: UAT signed.

---

## 7. Train

**Goal:** everyone who uses the product on day one knows how to do their job in it.

Courses (**SUP-11**)
- Administrator course — for the customer's own admins.
- Agent course — for every agent, in groups of up to 12.
- Train-the-trainer — for larger customers who train their own staff.
- End users — no course; the portal guide (**DOC-02**) and a one-page quick start sent with the go-live announcement.

Deliverables
- **Training plan and schedule.**
- **Training materials** — slides, exercises in a training tenant with demo data, the agent and portal guides.
- **Attendance and completion report.**
- **Go-live communication pack** for the customer to send: announcement email, portal link, quick start.

Exit: at least 90 % of day-one agents trained; admins trained.

---

## 8. Go-live

**Goal:** switch the customer to the product with the least disruption, and a way back if needed.

Follow the **cutover runbook and go-live checklist (IMP-06)**:
- Go/no-go meeting (T-2 days) with the checklist.
- Freeze configuration in staging; promote to production (or switch the tenant to live).
- Final data load and reconciliation.
- Switch mail and sign-in to production.
- Smoke test, then open to agents, then end users.
- Rollback criteria and the decision point are agreed in advance.

Deliverables
- **Go/no-go decision record.**
- **Executed cutover runbook** (every step: who, when, result).
- **Go-live confirmation** sent to the sponsor.

---

## 9. Hypercare

**Goal:** settle the customer in, fix early issues fast, then hand over to normal support.

Activities
- Daily stand-up for the first week, then twice a week.
- Arcus floor-walker / online drop-in for agents in the first days.
- Watch: ticket volumes, SLA breaches, failed emails or syncs, sign-in problems, slow screens.
- Small configuration tuning (assignment rules, SLA targets, forms) through a short change list agreed with the customer.

Deliverables
- **Hypercare log** — issues, actions, owners.
- **Weekly hypercare report** — volumes, SLA performance, open issues.
- **Hand-over pack to support** — the final configuration record, integrations and their owners, known issues, contacts.
- **Project closure report** — objectives against outcomes, lessons learned, the second-wave backlog.
- **Customer acceptance / closure sign-off.**

Exit: no open severity 1–2 for 10 working days, and the sponsor signs closure.

---

## RACI per deliverable

R = does it · A = accountable · C = consulted · I = informed

| Deliverable | Sponsor | Cust. lead | Process owners | Cust. IT | Delivery lead | Consultant | Integration eng. | Trainer |
|---|---|---|---|---|---|---|---|---|
| Charter, plan | A | C | I | I | R | C | I | I |
| Solution design | A | R | C | C | C | R | C | I |
| Configuration | I | A | C | I | C | R | I | I |
| Integrations | I | A | I | R | C | C | R | I |
| Migration | I | A | C | C | C | C | R | I |
| UAT | I | A | R | C | C | C | C | I |
| Training | I | A | C | I | C | C | I | R |
| Go-live | A | R | C | R | R | R | R | I |
| Hypercare / closure | A | R | C | C | R | C | C | I |

## Templates still to make

The charter and plan, workshop agendas, solution design, RACI, RAID log and status report templates are now in [IMP-03](templates/README.md); the fixed packages are in [IMP-02](IMP-02-implementation-packages.md) and work outside them follows [IMP-08](IMP-08-change-requests.md). The configuration workbook template is still to make.
