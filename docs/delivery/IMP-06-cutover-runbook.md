# IMP-06 — Cutover runbook and go-live checklist

**Status:** draft for Delivery and Operations review · **Use in:** phase 8 of the implementation method (IMP-01) · **Copy per customer** and fill the owner, date and result columns.

This runbook takes a customer from "UAT signed" to "live and stable". It assumes the customer leaves an old tool (or email / spreadsheets) on a chosen weekend or evening. Times are relative to **T = the moment end users are told to use the new service desk**.

Operational detail lives in the platform documents and is linked, not repeated:
- Installing, backups, restore, health checks, updating: [`docs/deployment.md`](../deployment.md)
- Sign-in, single sign-on, tenants, branding, email to ticket: [`backend/README.md`](../../backend/README.md)
- Licence switch-on for a tenant: [`docs/licensing-go-live.md`](../licensing-go-live.md)

> Customer-facing copies of this runbook say "the service desk platform", never the name of the engine underneath.

---

## 0. Choose the cutover pattern (decided at the go/no-go meeting)

| | **A. Configure production in advance (recommended)** | **B. Rebuild production at cutover** |
|---|---|---|
| How | The production tenant is configured during phase 3 from the configuration record and kept closed (no end-user accounts enabled, mailbox not connected). UAT runs in staging. | Everything is entered in production during the cutover window. |
| Cutover window | Short: final data load, switch mail and sign-in, open. | Long: all configuration plus data. |
| Risk | Two configurations to keep in step; every UAT fix must be applied in both. | Mistakes under time pressure. |
| Use when | Almost always. | Very small Essentials customers only. |

**Known limitation:** there is no tool yet to copy a tenant's configuration (services, SLAs, request forms, rules, notifications) from staging to production. It is re-applied by hand from the configuration record, and people, teams, locations and CIs are re-loaded with the import wizard. Plan the time for this (measured during phase 5) and check it with the configuration comparison in step T-3.

### SaaS tenant or dedicated installation

| Step | SaaS (our multi-tenant platform) | Dedicated installation (customer cloud or Arcus-managed single customer) |
|---|---|---|
| Staging | A second, non-production tenant for the customer on the same platform (there is no separate staging platform) | The licensed test installation |
| Production environment | Arcus Operations creates the tenant, its host name and its organisations (`tenants` command), and the licence | Installed per `docs/deployment.md`, steps 1–6; licence issued for that installation |
| Backups | Platform backups (Arcus Operations) | `backup` service; **take a manual backup before and after cutover** |
| Who runs technical steps | Arcus Operations | Arcus Operations or the customer's IT, per contract |
| Custom host name / TLS | DNS record by customer, host added to tenant | TLS proxy per `docs/deployment.md` step 5 |

---

## 1. Roles on the day

| Role | Name | Phone | Responsible for |
|---|---|---|---|
| Cutover lead (Arcus delivery lead) | | | Runs this runbook, calls go / rollback |
| Customer project lead | | | Business decisions, communications |
| Arcus Operations engineer | | | Platform, tenant, backups, monitoring |
| Integration engineer | | | Mail, single sign-on, imports |
| Customer IT | | | Identity provider, mailbox, DNS, old tool |
| Customer data owner | | | Reconciliation sign-off |
| Smoke testers (1 agent, 1 end user, 1 admin) | | | Day-one checks |
| Escalation (Arcus support manager) | | | If cutover lead is unreachable |

Bridge call / chat channel for the window: ______________________

---

## 2. Go / no-go checklist (meeting at T-2 working days)

Every line must be **Yes** or have a named, accepted exception. The sponsor decides.

**Acceptance and readiness**
- [ ] UAT signed; no open severity 1 or 2 defect (IMP-05 workbook, Sign-off sheet)
- [ ] Severity 3 defects have workarounds that agents have been told about
- [ ] Production configuration matches the configuration record (pattern A) or the build plan is timed and staffed (pattern B)
- [ ] Last trial data load reconciled and signed by the data owner; timings known
- [ ] At least 90 % of day-one agents and all customer administrators trained (SUP-11)
- [ ] Agent guide and portal guide published to the customer (DOC-02)

**Integrations**
- [ ] Single sign-on tested against production with one staff and one end-user account; MFA policy agreed
- [ ] Two break-glass administrator accounts exist and have signed in with password + code
- [ ] Support mailbox ready and permission granted; reply-to-ticket tested in staging
- [ ] Outbound mail sender approved (SPF / DKIM) and a test notification received
- [ ] Scheduled imports / sync sources configured and tested (if in scope)
- [ ] DNS for the portal host name ready (if a customer host name is used)

**Platform and licence**
- [ ] Production tenant exists, enabled, with the correct organisations and branding
- [ ] Licence installed for the ordered edition and agent count; licence page shows "valid"
- [ ] Monitoring and alerting cover the tenant / installation
- [ ] Backup taken in the last 24 h and a restore tested on this platform within the last quarter

**People and communication**
- [ ] Go-live announcement, portal link and quick start approved by the customer
- [ ] Old tool: decision recorded for open tickets (move or finish there) and when it becomes read-only
- [ ] Hypercare rota agreed (IMP-01 phase 9) and support contacts given to the customer
- [ ] Rollback criteria (section 5) read and accepted by the sponsor

Decision: ☐ Go ☐ No-go ☐ Go with exceptions: ______________ Sponsor: __________ Date: ________

---

## 3. Cutover runbook

Fill **Owner**, **Planned**, **Actual** and **Result** for every step. Stop at any failed **gate** and call the cutover lead.

### T-14 to T-3 days — preparation

| # | Step | Owner | Planned | Actual | Result |
|---|---|---|---|---|---|
| 1 | Freeze configuration changes in staging except defect fixes; every fix goes in the change list and into production too | Consultant | | | |
| 2 | Confirm the cutover date with the customer's calendar (no month-end, freeze period or public holiday in the hypercare first week) | Delivery lead | | | |
| 3 | Send a "change is coming" notice to agents and end users (customer sends) | Customer lead | | | |
| 4 | Pattern A: finish production configuration from the configuration record | Consultant | | | |
| 5 | Create staff accounts in production (disabled until T-1 if the customer prefers) with their profiles and allowed organisations | Consultant | | | |
| 6 | Load reference data in production with the import wizard: organisations, locations, teams, people, CIs (dry run, then run; download each import report) | Integration eng. | | | |
| 7 | Run IMP-05 smoke subset in production as an admin, with test tickets clearly titled `ZZ-CUTOVER-TEST`; resolve and close them | Consultant | | | |

### T-3 to T-1 days — final checks

| # | Step | Owner | Planned | Actual | Result |
|---|---|---|---|---|---|
| 8 | **Gate:** configuration comparison — staging versus production, screen by screen: services, SLAs, business hours, contracts, request forms, approval rules, assignment rules, notifications, auto-close, change rules, knowledge settings, branding | Consultant + customer process owner | | | |
| 9 | Go / no-go meeting (section 2) | Cutover lead | | | |
| 10 | Dedicated installation: manual backup (`docker compose … run --rm backup backup`); record the backup folder name | Operations | | | |
| 11 | Enable staff accounts; agents sign in once, set up MFA if using passwords | Customer lead | | | |

### T-0 window — cutover (typically Friday evening or Saturday)

| # | Step | Owner | Planned | Actual | Result |
|---|---|---|---|---|---|
| 12 | Old tool: stop new tickets (set read-only or add a banner and stop its mailbox rule) | Customer IT | T-4h | | |
| 13 | Extract final delta from the old tool: people changed since the trial load, and the open tickets if they move | Integration eng. | T-4h | | |
| 14 | Load the delta with the import wizard (dry run first); move open tickets as agreed: re-raised by agents with the old reference in the title, or by a scripted load prepared by Arcus engineering where the project scoped one (the import wizard does not load tickets) | Integration eng. | T-3h | | |
| 15 | **Gate:** reconciliation — counts per type against the old tool; data owner checks 10 random records | Data owner | T-2h30 | | |
| 16 | Point the support mailbox at email to ticket; send one test mail and one reply | Integration eng. + Customer IT | T-2h | | |
| 17 | Switch single sign-on to production (redirect URL, allowed users); test one staff and one end-user sign-in | Customer IT | T-1h45 | | |
| 18 | DNS for the customer host name (if any) points to the platform; TLS certificate valid | Customer IT / Operations | T-1h30 | | |
| 19 | Enable end-user accounts or self-registration for the customer's email domains | Consultant | T-1h15 | | |
| 20 | Turn notifications from Test to On (each rule) | Consultant | T-1h | | |
| 21 | **Gate:** day-one smoke test (section 4) passed | Smoke testers | T-45m | | |
| 22 | Go decision for opening; record the time | Cutover lead + customer lead | T-15m | | |
| 23 | Customer sends the go-live announcement with the portal link and quick start | Customer lead | T | | |

### T+0 to T+1 day

| # | Step | Owner | Planned | Actual | Result |
|---|---|---|---|---|---|
| 24 | Watch: first real tickets (portal and email), assignment rules routing, SLA deadlines set, notifications sent, sign-in failures | Operations + consultant | T to T+4h | | |
| 25 | Dedicated installation: backup after cutover | Operations | T+2h | | |
| 26 | First hypercare stand-up; open the hypercare log | Delivery lead | T+1 day | | |
| 27 | Send go-live confirmation to the sponsor (time live, tickets so far, open issues) | Delivery lead | T+1 day | | |
| 28 | Old tool read-only until the agreed date (suggest T+30 days), then archived by the customer | Customer IT | | | |

---

## 4. Day-one smoke test (about 20 minutes)

Run in production, in order, with real accounts. Use the title prefix `ZZ-SMOKE` and close the tickets afterwards.

| # | Who | Check | Pass |
|---|---|---|---|
| 1 | Anyone | The portal address opens with the customer's name and logo | ☐ |
| 2 | Admin | Signs in (SSO or password + code); Administration menu visible | ☐ |
| 3 | Agent | Signs in; dashboard shows; no Administration menu | ☐ |
| 4 | End user | Signs in; lands on the portal home | ☐ |
| 5 | End user | Forgot password sends a reset email (password sign-in only) | ☐ |
| 6 | End user | Raises a request; it shows an 'Expected by' date | ☐ |
| 7 | — | The request was routed by the assignment rule to the right team (if rules are used) | ☐ |
| 8 | Agent | Takes the request, replies, resolves it; end user sees the reply and resolution | ☐ |
| 9 | End user | Confirms and closes with a rating | ☐ |
| 10 | Agent | Logs an incident; assigns; resolves | ☐ |
| 11 | Anyone | Email to the support mailbox creates a ticket; a reply lands on it | ☐ |
| 12 | Agent | Bell shows a notification for the assignment; email notification received | ☐ |
| 13 | Agent | Knowledge base shows published articles in the portal | ☐ |
| 14 | Agent | Opens a CI and its impact view (if CIs are in scope) | ☐ |
| 15 | Agent | Exports a list to Excel | ☐ |
| 16 | Admin | Licence page shows the right edition and agent count | ☐ |
| 17 | Admin | SLA dashboard opens and shows the smoke tickets | ☐ |

---

## 5. Rollback

**Decide early.** The rollback decision point is **step 22**. After the announcement, prefer fixing forward unless a criterion below is met within the first 24 hours.

Roll back if any of these happens and cannot be fixed within 2 hours:
- Agents or end users cannot sign in (SSO and password both fail).
- Tickets cannot be created from the portal or email.
- Data reconciliation fails (missing people or organisations that block ticket logging).
- A security or data-separation problem (a user sees another organisation's or tenant's data).

Rollback steps

| # | Step | Owner |
|---|---|---|
| R1 | Cutover lead and sponsor decide; record time and reason | Cutover lead |
| R2 | Point the support mailbox back to the old tool | Customer IT |
| R3 | Set the old tool back to read-write; remove the banner | Customer IT |
| R4 | Disable end-user accounts / self-registration in the new service desk; set notifications to Test | Consultant |
| R5 | Customer tells agents and end users to keep using the old tool | Customer lead |
| R6 | Tickets raised in the new service desk during the window are listed (export) and re-raised in the old tool | Customer lead + agents |
| R7 | Dedicated installation, only if data was damaged: restore the pre-cutover backup (`docs/deployment.md`, Restore) | Operations |
| R8 | Root cause, fix, new date; repeat the go / no-go | Delivery lead |

---

## 6. After go-live (hypercare exit)

Hand over to support when, for 10 working days in a row: no open severity 1–2 issue; tickets arriving by portal and email as expected; notifications and SLA timers working; the customer's admins have made at least one configuration change on their own. Then send the closure report (IMP-01 phase 9).
