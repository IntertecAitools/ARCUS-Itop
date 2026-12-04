# <Customer> — Arcus Service Desk implementation: project charter and plan

| | |
|---|---|
| Customer | `<Customer legal name>` |
| Package | `<Essentials / Professional / Enterprise>` package (`<n>` days) |
| Hosting | `<Arcus SaaS / dedicated installation in <location>>` |
| Order reference | `<order form number and date>` |
| Version | `<0.1>` · `<date>` · `<author>` |
| Status | `<Draft / Signed>` |

*Essentials package: fill sections 1, 4, 5 and 6 only. Professional and Enterprise: all sections.*

---

## 1. Purpose and objectives

*Two or three sentences: why the customer is moving to Arcus Service Desk, and what success looks like.*

| # | Objective | How we will measure it | Target |
|---|---|---|---|
| O1 | `<e.g. all IT incidents logged in one place>` | `<share of incidents raised in Arcus vs other channels>` | `<95 % by end of hypercare>` |
| O2 | `<e.g. SLA visibility for managers>` | `<SLA dashboard in use weekly>` | `<from go-live>` |
| O3 | | | |

## 2. Scope

**In scope**

| Area | Detail |
|---|---|
| Practices going live | `<incident, request, knowledge, SLAs, CMDB, problem, change …>` |
| Organisations | `<names>` |
| Agents at go-live | `<number>`; end users: `<approx. number>` |
| Integrations | `<SSO (identity provider), mailboxes, sync sources>` |
| Data to migrate | `<people, organisations, teams, locations, CI classes, software>` |
| Languages | `<English / Arabic>` |
| Training | `<courses and numbers>` |

**Out of scope** *(be specific: this list protects both sides)*
- `<e.g. ticket history from the old tool — the old tool stays read-only for 12 months>`
- `<e.g. change management — second wave, separate order>`

**Assumptions** *(also logged in the RAID log)*
- `<e.g. the customer's IT registers the SSO application by <date>>`

## 3. Governance

| Meeting | Who | When | Output |
|---|---|---|---|
| Status meeting | Customer project lead, Arcus delivery lead | Weekly, `<day/time>` | Status report |
| Steering committee | Sponsors of both sides, both leads | Fortnightly / at each phase exit | Decisions, phase sign-off |
| Workshops | Process owners, Arcus consultant | Per the plan | Workshop notes |

**Decisions** are taken by the customer project lead within 5 business days; anything that changes scope, cost or the go-live date goes through a change request (IMP-08) and is signed by the sponsor.

## 4. Contacts and escalation

| Role | Customer | Arcus |
|---|---|---|
| Executive sponsor | `<name, email, phone>` | `<name>` |
| Project lead | | Delivery lead: `<name>` |
| Process owners | `<practice: name>` | Solution consultant: `<name>` |
| IT (identity, mail, network) | `<name>` | Integration engineer: `<name>` |
| Escalation (level 2) | `<name>` | `<name>` |

## 5. Plan and milestones

*Fill from the package (IMP-02). Dates are planned dates; keep "Actual" current in every status report.*

| # | Phase / milestone | Start | End | Owner | Exit sign-off | Actual |
|---|---|---|---|---|---|---|
| 1 | Initiate: kick-off; charter and plan signed | | | Delivery lead | Sponsor | |
| 2 | Design workshops; solution design signed | | | Consultant | Customer project lead | |
| 3 | Configure; final walkthrough accepted | | | Consultant | Process owners | |
| 4 | Integrate; integration tests passed | | | Integration eng. | Customer IT | |
| 5 | Migrate; last trial load reconciled | | | Integration eng. | Data owner | |
| 6 | Test: SIT done; UAT signed | | | Consultant / project lead | Customer project lead | |
| 7 | Train; completion report | | | Trainer | Customer project lead | |
| 8 | Go/no-go (T-2 days); go-live | | | Delivery lead | Sponsor | |
| 9 | Hypercare; hand-over to support; closure | | | Delivery lead | Sponsor | |

**Calendar constraints:** `<freeze periods, Ramadan working hours, public holidays, year-end>`

**Key dependencies:** `<e.g. SSO registration by <date>; data extract by <date>>`

## 6. Effort and commercial basis

| | Days | Basis |
|---|---|---|
| Package | `<12 / 30 / 55>` | IMP-02, fixed fee on order `<ref>` |
| Agreed change requests | `<n>` | IMP-08, CR log |
| Training courses | `<n courses>` | Order form lines |

## 7. Sign-off

| | Name | Signature | Date |
|---|---|---|---|
| Customer sponsor | | | |
| Arcus delivery lead | | | |
