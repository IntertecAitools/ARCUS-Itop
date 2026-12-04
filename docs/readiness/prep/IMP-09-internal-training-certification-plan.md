# IMP-09: Internal training and certification plan (Intertec delivery and support staff)

**Status: DRAFT PLAN for the Delivery lead and the Support lead.** Version 0.1,
2026-12-04. *Internal.*

**Owner:** Delivery lead (consultants, trainers), Support lead (support
engineers). **Decisions needed:** section 1. **Action:** name the first cohort
and the lead trainer, book the dates, set up the training tenant (shared with
SUP-11), make the missing materials (section 5), run cohort 1.

This plan certifies **Intertec's own people** to implement, train and support
Arcus customers. It reuses the customer course pack
[SUP-11](../../delivery/SUP-11-training-courses.md) (administrator course A,
agent course B, train-the-trainer C) and the delivery pack in
[`docs/delivery/`](../../delivery/README.md): implementation method IMP-01, UAT
scripts IMP-05, cutover runbook IMP-06, guides DOC-02, demo scripts GTM-01.

---

## 1. Decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Who must be certified before customer work | Every consultant before leading a customer phase; every support engineer before taking tickets alone; every trainer before delivering SUP-11 courses |
| D2 | Lead trainer for cohort 1 | The person who knows the product best today (product owner or senior consultant); they certify by co-delivering cohort 1 with Engineering |
| D3 | Training environment | One **training tenant** loaded with the standard demo data (`backend/scripts/demo-data/`), trainee accounts `trainee01…12`, and a reset procedure. Needs a decision on where it runs (same open question as the GTM-01 demo tenant: shared SaaS = Cloud Ops approval; separate install = cost) |
| D4 | Certificate validity | 12 months, or until the next major release, whichever is first; renewal by a short delta module and test |
| D5 | Pass marks | Knowledge checks ≥ 80 %; practical assessments: all critical steps passed |

## 2. Roles and certification paths

| Certification | For | Courses (SUP-11 + internal modules) | Assessment | Certified when |
|---|---|---|---|---|
| **Arcus Certified Agent** (foundation, everyone) | All delivery, support, pre-sales staff | B Agent course (all modules incl. Pro: B6, B10, B11) | B knowledge check (15 q) + observed practical (one ticket start to finish) | Both passed |
| **Arcus Certified Administrator** | Consultants, L2 support, pre-sales engineers | A Administrator course (2 days) + **I1, I2** below | A knowledge checks 1 and 2 (25 q) + practical: configure a new tenant from a sample solution design in 3 hours | Both passed |
| **Arcus Certified Implementation Consultant** | Consultants who lead customer projects | Administrator cert + **I3–I6** | Run a mock implementation (below) + shadow one real project phase | Mock passed + project lead sign-off |
| **Arcus Certified Support Engineer** | L1/L2 support | Agent cert (L1) / Administrator cert (L2) + **S1–S4** | Scenario test: 6 support tickets (S1–S4) handled to SUP-01 and SUP-02 rules; one simulated S1 call | Scenario test passed + 2 weeks shadowing |
| **Arcus Certified Trainer** | Staff who deliver customer courses | Administrator cert + C Train-the-trainer + **T1** | Teach-back and co-delivery checklists (SUP-11 C) | Both checklists passed |
| **Arcus Deployed Installation** (add-on) | Consultants and L2 for customer-run installs | **D1–D3** | Install, upgrade, backup and restore a deployed instance in a lab | Lab passed |

### Internal modules (not in the customer courses)

| ID | Module | Length | Source material |
|---|---|---|---|
| I1 | Editions, licensing and SKUs: what each edition includes, licence page, limits and warnings | 1 h | LIC-16, `backend/src/platform/licensing/editions.ts`, GTM-06 |
| I2 | Data import in practice: mapping, dry runs, keys, errors, limits (2,000 rows), what cannot be imported | 2 h | A13, IMP-01 data phase |
| I3 | Implementation method: phases, deliverables, templates, change requests | 3 h | IMP-01, IMP-02/03/08 (PR #97) |
| I4 | Workshops: running discovery and solution design workshops; solution design document | 3 h | IMP-01, templates |
| I5 | UAT: preparing and running UAT with the script library | 2 h | IMP-05 workbook |
| I6 | Cutover and hypercare | 2 h | IMP-06, SUP-07 |
| S1 | Support policy and SLAs; severity rules; customer communication (EN and AR templates) | 2 h | SUP-01, SUP-02, SUP-04 (PR #97) |
| S2 | Diagnosing: logs, audit trail, sign-in audit, reproducing in a test tenant; what never to do in production | 3 h | SUP-02, `docs/operations/` |
| S3 | Security and privacy for support staff: data access rules, just-in-time access, breach reporting, MFA resets | 1.5 h | DPP-11 (PR #93), DPP-13, AI-08 |
| S4 | Incidents and on-call: S1 process, rota, runbooks, status updates, incident report | 2 h | SUP-05, `docs/operations/incident-process.md` |
| T1 | Running the training tenant: accounts, reset, tailoring | 1 h | SUP-11 C5 |
| D1 | Deployed architecture and requirements; Compose and Helm packages | 2 h | Deployed pack (PR #94), Helm chart (PR #96) |
| D2 | Install, licence activation, upgrade | 3 h lab | as D1 |
| D3 | Backup, restore and DR for customer-run installs | 2 h lab | `docs/operations/disaster-recovery.md` |

### Mock implementation (consultant assessment)

Over 2 days, with an assessor playing the customer: run a 1-hour discovery
workshop from a scripted brief; produce a short solution design; configure the
training tenant (organisations, teams, services, SLAs, assignment rules,
notifications, a request form, an approval rule); import 50 people from a CSV
with errors; run 5 UAT scripts from IMP-05; present a cutover plan. Scored
against a checklist (to make).

## 3. Schedule (cohort 1, proposed)

| Week | Content | Who |
|---|---|---|
| 1 | Agent course B (1 day) + B assessment; I1 | All staff in scope |
| 1–2 | Administrator course A (2 days) + I2 + A assessments | Consultants, L2, pre-sales |
| 2 | S1–S4 + support scenario test | Support engineers |
| 3 | I3–I6 | Consultants |
| 3 | C Train-the-trainer + T1 | Trainers |
| 4 | Mock implementation; D1–D3 labs | Consultants (and L2 for D) |
| 5–8 | Shadowing: support (2 weeks), first real project phase, co-delivered customer course | All |

About **12 training days per consultant** and **6 per support engineer**,
spread over a month.

## 4. Records

Keep for each person: courses attended, scores, practical results, assessor,
certificate date and expiry. A shared sheet is enough at first; the training
completion record also serves as evidence for ISO 27001 7.2 (competence) and
SOC 2 CC1.4 (CMP-01, CMP-08).

| Name | Role | Agent | Admin | Consultant | Support | Trainer | Deployed | Expires |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

## 5. Materials: what exists and what to make

| Item | Status | Owner |
|---|---|---|
| SUP-11 course outlines (A, B, C) | Done (draft) | — |
| Slides, trainer guide, exercise cards for A/B/C | **To make** (SUP-11 list) | Delivery |
| Knowledge checks + answer keys (A, B) | **To make** | Delivery |
| Internal modules I1–I6, S1–S4, T1, D1–D3: short slide deck each | **To make** | Delivery / Support / Cloud Ops |
| Support scenario test (6 tickets + S1 call script) | **To make** | Support lead |
| Mock implementation brief, sample CSV, scoring checklist | **To make** | Delivery lead |
| Deployed-install lab guide | **To make** from PR #94 / #96 | Cloud Ops |
| Training tenant + reset procedure | **To set up** (D3) | Cloud Ops |
| Certificate template | **To make** | Marketing |

## 6. Keeping current

After every minor release: a 30-minute "what changed" session from the release
notes (PAT-08, PR #93) for all certified staff, logged as attendance. After a
major release: delta module + 10-question check to renew certification.
