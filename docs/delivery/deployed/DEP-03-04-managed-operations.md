# DEP-03 / DEP-04: Managed operations for deployed installations — scope and pricing model

**Status: DRAFT — needs approval by the Operations lead, Product and Finance.**
All prices are placeholders (`TBD`). Effort figures are Intertec's estimates
and must be checked against the first two customers' actual time.

*§1–3 are customer-facing once approved (service description, a schedule to
the Order Form). §4–5 are internal (Finance and Sales).* Version 0.1,
2026-12-04.

---

## 1. What managed operations is

A deployed customer runs Arcus Service Desk on their own infrastructure. By
default the customer operates it themselves, using our documentation and
support (Support Policy SUP-01; Service Commitments Schedule LEG-05 §6).

With **managed operations**, Intertec's operations team looks after the
running installation for the customer, remotely, through the customer's own
remote access route (DEP-05). The customer still owns and runs the
infrastructure underneath (hardware, hypervisor, network, storage, and by
default the operating system: see the patching matrix, PAT-11).

Two service levels:

| | **Managed Standard** | **Managed Premium** |
|---|---|---|
| Monitoring and alert response | Business hours (Sunday–Thursday 08:00–18:00 GST) | **24×7 for critical alerts**; business hours for the rest |
| Support tier included | Standard (SUP-01) | Premium (SUP-01) |
| Health report | Monthly (DEP-06) | Monthly, plus a quarterly service review meeting |
| DR drill | Once a year | Twice a year |
| Restore test | Quarterly | Monthly |
| OS patching by Intertec | Optional add-on | Included if the customer chooses (PAT-11 model B) |

*[Working week: SUP-01 proposes Sunday–Thursday; the maintenance-window
policy (`docs/operations/maintenance-windows.md`) uses Monday–Friday. Product
must settle one before either is published.]*

## 2. Scope: what Intertec does

| Area | What Intertec does | How often | Output |
|---|---|---|---|
| **Monitoring** | Watches the service's health checks (the application, its connection to the engine, the web server, the database), the server's CPU, memory and disk, certificate expiry, the email-to-ticket mailbox, background jobs, and the daily backup result. Responds to alerts within the service level hours. | Continuous | Alerts handled as tickets; monthly figures in DEP-06 |
| **Backup checks** | Confirms every day that the backup ran and was copied off the server; checks the immutable copy's retention; **test-restores** a recent backup to the non-production server and records the time taken and the data date. | Daily check; restore quarterly (Standard) or monthly (Premium) | Backup log; restore test record |
| **Application patching** | Applies Arcus releases (security, minor and major) through the customer's change process, in the customer's window, first on non-production then on production (PAT-09). Security releases within the patch targets (PAT-03 §6). | Each release | Change records; release notes |
| **OS and container runtime patching** | Only when agreed (PAT-11 model B): applies the operating system and Docker updates in the window. | Monthly | Patch report |
| **Performance tuning** | Reviews response times and database statistics; tunes the database memory, connection limits and slow queries; archives old data within the agreed retention. | Quarterly, and on a performance incident | Tuning notes in DEP-06 |
| **Capacity reviews** | Trends database and attachment growth, CPU, memory, disk, and licence use (agents, configuration items, AI actions) against the tier and the licence. Recommends changes 3 months before a limit is reached. | Quarterly | Capacity section in DEP-06 |
| **DR drills** | Runs the DR procedure for the option chosen (DEP-08) with the customer's team: restore or fail over, check, return. Measures the recovery point and recovery time actually achieved. | Yearly (Standard), twice a year (Premium) | Drill report with RPO/RTO achieved and actions |
| **Licence renewals** | Tracks the licence end date (subscription) or maintenance end date (perpetual), the non-production and standby licences; reminds the customer and Intertec's account manager 90, 60 and 30 days before; installs the renewed licence. | Continuous | Renewal reminders; licence installed |
| **Security housekeeping** | Reviews administrator accounts and break-glass use, failed sign-in trends, and the security advisories that apply; rotates the service account and application secrets yearly. | Monthly / yearly | Security section in DEP-06 |
| **Health report** | Monthly customer health report (DEP-06). | Monthly | Report |

## 3. What is not included

* The customer's infrastructure: hardware, hypervisor, storage, network,
  firewalls, load balancer, DNS, certificates (Intertec monitors their expiry
  and reminds), backup storage and the immutable copy's platform.
* Operating system patching, unless chosen (PAT-11).
* Configuration changes to the service desk (new forms, workflows, reports),
  data migration, integrations and training: professional services, quoted
  separately.
* The on-premises AI server's hardware and drivers (DEP-10), unless agreed.
* Problems caused by changes the customer makes without telling Intertec.

**Customer responsibilities:** keep remote access working (DEP-05); approve
changes in the agreed lead time; keep the non-production server; tell
Intertec about infrastructure changes 5 working days ahead; provide the
backup storage and keep its retention settings.

## 4. Pricing model (internal)

**One monthly fee per installation**, set by size tier and service level,
plus add-ons. Billed annually in advance, with the licence or maintenance.
A minimum term of 12 months.

### 4.1 Effort basis (hours per month, per production installation)

Intertec's estimate of the steady-state effort. Non-production is included.
Onboarding effort (first month) is a one-off fee, §4.3.

| Activity | Small | Medium | Large |
|---|---:|---:|---:|
| Monitoring and alert handling | 4 | 6 | 10 |
| Daily backup checks | 2 | 2 | 3 |
| Restore test (quarterly ÷ 3; Premium monthly in brackets) | 1 (3) | 1.5 (4) | 2 (6) |
| Application patching (about one release a month, two environments) | 4 | 5 | 8 |
| Tuning (quarterly ÷ 3) | 1 | 2 | 3 |
| Capacity review (quarterly ÷ 3) | 0.5 | 1 | 1.5 |
| DR drill (yearly ÷ 12; Premium twice a year in brackets) | 1 (2) | 1.5 (3) | 2 (4) |
| Licence and security housekeeping | 1 | 1 | 2 |
| Health report | 2 | 2 | 3 |
| **Total, Managed Standard** | **16.5** | **22** | **34.5** |
| **Total, Managed Premium** (before 24×7 on-call) | **19.5** | **26** | **40.5** |

Premium adds a **24×7 on-call share** per customer, which is a cost per
installation rather than hours worked: `on-call pool cost ÷ number of Premium
installations`, with a floor price so the first customers carry a fair share.

### 4.2 Price formula

```
monthly fee = (hours × blended hourly cost × (1 + margin)) + on-call share (Premium) + tools share
```

| Input | Value | Owner |
|---|---|---|
| Blended hourly cost (operations engineer, with overhead) | TBD (AED / hour) | Finance |
| Target margin | TBD % | Finance |
| On-call pool cost per month | TBD | Operations lead, Finance |
| Tools share (monitoring, remote session recording on our side, ticketing) per installation | TBD | Operations lead |

### 4.3 Price sheet (placeholders)

| SKU *(proposed)* | Description | Small | Medium | Large | Unit |
|---|---|---|---|---|---|
| `ARC-MO-STD-S/M/L` | Managed Standard | TBD | TBD | TBD | per installation / month, billed yearly |
| `ARC-MO-PRM-S/M/L` | Managed Premium (includes Premium support: do not sell `ARC-AO-PSUP` with it) | TBD | TBD | TBD | per installation / month, billed yearly |
| `ARC-MO-ONB` | Managed operations onboarding: monitoring set-up, runbooks, first restore test, access set-up | TBD | TBD | TBD | one-off |
| `ARC-MO-OS` | OS and container runtime patching by Intertec (Standard; included in Premium when chosen) | TBD | TBD | TBD | per server / month |
| `ARC-MO-DR` | DR operations for the chosen DR option (DEP-08): standby monitoring and drills | see DEP-08 | | | per installation / month |
| `ARC-MO-AI` | On-premises AI server operations (model updates, monitoring) (DEP-10) | TBD | TBD | TBD | per AI server / month |
| `ARC-MO-NP` | Each additional non-production installation | TBD | TBD | TBD | per installation / month |

*[Finance: also decide (1) whether managed operations is discounted on
multi-year terms; (2) an annual price increase clause; (3) whether partners
can resell it (see `docs/partners/`), and at what discount.]*

### 4.4 Rules for Sales

1. Managed operations requires a non-production installation and the remote
   access set-up in DEP-05. No exceptions.
2. Quote the tier the **infrastructure** is sized for (DEP-01 §1), not the
   number of agents bought, if they differ.
3. Large tier: do not quote until the Large tier has passed its load test and
   two-application-server support exists (README "Findings" 1, 5).
4. Managed Premium already includes Premium support. Remove `ARC-AO-PSUP`
   from the order.

## 5. Open questions

1. Who in Operations does this today, and the on-call rota for 24×7: is there
   one?
2. Our side's tools: monitoring platform for customer sites (agent or
   pull?), and how alerts reach the on-call engineer.
3. Is OS patching something we want to offer at all (liability for a
   customer OS we did not build)?
4. Service credits for managed operations: none proposed here, in line with
   LEG-05 §7.
