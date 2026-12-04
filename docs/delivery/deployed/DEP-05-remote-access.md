# DEP-05 / DPP-12: Remote access agreement and test checklist

**Status: DRAFT — needs approval by the Security lead, Legal and the Data
Protection Officer.** Not legal advice. Part A is meant to be attached to the
support data-processing addendum (DPP-03, Annex C.3).

*Customer-facing once approved.* Version 0.1, 2026-12-04.

---

## Part A — Remote access agreement

**Between** ______________________ ("the Customer") **and** Intertec
*[Legal: full legal entity name]* ("Intertec"), for the Arcus Service Desk installation(s) listed in
the Schedule.

### 1. Purpose

1.1 Intertec needs remote access to the Customer's Arcus Service Desk
servers to install, upgrade, support and (where bought) operate the software.
This agreement sets the only way that access is given and used.

1.2 It applies to every Intertec employee and to any partner engineer acting
for Intertec (both "Engineers").

### 2. The access route

2.1 **Only through the Customer's own access route.** Engineers connect
only through the Customer's VPN and/or privileged access management (PAM)
system, named in the Schedule. Intertec does not install, ask for or use any
other route: no remote-control tools on servers, no reverse tunnels, no
inbound ports opened for Intertec, no access over the internet that bypasses
the Customer's controls.

2.2 **Session recording.** Every privileged session is recorded by the
Customer's PAM system (screen and/or keystrokes, and file transfers). The
Customer keeps the recordings for at least **90 days** *[or the Customer's
policy, if longer]* and gives Intertec a copy on request for incident
investigation.

2.3 **Named, individual accounts.** One account per named Engineer, listed
in the Schedule, with multi-factor authentication. No shared or generic
accounts. Intertec tells the Customer within **1 working day** when an
Engineer leaves or no longer needs access, and the Customer disables the
account.

2.4 **Least privilege.** Accounts reach only the Arcus servers (production,
non-production, standby, AI server) and only the protocols needed (SSH, or
the PAM system's web console). Administrator (`sudo`) rights only where the
task needs them.

2.5 **Access on request** *(choose one in the Schedule)*:
* **Just-in-time:** access is approved by the Customer per session or per
  change, and expires at the end of the window; or
* **Standing access during business hours** (for managed operations), with
  every session recorded and reviewed by the Customer as it chooses.

### 3. How Engineers work

3.1 Every session has a reason: a support ticket, change or alert number,
entered in the PAM system when it asks.

3.2 **Changes follow the Customer's change process** (PAT-09), except
emergency actions needed to restore service during a Severity 1 incident,
which are recorded and submitted as a retrospective change within 1 working
day.

3.3 **Customer data stays in the Customer's environment.** Engineers do not
copy databases, backups, attachments or exports out of the Customer's
environment. When a diagnosis needs data (for example a log file), Engineers
use the minimum, prefer logs without personal data, and transfer it only
through the PAM system's recorded file transfer, with the Customer's
approval in the ticket. Intertec deletes it when the ticket closes.

3.4 Engineers do not read ticket content or personal data unless the task
needs it. Using the application as an end user requires the Customer's
explicit request in the ticket.

3.5 Engineers' workstations are managed by Intertec: full-disk encryption,
current patches, endpoint protection, screen lock.

### 4. Security and incidents

4.1 Intertec processes any personal data reached through remote access as a
processor under the support data-processing addendum.

4.2 Intertec reports any suspected misuse of access, lost credentials or a
compromised Engineer workstation to the Customer within **24 hours**, as in
the DPA §6 and Intertec's breach procedure.

4.3 The Customer may suspend access at any time. If access is suspended or
does not work, support and managed operations targets that depend on it are
paused until it is restored.

### 5. Reviews

5.1 Every quarter, the Customer and Intertec review the list of Engineer
accounts and remove those no longer needed.

5.2 The Customer may audit sessions using its recordings. Intertec answers
questions about any session within 5 working days.

### Schedule

| Item | Value |
|---|---|
| Installations covered | Production: ____ Non-production: ____ Standby: ____ AI server: ____ |
| Access route (VPN product, PAM product) | |
| Session recording: where kept, how long | |
| Access model | Just-in-time / standing during business hours |
| How Intertec requests access (portal, email, phone) and approval time | |
| Customer contacts for access (business hours / out of hours) | |
| Named Engineers (name, role, email, account name) | 1. 2. 3. 4. |

| | Customer | Intertec |
|---|---|---|
| Name | | |
| Role | Information Security | Security lead |
| Signature | | |
| Date | | |

---

## Part B — Remote access test checklist

Run **before installation starts** (DEP-01 item G3), and again at go-live
(DEP-09) and after any change to the access route. Each Engineer named in
the Schedule runs tests 1–6 once.

| # | Test | Expected result | Pass / Fail | Tester | Date |
|---|---|---|---|---|---|
| 1 | Engineer connects to the VPN with their named account | Connection needs MFA; works | | | |
| 2 | Engineer opens a session to the production server through the PAM system | Session needs a reason / ticket number; works | | | |
| 3 | Same for non-production (and standby, AI server if any) | Works | | | |
| 4 | Engineer tries to reach a server that is **not** in scope (for example a file server) | **Refused** | | | |
| 5 | Engineer tries an SSH connection to the Arcus server **without** going through the PAM system | **Refused** | | | |
| 6 | `sudo` works for an approved task (for example `docker compose ps`) | Works, and is logged | | | |
| 7 | The Customer finds the recording of test 2 and plays it back | Recording complete, with user and time | | | |
| 8 | File transfer through the PAM system (a small test file, no personal data) | Works and is logged; or is blocked if the Customer's policy forbids it (record which) | | | |
| 9 | Access request out of hours (only if the Customer bought 24×7 / Premium) | Approved within the time in the Schedule | | | |
| 10 | Customer disables one test account | Engineer can no longer connect | | | |
| 11 | Shared or generic account attempt (for example `root` over SSH) | **Refused** | | | |
| 12 | Session ends after the idle time set in the PAM system | Session closes | | | |

**Result:** all tests pass, or failures have an agreed fix date below.

| Failed test | Fix | Owner | Date |
|---|---|---|---|
| | | | |

| | Customer | Intertec |
|---|---|---|
| Name | | |
| Signature | | |
| Date | | |

---

*[Internal (Security lead): Intertec has no PAM or session recording of its
own for customer sites; this agreement relies on the customer's. If a
customer has no PAM, Intertec does not offer managed operations to them
until they have one, or until we choose a product for our side (open
decision). Partner engineers must sign Intertec's access undertaking and be
named in the Schedule like employees (see `docs/partners/`).]*
