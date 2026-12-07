# SUP-02, SUP-05, SUP-10: Escalation matrix, L1/L2/L3 model, 24×7 Severity 1 on-call rota, staffing calculator

**Status: DRAFT TEMPLATES for the Support lead.** Version 0.1, 2026-12-04.
*Internal* (the customer-facing escalation contacts go into SUP-01 §6 once
names exist).

**Owner:** Support lead (all three), with the Cloud Ops lead (on-call for the
platform) and HR (on-call allowances, working-time rules). **Decisions needed:**
section 4. **Action:** fill in names and numbers, run the staffing calculator
with the sales forecast, agree the on-call allowance with HR, and start the
rota before the first Premium customer goes live.

Files: this page and [`SUP-10-staffing-calculator.xlsx`](SUP-10-staffing-calculator.xlsx)
(built by [`tools/build_staffing.py`](tools/build_staffing.py); edit the script,
not the workbook, then run `python docs/readiness/prep/tools/build_staffing.py`).

Everything here follows SUP-01 (tiers, severities S1–S4, response targets,
escalation levels), LEG-05 (communications, incident report within 5 business
days) and the incident process in `docs/operations/incident-process.md`.

---

## SUP-02: Escalation matrix and L1/L2/L3 model

### Support levels

| Level | Who | Does | Does not | Hands over when |
|---|---|---|---|---|
| **L1 — Service desk** | Support engineers (bilingual EN/AR) | Receive every ticket and call; confirm severity; gather details (steps, user, time, screenshots, tenant); answer how-to questions from the guides and knowledge base; known-error workarounds; account and access issues (MFA reset after identity check, SSO configuration questions); customer updates at the SUP-01 intervals | Change production data or configuration on the customer's behalf without a ticket and approval; access customer data outside the ticket | Not solved within **[30 min] (S1) / [2 h] (S2) / [1 business day] (S3)** of work, or needs logs, configuration or server access |
| **L2 — Application specialists** | Senior support engineers / implementation consultants | Reproduce in a test tenant; read application logs and audit trails; configuration faults (SLAs, rules, notifications, imports, email-to-ticket, SSO); data fixes with customer approval; restore requests (LEG-05 §2.5) with Cloud Ops; deployed-installation troubleshooting | Code changes; infrastructure changes | Fault is in the product code, the platform/infrastructure, or a security incident |
| **L3 — Engineering and Cloud Ops** | Developers (product), Cloud Ops engineers (platform) | Bug fixes and hotfix releases (PAT-01); platform incidents (server, database, CDN, backups); security incident response with the Security lead; root cause analysis | First contact with the customer (L1/L2 stay the customer's voice) | — |
| **Incident manager** (S1 only) | Support lead, or the on-call duty manager | Owns the S1 from declaration to closure: one voice to customers, status updates, decisions, incident report | Hands-on fixing | — |

**Rules**
* The ticket stays with **one owner** (L1 by default) who keeps the customer
  informed; L2/L3 work in linked tasks.
* Severity and the customer's tier set the clock (SUP-01 §4); escalation never
  stops the clock.
* Any suspected **security incident or personal data breach** goes straight to
  the Security lead and DPO (DPP-13), whatever the severity.
* Access to customer data only for the ticket, through named MFA accounts (and
  just-in-time access once enabled, DPP-11 / PR #93).

### Escalation matrix (internal timings)

Functional escalation = to a higher skill level. Hierarchical escalation =
to management, for attention and decisions. Times are from the start of the
SUP-01 clock.

| Severity | Functional: L1 → L2 | Functional: L2 → L3 | Hierarchical: team lead | Support lead / duty manager | Head of operations / management | Customer comms |
|---|---|---|---|---|---|---|
| **S1** | Immediately if not fixed in **30 min** | Immediately if platform-wide or no workaround in **1 h** | At once (informed) | At once: becomes incident manager | If not restored in **4 h** (SUP-01 §6 level 3) | Status every **1 h** (Premium) / 4 business h (Standard); outage notice to all affected admins (LEG-05 §5.1); report within 5 business days if > 4 h |
| **S2** | **2 h** | **8 h** or when a code fix is needed | If response target is at risk | If not resolved/worked-around in **1 business day** | If not resolved in **3 business days** | Per SUP-01 §4 |
| **S3** | **1 business day** | When a code fix is needed (goes into the backlog with a target release) | If target missed | Monthly review of aged S3s | — | Per SUP-01 §4 |
| **S4** | As needed | Feature requests to Product | — | — | — | Per SUP-01 §4 |

Customer-requested escalation (SUP-01 §6): level 2 team lead, level 3 Support
lead / head of operations, level 4 account executive / management. Every
customer request to escalate is acknowledged within **[1 business hour]** and
recorded on the ticket.

### Contact sheet (fill in; internal)

| Role | Name | Phone | Email | Deputy |
|---|---|---|---|---|
| Support team lead | | | | |
| Support lead (L2 owner, incident manager) | | | | |
| Engineering lead (L3 product) | | | | |
| Cloud Ops lead (L3 platform) | | | | |
| Security lead | | | | |
| Data Protection Officer | | | | |
| Head of operations | | | | |
| Account executive (per customer: in CRM) | | | | |
| AWS support case route / Azure support case route | | | | |

## SUP-05: 24×7 Severity 1 on-call rota (template)

Needed from the first **Premium** customer (24×7 S1, 30-minute response) and
for platform alerts out of hours (monitoring alarms in `deploy/aws/terraform/monitoring.tf`,
once applied).

### Roles per rota week

| Role | Covers | Must be able to | Response |
|---|---|---|---|
| **Primary on-call (support)** | S1 phone hotline and portal S1 alerts, out of business hours | Triage, confirm S1, follow runbooks, start the incident, update the customer | Acknowledge in **10 min**, first human response to the customer within **30 min** |
| **Secondary on-call (platform / L3)** | Platform alarms; called by primary for S1 | Server, database, CDN, restore, rollback (`deploy/aws/server/deploy.sh`), DR runbooks | Acknowledge in **15 min** |
| **Duty manager** | Incident manager for S1, decisions, customer executive contact | Declare major incident, approve emergency changes, call the Security lead | Acknowledge in **30 min** |

### Rota rules (proposals for HR to confirm)

* Week-long shifts, handover **Sunday 09:00 GST** (start of the working week),
  with a 15-minute handover call: open S1/S2s, planned changes, known risks.
* At least **4 people per rota line** so nobody is on call more than one week
  in four; **5–6** is healthier. Fewer than 4 is not sustainable.
* No one on primary and secondary in the same week.
* Swaps logged in the rota sheet before the shift starts.
* Rest: someone called out at night for more than [2] hours starts late next
  day. Maximum [x] call-outs a week before the deputy takes over.
* Equipment: company phone with the paging app, laptop with VPN/cloud access,
  MFA device, runbook links offline.
* Allowance: [per week on call] + [per call-out hour] — HR and Finance to set,
  following UAE labour law on working hours and overtime.
* Paging: the hotline number forwards to the primary's phone; unanswered in 10
  min → secondary; 20 min → duty manager. *[Ops: choose a paging tool.]*

The rota sheet in the staffing workbook ("Sev1 rota") fills 13 weeks
automatically from the names you type, rotating primary, secondary and duty
manager.

### What happens on an S1 (summary)

1. Primary acknowledges, confirms S1 with the customer, opens the incident.
2. Primary calls secondary (platform) and duty manager.
3. Duty manager takes incident manager role; status update to the customer
   every hour.
4. Fix, workaround or rollback; confirm with the customer.
5. Incident report within 5 business days if the outage lasted more than 4 h
   (LEG-05 §5.2); lessons learned logged.

## SUP-10: Staffing model calculator

Workbook: [`SUP-10-staffing-calculator.xlsx`](SUP-10-staffing-calculator.xlsx).

| Sheet | What it does |
|---|---|
| **Inputs** | Yellow cells: customers per edition and tier, average agents per customer, tickets to support per agent per month, severity mix, handling hours per level, productive hours, shrinkage, coverage hours, rota size, cost per FTE. All values are **placeholders** to replace with the sales forecast and real data |
| **Model** | Workload hours per level per month → FTE needed by workload; minimum FTE to keep the desk staffed in support hours (SUP-01: Sun–Thu 08:00–18:00, extended 08:00–20:00 for Premium); the larger of the two; on-call rota headcount; monthly cost |
| **Scenarios** | Same model at 1×, 2× and 4× the customer numbers, to see when the next hire is needed |
| **Sev1 rota** | 13-week rota filled from a list of names |

How the model works (so it can be checked):

* Tickets a month = Σ (customers × agents per customer × tickets per agent per
  month).
* Hours at each level = tickets × Σ over severities (share of severity × share
  that reaches the level × hours per ticket at that level).
* FTE by workload = hours ÷ (productive hours per FTE per month × (1 −
  shrinkage)).
* FTE for coverage (L1) = (staffed hours per week × people on shift) ÷
  (contract hours per week × (1 − shrinkage)).
* L1 FTE = max(workload, coverage). L2 and L3 use workload with a minimum of
  [1] each (so there is always cover for leave).
* On-call: people needed per rota line = max(rota minimum, ⌈lines × weeks
  between shifts⌉); the model only flags whether existing L2/L3 staff are
  enough.

It is a planning aid, not a queueing model (no Erlang C). For a phone-heavy
desk later, add an Erlang C sheet.

## 4. Decisions for the Support lead

| # | Decision | Notes |
|---|---|---|
| D1 | Working week: Sun–Thu or Mon–Fri (SUP-01 §2 still open) | The rota handover day follows it |
| D2 | Who staffs L1 out of hours for Premium S1: dedicated night shift, or on-call | On-call is cheaper at low volumes; the calculator shows when a night shift pays |
| D3 | Does L3 product engineering join the on-call rota, or only platform | Recommend platform on the rota, engineering by best-effort call-out at first |
| D4 | On-call allowance and call-out pay | HR + Finance |
| D5 | Paging tool and hotline number | Ops |
| D6 | Whether L1 may reset MFA and with what identity check | Security lead |
