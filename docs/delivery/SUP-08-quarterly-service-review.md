# SUP-08 — Quarterly service review (Premium support)

**Status:** draft for Support lead and Customer Success review · **Owner:** Support lead (the technical account manager runs each review) · **Audience:** sections 1–2 internal; section 3 is the customer report template

Every Premium support customer (Enterprise, or Essentials/Professional with the Premium support add-on) gets a quarterly service review, as promised in SUP-01 §2 and §8. This document is the agenda and the report pack.

> Customer-facing wording rule: the product is **Arcus Service Desk**. Never name the engine underneath.

---

## 1. How the review runs

| | |
|---|---|
| When | In the first month after each calendar quarter; booked a quarter ahead. The first review is 3 months after go-live (booked during hypercare, SUP-07) |
| Length | 60–90 minutes, on site or online |
| Language | English or Arabic, as the customer prefers (SUP-04) |
| Customer attendees | Sponsor or IT manager; service desk lead; the customer's Arcus administrator |
| Arcus attendees | Technical account manager (chairs); support team lead; account executive (commercial items only); a product manager once a year for the roadmap |
| Sent before | The report pack (section 3), **5 business days** before the meeting |
| Sent after | Minutes and the action list within **3 business days** |

**Agenda**

| Time | Item | Report section |
|---|---|---|
| 0:00 | Actions from the last review | 3.1 |
| 0:10 | Support performance: tickets, response targets, escalations | 3.2 |
| 0:25 | Service: availability, incidents, maintenance and releases (SaaS) / versions and upgrades (deployed) | 3.3 |
| 0:35 | Security: patches and advisories | 3.4 |
| 0:40 | Licence and usage: agents, limits, adoption | 3.5 |
| 0:50 | The customer's own service desk: what the figures show, configuration suggestions | 3.6 |
| 1:05 | Roadmap and the customer's requests | 3.7 |
| 1:15 | Satisfaction, feedback, actions and next date | 3.8 |

## 2. Where the figures come from (internal)

| Figure | Source | Who prepares it |
|---|---|---|
| Support tickets, severities, response times against SUP-01 §4, escalations | Our own support desk (Arcus Service Desk): saved query on the customer's organisation, exported to Excel | Support team lead |
| Response times by language | Same, split by the ticket-language field (SUP-04 §5) | Support team lead |
| Outages, incident reports | The operations incident log and incident reports (LEG-05 §5) | Cloud Operations |
| Releases and maintenance in the quarter | Release notes; maintenance notices sent (template T6, SUP-04) | Technical account manager |
| Restore tests | Restore-test records (LEG-05 §2.3) | Cloud Operations |
| Security fixes, advisories | Patch records against PAT-03 targets | Security lead |
| Agents, CIs, AI actions, storage against the licence | The customer's **Licence page** (limits used, history, signed usage report) | Technical account manager, with the customer's administrator |
| The customer's own desk: ticket volumes, SLA compliance, backlog, top categories | The customer's **dashboards and SLA dashboard**, viewed with their administrator, or exports they share | Customer's administrator, with the TAM |

**Rules**
- We report our misses as plainly as our hits: every missed response target is listed with its reason.
- The customer's own ticket data is theirs. Look at it **with** their administrator, or use exports they send. Do not open the customer's tenant for this without their agreement and the staff-access procedure.
- No availability percentage is promised today (LEG-05 §7). Report outages as a list (start, end, duration, impact), not as an uptime figure, until an availability SLA is approved.
- Roadmap items are shown only if Product has confirmed them; never with a date unless Product has given one.

---

## 3. Report pack template

# <Customer> — Arcus Service Desk quarterly service review, <Q# YYYY>

| | |
|---|---|
| Period | `<1 Jan – 31 Mar YYYY>` |
| Edition / support tier | `<Enterprise, Premium>` |
| Hosting / version | `<Arcus SaaS, current version <x.y.z>>` / `<dedicated installation, version <x.y.z>>` |
| Prepared by | `<technical account manager>` |
| Meeting | `<date, place>` |

### Summary

*Five lines at most: overall health (🟢 / 🟠 / 🔴), the one thing that went well, the one that did not, and what we propose.*

### 3.1 Actions from the last review

| # | Action | Owner | Due | Status |
|---|---|---|---|---|
| | | | | Done / Open / Dropped (why) |

### 3.2 Support performance

| Severity | Tickets opened | Closed | Open at end | First response met / total | Updates met / total | Median first response |
|---|---|---|---|---|---|---|
| S1 | | | | | | |
| S2 | | | | | | |
| S3 | | | | | | |
| S4 | | | | | | |
| **Total** | | | | | | |

- Tickets by language: English `<n>`, Arabic `<n>`; targets met: English `<%>`, Arabic `<%>`.
- Escalations: `<n>` (list each: ticket, level reached, reason, outcome).
- Missed targets: `<ticket, severity, target, actual, reason, what we changed>`.
- Top 5 ticket themes: `<theme — count — suggestion (knowledge article, training, configuration)>`.
- Trend over the last 4 quarters: `<small table or chart>`.

### 3.3 Service

**SaaS**

| Date | Start–end (GST) | Duration | Impact | Cause | Incident report |
|---|---|---|---|---|---|
| | | | | | `<sent on / not required>` |

- Planned maintenance: `<n>` windows; notice given `<n>` business days ahead each time.
- Releases: `<versions, highlights>`; release notes: `<links>`.
- Backups: daily, retained 90 days; restore test this quarter: `<date, result>`.

**Dedicated installation**

- Version running: `<x.y.z>`; supported until: `<date>` (SUP-12 / PAT-02). Recommended upgrade: `<version, by date>`.
- Customer-reported outages and our help: `<list>`.

### 3.4 Security

| Advisory / fix | Severity | Released | Target (PAT-03) | Applied (SaaS) / customer applied (deployed) |
|---|---|---|---|---|
| | | | | |

- Security incidents affecting the customer: `<none / see notice of <date>>`.

### 3.5 Licence and usage

| | Licensed | Used (peak in quarter) | % | Note |
|---|---|---|---|---|
| Named agents | | | | |
| Concurrent seats | | | | |
| Configuration items | | | | |
| AI actions a month | | | | |
| Storage (SaaS), GB | | | | |

- Licence term ends: `<date>`. Renewal conversation: `<not yet / start on <date>>`.
- Any limit above 80 %: *what it means, options (pack, clean-up). Commercial items are handled by the account executive after the meeting, not sold in it.*
- Adoption: active agents in the quarter `<n>` of `<n>`; portal users `<n>`; share of tickets raised through the portal and email `<%>`.

### 3.6 Your service desk

*From the customer's dashboards, with their administrator.*

| | Last quarter | This quarter | Comment |
|---|---|---|---|
| Incidents opened | | | |
| Requests opened | | | |
| SLA compliance (from the SLA dashboard) | | | |
| Backlog at quarter end | | | |
| Problems opened / closed | | | |
| Changes: total / failed / emergency | | | |
| Knowledge articles published | | | |

Suggestions (configuration, training, knowledge): `<list>`.

### 3.7 Roadmap and your requests

| Your request | Raised | Status (Product) |
|---|---|---|
| | | `<planned (confirmed), under review, not planned (why)>` |

Confirmed roadmap items relevant to you: `<from Product only>`.

### 3.8 Feedback and actions

- Customer satisfaction this quarter (1–5): `<score>`; comments: `<…>`.
- New actions:

| # | Action | Owner | Due |
|---|---|---|---|
| | | | |

Next review: `<date>`.
