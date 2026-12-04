# Release management, on-call scheduling and a continual improvement register (FUN-14): options

> **Status: OPTIONS PAPER, for a decision.** Readiness item FUN-14.
> Nothing here is built. Prices and effort are estimates, December 2026.

Three practices customers ask about in tenders that the service desk does
not cover yet. For each: what customers expect, what we have, three
options, and a recommendation.

## 1. Release management

**What customers expect.** Releases (a bundle of changes deployed
together) planned, approved and tracked: a release record, its changes,
its deployment window, a go/no-go, and a post-release review. ITIL 4
"release management" and "deployment management".

**What we have.** Change management with CAB, risk assessment, the change
calendar, maintenance windows and the change impact view. No object that
groups changes into a release.

| Option | What | Effort | Good | Bad |
|---|---|---|---|---|
| **A. Releases as a change type** | a "release" change whose child changes are linked to it; the CAB approves the parent; calendar shows the parent | ~1 week | reuses CAB, calendar, approvals; small | no release-specific fields (version, build, go/no-go checklist) |
| **B. A release record** (recommended) | a new record: version, planned window, linked changes, go/no-go checklist, outcome and review; status from planned to reviewed | ~3 weeks | what tenders describe; reports per release | new screens, new permissions, new tests |
| **C. Link to the customer's DevOps tool** | read releases from Azure DevOps / GitHub / Jira through the integration framework and show them against changes | ~2 weeks per tool | no double entry for teams that already release in DevOps | only for customers with such a tool; we do not own the data |

**Recommendation: B**, built on A's linking (a release groups changes). C
later, per customer demand.

## 2. On-call scheduling

**What customers expect.** Who is on call for each team, now and next;
rotas with handovers and overrides; the on-call engineer paged (SMS,
call, app) for a major incident and escalated if no one acknowledges.

**What we have.** Teams, assignment rules, the major incident process and
email notifications. No rota, no paging.

| Option | What | Effort / cost | Good | Bad |
|---|---|---|---|---|
| **A. Rota only** | weekly rotas per team, overrides, "on call now" shown on the team and used by assignment; email notification | ~2 weeks | no third party; data stays in-country | no SMS/call paging; no acknowledgement chase |
| **B. Integrate a paging service** (recommended) | send major incidents to PagerDuty or Opsgenie (webhook), show who is on call from their API | ~1–2 weeks; the customer pays the service (~USD 20–40 per user a month) | mature paging, phone apps, escalation | a second product for the customer; data leaves the region |
| **C. Build paging** | A plus SMS/voice through a provider (e.g. a UAE SMS gateway), acknowledgement and escalation | ~6 weeks plus messaging costs | one product | we run a paging service: high reliability bar, 24×7 support |

**Recommendation: A then B.** A covers most tenders ("who is on call");
B for customers who need phone paging, without us running one.

## 3. Continual improvement register

**What customers expect.** An ITIL 4 continual improvement register (CIR):
improvement ideas from anyone, assessed (value, effort), approved,
tracked to done, with the benefit measured.

**What we have.** Problem management (root cause, known errors), post
incident reviews, customer satisfaction surveys and reports. Improvement
actions live in those records' text.

| Option | What | Effort | Good | Bad |
|---|---|---|---|---|
| **A. A request type** | "Improvement idea" in the catalogue, with fields for value, effort and owner; reported as a list | ~3 days | no new code beyond a form | weak tracking; mixes with requests |
| **B. A register** (recommended) | an improvement record: source (incident, problem, review, survey, idea), value/effort score, status (proposed → approved → in progress → done → benefit checked), owner, target date, measured benefit; raised from any of those records | ~2 weeks | what auditors look for; links back to the cause | new screens and reports |
| **C. Spreadsheet template** | a CIR workbook in the delivery pack | ~1 day | free | outside the product; no links |

**Recommendation: B**, with C in the delivery pack until it ships.

## Order and cost

| | Effort | Order |
|---|---|---|
| CIR (B) | ~2 weeks | first: cheapest and most often asked for in audits |
| Release record (B) | ~3 weeks | second |
| On-call rota (A) | ~2 weeks | third; paging integration (B) when a customer needs it |

Each would ship behind a feature flag (PAT-07), off until a customer's
sandbox has tried it.
