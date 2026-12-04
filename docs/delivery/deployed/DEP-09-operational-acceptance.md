# DEP-09: Operational acceptance at go-live (deployed) — sign-off form

**Status: DRAFT — needs approval by the Delivery lead and the Support lead.**

*Customer-facing once approved.* Version 0.1, 2026-12-04.

**When:** after UAT is signed and before the go / no-go meeting of the
cutover runbook (IMP-06 §2, at T-2 working days). The go / no-go checklist
refers to this form: a deployed installation does not go live without it.

**Why:** UAT proves the service desk does what the business needs.
Operational acceptance proves it can be **run**: that it can be restored,
that someone is told when it breaks, and that everyone knows how to get help.

> Internal notes for the engineer are in *[square brackets and italics]*.

---

## ARCUS SERVICE DESK — OPERATIONAL ACCEPTANCE

**Customer:** ______________ **Installation:** `<production URL>` **Release:** `<version>`

**DR option (DEP-08):** DR-0 / DR-1 / DR-2 **Operated by:** Customer / Intertec (managed operations) / partner

Each test is run with a customer representative present. Record the actual
result, not just pass / fail.

### 1. Backup and restore

| # | Test | Expected | Actual result | Pass / Fail |
|---|---|---|---|---|
| 1.1 | The daily backup ran on each of the last **3** days | 3 dated backups present, none empty *[the dated folders in the backup directory]* | | |
| 1.2 | Last night's backup was copied off the server | Present on the customer's backup storage | | |
| 1.3 | The off-server copy cannot be deleted before its retention ends | A delete attempt by an administrator is refused *[object lock / immutability]* | | |
| 1.4 | **Restore test:** restore the latest backup **from the off-server copy (1.2)** onto the non-production server (or standby) | Service starts; a ticket created in production yesterday is visible; attachments open; users can sign in | Data as of: ____ Time taken: ____ min | |
| 1.5 | Pre-upgrade backup and rollback: a backup taken on demand, then restored | Works; time recorded | | |

### 2. Failover (DR-1 and DR-2 only)

| # | Test | Expected | Actual result | Pass / Fail |
|---|---|---|---|---|
| 2.1 | Invoke the DR runbook: production stopped (or isolated), standby brought up from the newest backup / copy | Standby serves the service host name | RPO achieved: ____ RTO achieved: ____ | |
| 2.2 | Users sign in on the standby (SSO and break-glass) | Both work | | |
| 2.3 | Email: notification sent from the standby; email-to-ticket reads the mailbox | Both work | | |
| 2.4 | Licence on the standby | Accepted as standby; no warning that blocks work | | |
| 2.5 | Return to production | Production serves again; no data written on the standby is lost (or the loss is agreed) | | |

*[DR-0: write "N/A — DR-0, covered by test 1.4" and record the estimated
time to build a new server from the customer's provisioning lead time.]*

### 3. Monitoring and alerting

Each alert must **arrive at the named person or queue** (not just appear on a
dashboard).

| # | Test | How | Alert received by / when | Pass / Fail |
|---|---|---|---|---|
| 3.1 | Service down | Stop the web container on non-production (or production in the window) | | |
| 3.2 | Engine unreachable from the application | Stop the engine container | | |
| 3.3 | Database down | Stop the database (bundled) or block it | | |
| 3.4 | Disk filling | Threshold check at 80 % and 90 % (simulate or show the rule) | | |
| 3.5 | Backup failed or missing | Make one backup run fail (non-production) | | |
| 3.6 | Certificate expiring | Rule shows expiry ≥ 30 days ahead | | |
| 3.7 | Email-to-ticket stopped *(if used)* | Wrong mailbox password on non-production | | |
| 3.8 | Licence ending | The administrator notification / banner seen at the configured warning date | | |

*[Use the health checks in `docs/deployment.md`, "Health checks". The
application's own health endpoints are not exposed through the proxy: the
monitor checks them on the server or through the web container.]*

### 4. Support and contacts

| # | Test | Expected | Actual result | Pass / Fail |
|---|---|---|---|---|
| 4.1 | A named customer contact raises a **test ticket** in Intertec's support portal *(or the partner's, SUP-09)* | First response within the target for its severity (SUP-01) | Ticket ref.: | |
| 4.2 | Premium only: the S1 phone line is called during the test | Answered; a ticket is opened | | |
| 4.3 | The contact sheet (below) is complete and handed to the customer's service desk and operations teams | Yes | | |
| 4.4 | Escalation path known (SUP-01 §6) | Customer names it back | | |

### 5. Access and administration

| # | Check | Expected | Pass / Fail |
|---|---|---|---|
| 5.1 | Remote access test checklist (DEP-05 Part B) re-run at go-live | All pass | |
| 5.2 | Break-glass administrator accounts sign in; passwords and recovery codes stored in the customer's vault | Yes | |
| 5.3 | Default and installation accounts removed or disabled; Intertec's installation account reduced to the DEP-05 rights | Yes | |
| 5.4 | Licence installed, correct edition and quantities, licence checking on | Licence page shows "valid" | |
| 5.5 | Settings files (`prod.env` and the engine settings) stored in the customer's password vault | Yes | |
| 5.6 | Patching responsibility matrix (PAT-11) signed; maintenance window and change lead time agreed (PAT-09) | Yes | |

### 6. Handover documents received

| Document | Received (date) |
|---|---|
| Installation record (servers, versions, settings without secrets, firewall rules) | |
| Operations runbook: start, stop, backup, restore, upgrade, health checks | |
| DR runbook for the chosen option | |
| Contact and escalation sheet | |
| Patching procedure and matrix (PAT-09 / PAT-11) | |

### Contact sheet

| Role | Name | Phone | Email | Hours |
|---|---|---|---|---|
| Customer service owner | | | | |
| Customer infrastructure on-call | | | | |
| Intertec support (portal / email / S1 phone) | | | | |
| Intertec account manager | | | | |
| Partner contact *(if any)* | | | | |

### Sign-off

The installation is accepted for operation when every test passes, or the
open items below are agreed not to block go-live, with a date.

| Open item | Why it does not block go-live | Owner | Due |
|---|---|---|---|
| | | | |

| | Customer | Intertec |
|---|---|---|
| Name | | |
| Role | Service owner / Operations manager | Delivery lead |
| Signature | | |
| Date | | |
