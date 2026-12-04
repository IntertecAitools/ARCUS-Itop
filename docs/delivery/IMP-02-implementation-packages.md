# IMP-02 — Implementation packages: Essentials, Professional, Enterprise

**Status:** draft for Delivery, Commercial and Finance review · **Owner:** Delivery lead · **Audience:** Sales and Delivery (internal); section 2–5 can be sent to customers once approved

Three fixed-scope implementation packages, one per edition. Each package is a fixed number of Arcus person-days with a fixed list of deliverables, following the nine phases of the standard method (**IMP-01**). Anything outside the package goes through the change-request process (**IMP-08**).

> Customer-facing wording rule: the product is **Arcus Service Desk**. Do not name the engine underneath in anything the customer sees.

**Prices.** Package prices are worked out from the day rate on the quote tool's price list (**GTM-06**, `ARC-SVC-DAY`). That rate, and therefore every price below, is a **DRAFT placeholder until Finance approves it.**

---

## 1. The three packages at a glance

| | **Essentials package** | **Professional package** | **Enterprise package** |
|---|---|---|---|
| Edition it goes with | Essentials | Professional | Enterprise |
| Typical size | Up to 25 agents, one organisation | Up to 100 agents, one organisation | Up to 250 agents, up to 3 organisations |
| Practices that go live | Incident, service request, knowledge, SLAs, CMDB (basic) | Essentials + problem, change and CAB, approvals and request forms, dashboards, AI drafting | Professional + several organisations, data-quality audit, sync sources |
| Sign-in | Password + MFA | Single sign-on (OIDC) + MFA | Single sign-on (OIDC) + MFA, per organisation if needed |
| Delivery | Remote | Remote, with on-site go-live day optional | Mixed; on-site workshops and go-live |
| **Arcus effort (person-days)** | **12** | **30** | **55** (+ 8 per extra organisation over 3) |
| Elapsed time (IMP-01) | 3–5 weeks | 6–10 weeks | 10–16 weeks |
| Hypercare (SUP-07) | 2 weeks, remote | 4 weeks | 4 weeks, Premium support from day one |
| Training (priced separately on the quote) | 1 administrator course | 1 administrator course + 1 agent course per 12 agents | 1 administrator course + agent courses + 1 train-the-trainer |
| Price at the DRAFT day rate (900) | 10,800 | 27,000 | 49,500 |

The day counts are Arcus effort only. The customer's own effort (workshops, data extraction, UAT, communications) is listed in section 4 and is a condition of the fixed price.

### Choosing a package

- The package follows the **edition** on the order. A Professional customer cannot buy the Essentials package, because its practices (change, problem, SSO) would be left unconfigured.
- If the customer is larger than the typical size, add effort as a change request at order time (section 5), not by moving to a bigger package.
- A **dedicated installation** (customer's cloud or data centre) adds the installation work: **+5 days** (one production and one test installation, backup set-up, hand-over of the run book). The customer provides the servers to the published requirements.

---

## 2. What each package includes

The phase numbers are those of IMP-01. "Std" is the product's standard set-up: we configure differences from it, not everything from scratch.

### 2.1 Essentials package — 12 days

| Phase | Included | Days |
|---|---|---|
| 1 Initiate | Kick-off (remote, 2 h); project plan from the template (IMP-03); staging tenant with logo | 1.0 |
| 2 Design | 4 half-day workshops: organisation and access; incident and request; SLAs and notifications; knowledge, CMDB and portal. Short solution design (IMP-03 template) | 2.5 |
| 3 Configure | Up to 5 teams, 1 category tree, 1 priority matrix, 1 SLA set with 1 business-hours calendar, up to 5 service-catalogue items with standard request fields, standard notifications, branding | 3.0 |
| 4 Integrate | Email-to-ticket on 1 mailbox; outbound mail sender | 1.0 |
| 5 Migrate | 1 trial load + 1 final load of people, organisations, teams and locations; CIs from 1 file for up to 3 CI classes | 1.0 |
| 6 Test | SIT; UAT support using the IMP-05 scripts for incident, request and knowledge | 1.5 |
| 8 Go-live | Cutover from IMP-06 (remote), go-live confirmation | 0.5 |
| 9 Hypercare | 2 weeks, remote; 2 check-ins a week; hand-over pack | 1.0 |
| Project management | Status reports every 2 weeks, RAID log | 0.5 |
| | **Total** | **12.0** |

### 2.2 Professional package — 30 days

| Phase | Included | Days |
|---|---|---|
| 1 Initiate | Kick-off (2 h, on site or remote); project charter and plan; RAID log; staging tenant | 2.0 |
| 2 Design | Up to 10 half-day workshops (the IMP-01 list, without multi-organisation); full solution design; configuration workbook; integration specification; migration plan; gap list | 7.0 |
| 3 Configure | Up to 10 teams and assignment rules; category trees; priority matrix; up to 3 SLA sets and 2 business-hours calendars; up to 15 catalogue items, of which up to 5 with custom request forms and approval rules; change types, risk questions, CAB and blackout windows; knowledge workflow; notifications; up to 5 dashboards or saved queries; AI drafting switched on and tested; branding and portal | 7.0 |
| 4 Integrate | Single sign-on (1 identity provider, OIDC); email-to-ticket on up to 2 mailboxes; outbound mail; 1 sync source for people **or** CIs | 3.0 |
| 5 Migrate | 2 trial loads + final load of people, organisations, teams, locations, CIs (up to 8 classes) and software | 2.5 |
| 6 Test | SIT; UAT support for the six practices with the IMP-05 scripts; defect log | 3.0 |
| 7 Train | Training plan and go-live communication pack (courses priced as separate lines) | 0.5 |
| 8 Go-live | Go/no-go meeting; cutover (IMP-06); smoke test; 1 day on site optional | 1.5 |
| 9 Hypercare | 4 weeks per SUP-07, including up to 2 days of small configuration changes | 2.5 |
| Project management | Weekly status report, fortnightly steering, RAID log, closure report | 1.0 |
| | **Total** | **30.0** |

### 2.3 Enterprise package — 55 days (3 organisations)

| Phase | Included | Days |
|---|---|---|
| 1 Initiate | On-site kick-off; charter and plan; RAID log; governance (steering committee); staging tenant | 3.0 |
| 2 Design | All 12 IMP-01 workshops, plus 1 workshop per organisation for its differences; multi-organisation design (who sees what, branding per organisation, administration per organisation); audit and data-quality rules | 12.0 |
| 3 Configure | As Professional, plus per-organisation teams, SLAs and contracts, branding and email domains; up to 25 catalogue items (10 with custom forms and approvals); up to 10 dashboards or saved queries; audit rules | 13.0 |
| 4 Integrate | Single sign-on (up to 2 identity providers); email-to-ticket on up to 5 mailboxes; up to 3 sync sources | 6.0 |
| 5 Migrate | 3 trial loads + final load per organisation, all import types | 5.0 |
| 6 Test | SIT; UAT support per organisation; performance smoke test with the customer's volumes | 5.0 |
| 7 Train | Training plan; train-the-trainer co-delivery support; communication pack | 1.0 |
| 8 Go-live | Go/no-go; cutover on site; rollback rehearsal | 3.0 |
| 9 Hypercare | 4 weeks per SUP-07, including up to 4 days of small configuration changes; first quarterly service review booked (SUP-08) | 4.5 |
| Project management | Weekly status, fortnightly steering, RAID, closure report | 2.5 |
| | **Total** | **55.0** |

Each organisation over 3 adds **8 days**: 1 workshop day, 3 configuration, 1 integration (mailbox, domain), 1.5 migration, 1 UAT support, 0.5 hypercare.

---

## 3. Deliverables per package

✓ = included · — = not included (available by change request)

| Deliverable (IMP-01 / IMP-03 template) | Essentials | Professional | Enterprise |
|---|---|---|---|
| Project plan | ✓ | ✓ | ✓ |
| Project charter | — (scope in the plan) | ✓ | ✓ |
| RAID log | ✓ (light) | ✓ | ✓ |
| Workshop agendas and notes | ✓ (4) | ✓ (up to 10) | ✓ (12 + 1 per organisation) |
| Solution design document | ✓ (short form) | ✓ | ✓ |
| Configuration workbook and record | ✓ | ✓ | ✓ |
| Integration specification and test report | ✓ (mail only) | ✓ | ✓ |
| Data migration plan, mapping sheet, trial-load reports | ✓ (1 trial) | ✓ (2 trials) | ✓ (3 trials per org) |
| SIT report | ✓ | ✓ | ✓ |
| Adapted UAT scripts and executed UAT record (IMP-05) | ✓ (3 practices) | ✓ (6 practices) | ✓ (6 practices, per org) |
| Defect log | ✓ | ✓ | ✓ |
| Training plan and communication pack | — (portal guide only) | ✓ | ✓ |
| Go/no-go record and executed cutover runbook (IMP-06) | ✓ | ✓ | ✓ |
| Status reports | Fortnightly | Weekly | Weekly + steering pack |
| RACI | — (roles in the plan) | ✓ | ✓ |
| Hypercare log, weekly hypercare report | ✓ | ✓ | ✓ |
| Hand-over pack to support (SUP-07) | ✓ | ✓ | ✓ |
| Closure report | ✓ (short) | ✓ | ✓ |
| First quarterly service review (SUP-08) | — | — (if Premium support bought) | ✓ |

---

## 4. Conditions of the fixed price

The package price is fixed if these hold. If one does not, the delivery lead raises a change request (IMP-08) before doing the extra work.

**The customer provides**
- A project lead with authority to decide, available about **1 day a week** (Essentials) to **2–3 days a week** (Enterprise).
- Process owners at the workshops, and decisions within **5 business days** of each workshop.
- Data extracts in the import templates' format (or a clean CSV/Excel export) by the agreed date.
- Identity-provider app registration, mailboxes and DNS changes by its own IT, by the agreed date.
- UAT testers for the agreed days; UAT completed within **10 business days**.
- Agents released for training.

**Limits that hold the price**
- The number of workshops, teams, SLA sets, catalogue items, forms, mailboxes, sync sources, CI classes, dashboards and trial loads given in section 2.
- Configuration uses the product's own administration screens. No custom code.
- Up to **2 rounds** of comments on each document.
- The schedule is the one in the signed plan. A pause of more than **10 business days** caused by the customer is re-planned by change request.

**Not in any package** (quoted separately)
- Migrating tickets or ticket history: the import wizard does not load tickets; it needs a scripted load by Arcus engineering (IMP-01 phase 5).
- Integrations the product does not have today (for example Teams, Slack, monitoring alerts, LDAP people sync, a published API): see the "Do not demo or promise" list in GTM-01.
- Translating the customer's own content (catalogue, knowledge articles) into Arabic. The product's interface language is set up; the customer's texts are theirs.
- Training courses (separate quote lines, SUP-11).
- Work on the customer's infrastructure, identity provider or network beyond the settings named above.

---

## 5. How to quote a package

In the quick quote tool (**GTM-06**):

1. Set the edition, hosting and agents as usual.
2. Set **Implementation days** to the package days: **12**, **30** or **55** (+8 per organisation over 3; +5 for a dedicated installation).
3. Add any change requests already agreed at order time to the same cell, and list them in the order form's description.
4. Set the course lines (administrator, agent, train-the-trainer) to the package's training row in section 1.

The quote tool's default of 15 implementation days is only an example input, not a package. *[Delivery / Commercial: change the default to 30 (the Professional package) in `tools/build_quote.py` when the package days are approved, and re-check the worked example in GTM-06.]*

On the order form (LEG-03), the package is one services line: `ARC-SVC-ONB` "Onboarding and configuration — <edition> package, fixed fee". Hypercare is part of the package (open question 4 in LIC-16 answered as "included" here; Product and Finance to confirm).

---

## 6. Open points for approval

1. Day counts: Delivery to check them against the first two real projects and adjust.
2. Hypercare length for Essentials: 2 weeks here, against the 4 weeks in SUP-07. SUP-07 should say "4 weeks (2 for the Essentials package)" if approved.
3. Whether the package is sold at a fixed fee (recommended: simpler for the customer, matches this document) or as days.
4. Travel and on-site expenses: included for UAE sites, or charged at cost?
