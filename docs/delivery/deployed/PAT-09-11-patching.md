# PAT-09 / PAT-11: Patching deployed installations — procedure and OS patching responsibility matrix

**Status: DRAFT — needs approval by the Security lead and the Operations
lead.** The offline bundle in §4 does not exist yet (README "Findings" 3).

*Customer-facing once approved.* Version 0.1, 2026-12-04. Target times come
from the security patch targets (PAT-03); the release types and the update
steps from `docs/deployment.md`, "Updating".

> Internal notes are in *[square brackets and italics]*. Remove them before
> sending.

---

## Part 1 — PAT-09: How Arcus Service Desk releases are applied

### 1. Release types

| Type | What it contains | How often | Intertec publishes within | Customer applies within *(recommended)* |
|---|---|---|---|---|
| **Security release** | A fix for a vulnerability, nothing else that changes behaviour | As needed | Critical: 7 days (72 h if actively exploited, with a mitigation advisory within 24 h); High: 30 days (PAT-03 §6) | Critical: **7 days** from our release; High: **30 days**; Medium/Low: with the next minor release |
| **Minor release** | Fixes and small improvements; no data migration that cannot be rolled back | About monthly | — | Within **3 months** |
| **Major release** | New features; may include an engine upgrade and a data model change | About twice a year | Announced 60 days ahead | Within **12 months** (supported window: the current release and the previous two minor releases, SUP-01 §7) |

Every release comes with release notes: what changed, a **security**
section, whether it includes an engine upgrade (longer downtime), the
expected downtime, and any manual step.

### 2. The customer's change process

Every release goes through the customer's own change management. Intertec
(or the partner, or the customer's own team) raises the change.

| Step | When | Who | What |
|---|---|---|---|
| 1. Notice | On release | Intertec | Release notes and advisory to the customer's named contacts |
| 2. Change request | ≥ `<lead time>` before the window *(agreed per customer; default 5 working days; emergency changes for Critical security releases per the customer's emergency process)* | Implementer | Raises the change: release, risk, downtime, test evidence, rollback plan (§5), window |
| 3. Non-production first | Before the production window | Implementer | Apply to non-production (§3), run the smoke test, attach the result to the change |
| 4. Approval | Customer's change board | Customer | Approves, defers or rejects |
| 5. Production | In the customer's window | Implementer | Apply (§3), smoke test, close the change with the result |
| 6. Confirm | Within 1 working day | Implementer | Release recorded in the health report (DEP-06) |

**Maintenance window** (agreed per customer, written in DEP-09 §5.6):
`<day, time–time, time zone>`. Typical downtime: about **2 minutes** for a
release without an engine upgrade, **10–15 minutes** with one
(`docs/operations/maintenance-windows.md` §2). Plan a window of at least
**1 hour** (2 hours with an engine upgrade) to allow for rollback.

### 3. Steps (online or offline)

| # | Step | Detail |
|---|---|---|
| 1 | Check the prerequisites in the release notes | Docker version, disk space (at least 2 × the backup size free), any manual step |
| 2 | Get the release | Online: from Intertec's registry. Offline: the bundle (§4), checked |
| 3 | **Back up now** | The on-demand backup (`docs/deployment.md`, "Backups"); check it completed; note the folder name: it is the rollback point |
| 4 | Announce | Users told the service is under maintenance (customer's usual channel) |
| 5 | Apply | Start the new release's containers. If the release notes say **engine upgrade**: run the engine upgrade step, then restart the engine containers |
| 6 | Smoke test (15 minutes) | Sign in (SSO and break-glass); open the agent home; create, update and resolve a test ticket; open the portal as a requester; send a notification; email-to-ticket reads a test email; licence page shows valid; health checks all healthy |
| 7 | Decide | All pass → close. Any S1-level failure that cannot be fixed within the window → **roll back (§5)** |

*[Internal: the commands are in `docs/deployment.md`, "Updating", and
`deploy/aws/server/deploy.sh` for the automatic rollback pattern. A customer
operations runbook with exact commands per release type is part of the DEP-09
handover documents; write it from those sources, keeping the engine's name
out of it.]*

### 4. Offline bundles (sites without internet access)

For each release, Intertec publishes one **offline bundle** on its download
portal *(customer downloads it on an internet-connected machine and moves
it in by its approved transfer process)*:

| File | Content |
|---|---|
| `arcus-<version>-images.tar` | The application images, saved as files (web, application, engine, and the database and backup images for the bundled database) |
| `arcus-<version>-deploy.tar.gz` | The compose file, scripts and default settings for this release |
| `SHA256SUMS` | Checksum of every file |
| `SHA256SUMS.sig` | Intertec's signature of the checksums |
| `sbom/` | Software bill of materials for each image |
| `RELEASE-NOTES.md` | As §1 |
| *(AI server customers)* `models/` | Model weights for the on-premises AI server, when a model update is released (DEP-10) |

**Before loading it, the customer or implementer checks it:**
1. Verify the signature of `SHA256SUMS` with Intertec's public key
   (delivered once at installation, and published on Intertec's website).
2. Verify every file's checksum against `SHA256SUMS`.
3. Scan the files with the customer's own malware scanner if policy requires.
4. Load the images (`docker load -i arcus-<version>-images.tar`) and confirm
   the image versions match the release notes.

Licence activation and renewal on offline sites use **request and response
files** instead of the online activation (the licence page in the
administration area).

*[Internal — to build: (1) a pipeline step that `docker save`s the release's
images (all three Arcus images plus the pinned MySQL and backup images) and
packs them with the release bundle, SBOMs and a signed checksum file;
(2) a download portal or secure file share per customer; (3) the signing key
and its publication. Image signatures (`security/README.md`) cannot be
verified offline without the key and the signatures exported with the
images: include them. Coordinate with the K8s/Helm stream, which needs the
same bundle for air-gapped clusters.]*

### 5. Rollback

1. Stop the application containers.
2. Return to the previous release's images and compose file (kept on the
   server: never delete the previous release until the change is closed).
3. **If the release included an engine upgrade or a data migration:**
   restore the backup taken at step 3 of §3. Any work users did after the
   window opened is lost, which is why users are kept out until the smoke
   test passes.
4. Start, smoke test, and tell the change board and Intertec support.

### 6. Who applies releases

| Model | Applies releases | Raises the change |
|---|---|---|
| Customer-operated | Customer's team, using the runbook; Intertec support helps (SUP-01) | Customer |
| Partner-operated | Certified partner (`docs/partners/SUP-09-partner-support-model.md`) | Partner, through the customer |
| Managed operations (DEP-03) | Intertec, remotely through DEP-05 | Intertec, through the customer |

---

## Part 2 — PAT-11: Patching responsibility matrix

**Two models.** The customer picks one per installation and signs below.
**A** is the default. **B** is available with managed operations (DEP-03,
`ARC-MO-OS`).

R = responsible (does it) · A = accountable (approves, owns the risk) · C = consulted · I = informed

| Component | Model A: Customer patches the OS | | Model B: Intertec patches the OS | |
|---|---|---|---|---|
| | **Customer** | **Intertec** | **Customer** | **Intertec** |
| Hardware, firmware, BIOS, hypervisor | R/A | — | R/A | — |
| Storage, backup platform, object-lock storage | R/A | I | R/A | I |
| Network, firewall, load balancer / WAF, DNS | R/A | C | R/A | C |
| TLS certificates (issue and renew) | R/A | I (expiry reminders under managed operations) | R/A | I |
| **Operating system** of the Arcus servers (security updates, kernel, reboots) | **R/A** | C (release notes list OS prerequisites) | A (approves the change) | **R** |
| OS hardening baseline (CIS or the customer's standard) | R/A | C | A | R (keeps it) |
| Anti-virus / EDR agent on the servers | R/A | C (exclusions, DEP-01 A8) | R/A | C |
| **Container runtime** (Docker Engine, Compose) | R/A | C (supported versions) | A | R |
| **Arcus Service Desk images** (the application, web server and engine, and the OS packages inside them) | A (approves the change) | **R** (builds, scans and publishes fixed releases within PAT-03 targets) | A | R |
| Applying Arcus releases | per PAT-09 §6 | per PAT-09 §6 | per PAT-09 §6 | per PAT-09 §6 |
| **Bundled database** (MySQL image shipped with Arcus) | A | R (updates it in Arcus releases) | A | R |
| **Customer's own database server** (if used instead) | R/A | C (supported versions) | R/A | C |
| GPU drivers and model server on the AI server (DEP-10) | R/A | C | A | R (if `ARC-MO-AI` bought) |
| Monitoring agents (customer's) | R/A | I | R/A | I |
| Identity provider, email server | R/A | — | R/A | — |

**Timing for operating system patches.** Monthly in the maintenance window,
non-production first. Critical OS vulnerabilities on internet-facing
components within the customer's own policy, or PAT-03's targets if the
customer has none. A reboot of the application server stops the service for
about 2–5 minutes; containers start again on their own.

**Who checks after an OS patch.** Whoever patched runs the smoke test (§3,
step 6). Under model A, Intertec support helps if Arcus does not start after
an OS update (SUP-01), within the supported OS list (DEP-01 A3).

### Sign-off

Model chosen: **A / B** Installation(s): ______________

| | Customer | Intertec |
|---|---|---|
| Name | | |
| Signature | | |
| Date | | |
