# SUP-09: Partner support model

**Status: DRAFT — needs approval by the Support lead and Product.** Targets
are built from the Support Policy (SUP-01) so that an End Customer supported
by a partner gets the **same targets** as one supported directly by
Intertec. Staffing behind Intertec's targets must be confirmed.

*Partner-facing once approved; a schedule to the partner agreement (LEG-10,
Schedule 4).* Version 0.1, 2026-12-04.

---

## 1. Who does what

| Line | Who | Does | Does not |
|---|---|---|---|
| **L1** | **Gold partner** (Certified support engineers) | Takes every ticket from the End Customer; sets severity; answers how-to and configuration questions; fixes configuration (forms, workflows, notification rules, users, teams, SLAs) with the customer's agreement; checks known issues and release notes; collects diagnostics (§4); restores service where a documented procedure exists (restart, restore, certificate, mailbox password); for deployed installations, the first checks on the server through the customer's remote access route | Change Product code; access Intertec's systems; promise fixes, dates or features |
| **L2** | **Intertec support** | Diagnoses suspected Product faults escalated by the partner; reproduces them; gives workarounds; handles complex configuration, upgrades and data issues; joins S1 calls; decides if it is a Product defect | First contact with the End Customer (unless the partner asks, or in an S1 bridge) |
| **L3** | **Intertec engineering** | Fixes Product defects (code changes, patches, security releases); root-cause analysis for Product faults | — |

**Silver and Registered partners** do not provide L1: their End Customers
raise tickets directly with Intertec under SUP-01, and the partner is copied.

## 2. Targets: what the End Customer gets, and how it is split

The End Customer's support tier (Standard or Premium, SUP-01 §2) applies
end-to-end. Hours, severity definitions and the working week are those of
SUP-01.

### 2.1 Partner (L1) to End Customer

The partner meets **the SUP-01 targets** towards the End Customer, from the
moment the End Customer raises the ticket:

| Severity | Standard: first response | Standard: updates | Premium: first response | Premium: updates |
|---|---|---|---|---|
| S1 | 2 business hours | every 4 business hours | **30 minutes, 24×7** | every hour, 24×7 |
| S2 | 4 business hours | daily | 2 hours (extended hours) | every 4 hours |
| S3 | 1 business day | every 3 business days | 4 business hours | every 2 business days |
| S4 | 2 business days | as needed | 1 business day | as needed |

A Gold partner selling Premium support must therefore run its own 24×7 S1
cover. *[Sales: a partner without 24×7 cover sells Standard only, or the
End Customer's Premium S1 line rings at Intertec: decide.]*

### 2.2 Partner escalates to Intertec (L1 → L2)

The partner escalates **no later than** the time below if the ticket is not
resolved or worked around, and **at once** if it looks like a Product defect,
a security incident or data loss:

| Severity | Escalate by (from the End Customer's ticket) |
|---|---|
| S1 | **1 hour** (Premium) / 2 business hours (Standard); a suspected security incident or data loss: **immediately** |
| S2 | 4 hours (Premium) / 1 business day (Standard) |
| S3 | 3 business days |
| S4 | Feature requests and documentation errors collected and sent weekly |

### 2.3 Intertec (L2) to partner

From a complete escalation (§4) received through the partner channel:

| Severity | Standard: first response | Standard: updates | Premium: first response | Premium: updates |
|---|---|---|---|---|
| S1 | 1 business hour | every 2 business hours | **30 minutes, 24×7** | every hour, 24×7 |
| S2 | 2 business hours | daily | 1 hour (extended hours) | every 4 hours |
| S3 | 1 business day | every 3 business days | 4 business hours | every 2 business days |
| S4 | 2 business days | as needed | 1 business day | as needed |

These are equal to or faster than SUP-01, so the partner can pass Intertec's
answer on within the End Customer's update interval. As in SUP-01 they are
response targets, not resolution times; for S1 and S2 Intertec works
continuously within the applicable hours until restored or worked around.

### 2.4 L2 → L3

Intertec's internal target: a confirmed Product defect is with engineering
within 1 business day (S1: immediately). Fixes follow the release types and
patch targets (PAT-09 §1, PAT-03).

## 3. Channel and tools

* The partner raises escalations in **Intertec's support portal** with a
  partner account, choosing the End Customer and installation. Each partner
  sees only its own End Customers' tickets.
* **S1 Premium escalations:** by phone to Intertec's S1 line, then the
  portal ticket within 15 minutes.
* The partner keeps its own ticket reference; Intertec's ticket shows it.
* Email-only escalations start the clock when an engineer picks them up
  (as SUP-01 §4).
* Remote access to a deployed End Customer's servers: Intertec engineers use
  the End Customer's route under the remote access agreement (DEP-05); the
  partner arranges the access request.

## 4. What a complete escalation contains

An escalation is complete when it has:

1. End Customer, installation (SaaS tenant, or deployed URL), release
   version, edition.
2. Severity, with the business impact (users affected, since when).
3. What happened: steps to reproduce, expected and actual result, the exact
   error message, screenshots.
4. What L1 already checked and tried, with results.
5. For deployed installations: the health check results and container
   status, and the relevant log extract (the support runbook says which
   command gives them) with personal data removed where possible.
6. Whether the End Customer allows Intertec to contact it directly.

An incomplete escalation is answered with what is missing; for S1 Intertec
starts work at once and asks for the rest in parallel.

## 5. Partner readiness

| Requirement | Detail |
|---|---|
| Certification | At least 2 Certified support engineers (Arcus administrator course plus the support course: SUP-11), re-certified on each major release within 90 days |
| Coverage | Business hours for Standard; 24×7 S1 cover for Premium |
| Environment | A non-production installation (not-for-resale licence) on the current release, to reproduce issues |
| Knowledge | Access to Intertec's knowledge base, known-issue list, release notes and security advisories (same day as direct customers) |
| Process | A ticketing tool with severity and timestamps; monthly report to Intertec (§6) |

## 6. Reporting and review

| Report | From | To | When |
|---|---|---|---|
| Tickets by End Customer and severity; targets met (L1); escalations | Partner | Intertec Support lead | Monthly |
| Escalations received; targets met (L2); open defects affecting the partner's customers | Intertec | Partner | Monthly |
| Service review: trends, repeated issues, training needs, certification status | Both | Both | Quarterly |

**Escalation between the companies** (when a target is missed or the
working relationship needs attention): partner support manager ↔ Intertec
support team lead → partner head of services ↔ Intertec Support lead →
partner executive ↔ Intertec account executive (as SUP-01 §6).

## 7. When the partner cannot provide L1

If the partner's certification lapses, it misses its targets in two months
out of three, or the agreement ends, Intertec may take over L1 for the
affected End Customers (with notice to the partner and the End Customer),
and the partner's support margin stops for those customers (LEG-10 §10.3).

## 8. Open questions

1. Premium S1 for partners without 24×7: does the End Customer call Intertec
   directly?
2. Does Intertec charge the partner per escalation above a volume, or is L2
   included in the licence price? Recommendation: included, with a review if
   escalations exceed [x] per End Customer per month.
3. Support portal: the partner account and per-partner visibility must be
   set up in Intertec's own service desk (organisation per partner,
   visibility of the End Customers' tickets). *[Support lead: confirm it can
   be configured with the multi-organisation features of the Enterprise
   edition.]*
