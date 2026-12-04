# DEP-06: Monthly customer health report — template

**Status: DRAFT — needs approval by the Operations lead.** Sent every month
to managed operations customers (DEP-03), within **5 working days** of month
end. Copy this file per customer and month; fill every `<…>`.

*Customer-facing.* Version 0.1, 2026-12-04.

> Where each figure comes from is in *[square brackets]* for the engineer
> preparing the report. Remove those notes before sending.

---

# Arcus Service Desk — health report, `<Month YYYY>`

**Customer:** `<name>` **Installation:** `<production URL>` **Tier:** `<Small/Medium/Large>` **Service:** `<Managed Standard / Premium>`

**Prepared by:** `<engineer>` **Reviewed by:** `<operations lead>` **Date:** `<date>`

## 1. Summary

| Area | Status | Comment |
|---|---|---|
| Availability | 🟢 / 🟠 / 🔴 | `<one line>` |
| Backups and restore | 🟢 / 🟠 / 🔴 | |
| Patching and versions | 🟢 / 🟠 / 🔴 | |
| Capacity | 🟢 / 🟠 / 🔴 | |
| Security | 🟢 / 🟠 / 🔴 | |
| Support | 🟢 / 🟠 / 🔴 | |
| Licence | 🟢 / 🟠 / 🔴 | |

**Overall:** 🟢 / 🟠 / 🔴. `<Two or three sentences: what went well, what needs the customer's attention.>`

Status rules: 🟢 everything within target; 🟠 one target missed or a risk
that needs action within 3 months; 🔴 a target missed with business impact,
or a risk that needs action this month.

## 2. Availability and performance

| Measure | This month | Last month | Target |
|---|---:|---:|---|
| Service available (external check of the sign-in page, every minute) | `<99.x %>` | | *[no contractual target: LEG-05 §7]* |
| Unplanned downtime (minutes) | | | |
| Planned downtime (minutes, in the window) | | | |
| Agent screens, p95 load time | `<s>` | | < 2 s *[docs/performance-targets.md]* |
| Errors (HTTP 5xx) as a share of requests | | | < 0.1 % |

*[Availability from our monitoring tool's uptime check; p95 and error rate
from the web server's access logs or the monitoring agent.]*

**Incidents this month**

| Date | Duration | What happened | Cause | Action taken | Follow-up |
|---|---|---|---|---|---|
| | | | | | |

## 3. Backups and restore

| Measure | Result |
|---|---|
| Daily backups successful | `<n>` of `<days in month>` |
| Off-server copies successful | `<n>` of `<days>` |
| Immutable copy retention checked | `<date>`, `<n>` days *[F3 in DEP-01]* |
| Latest restore test | `<date>`, to `<non-production>`; data as of `<timestamp>`; took `<minutes>`; result `<pass / fail>` |
| Database size (compressed backup) | `<GB>` (last month `<GB>`) |

*[Backup result: the backup container's log and the dated folders in
`BACKUP_DIR`; off-server copy: the customer's backup tool report.]*

## 4. Patching and versions

| Component | Installed | Latest available | Status |
|---|---|---|---|
| Arcus Service Desk release | `<version, date>` | `<version, date>` | Current / `<n>` releases behind |
| Security releases outstanding | `<none / list>` | | Within target? *[PAT-03 §3]* |
| Operating system (each server) | `<OS, last patched date>` | | *[Customer or Intertec, per PAT-11]* |
| Docker Engine / Compose | `<versions>` | | |
| Database (if the customer's own) | `<version>` | | |

**Changes made this month**

| Change ref. | Date | What | Result |
|---|---|---|---|
| | | | |

**Planned for next month:** `<release, window date, change ref.>`

## 5. Capacity

| Resource | Peak this month | Average | Limit | Trend (3 months) | Months to 80 % |
|---|---:|---:|---:|---|---:|
| CPU, application server | | | 100 % | ↑ / → / ↓ | |
| Memory, application server | | | `<GB>` | | |
| Disk, data volume | | | `<GB>` | | |
| Disk, backup volume | | | `<GB>` | | |
| CPU / memory, database server (if separate) | | | | | |
| Attachments stored | `<GB>` | | | | |

**Licence use** *[Licence page in the administration area, or
`GET /api/licence`: usage]*

| Entitlement | Used | Licensed | % |
|---|---:|---:|---:|
| Named agents | | | |
| Concurrent agent sessions (peak) | | | |
| Configuration items | | | |
| AI actions this month | | | |

**Ticket volume:** `<new tickets>` this month (`<incidents>` incidents,
`<requests>` requests); `<open at month end>` open. *[From the reports
screen.]*

**Tuning done:** `<none / what and why>`

## 6. Security

| Measure | This month |
|---|---|
| Administrator accounts (count; changes) | `<n>`; `<added / removed>` |
| Break-glass sign-ins | `<n>` (each one explained below) |
| Failed sign-ins (total; top account) | |
| Accounts locked | |
| Security advisories that apply to this installation | `<list or none>` |
| Remote access sessions by Intertec (count; all with a ticket reference?) | `<n>`; yes / no |
| Certificate expiry (service host name) | `<date>` |

## 7. Support

| Severity | Opened | Closed | Response target met |
|---|---:|---:|---:|
| S1 | | | |
| S2 | | | |
| S3 | | | |
| S4 | | | |

Open tickets with Intertec at month end: `<list: ref., severity, age, next step>`

## 8. Coming up

| Date | What | Action needed from the customer |
|---|---|---|
| `<date>` | Licence / maintenance renewal (`<90/60/30>` days) | Purchase order |
| `<date>` | Certificate renewal | Customer's PKI team |
| `<date>` | DR drill (DEP-08) | Book the window and people |
| `<date>` | Quarterly service review (Premium) | |

## 9. Actions

| # | Action | Owner (customer / Intertec) | Due | Status |
|---|---|---|---|---|
| 1 | | | | Open / Done |

---

*Arcus Service Desk managed operations. Questions about this report: `<operations contact>`.*
