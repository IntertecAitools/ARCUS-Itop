# CMP-03: UAE Information Assurance Regulation (TDRA) control mapping

**Status: DRAFT — Compliance lead and Security lead to review.** Not legal
advice. Version 0.1, 2026-12-04.

## Source and how far it was checked

UAE Information Assurance Regulation **v1.1 (March 2020)**, issued by the
Telecommunications and Digital Government Regulatory Authority (TDRA). It has
six management control families (M1–M6) and nine technical families (T1–T9),
with sub-controls and a priority scheme in its annexes.

* The family IDs and titles below follow the regulation's table of contents
  as published; the control texts are not reproduced. Check each row against
  the official PDF (linked from u.ae, "UAE Information Assurance Regulation").
* This mapping is at **family level**. A customer that must comply (a UAE
  government or critical-sector entity) will ask for sub-control level for the
  controls its priority level requires; do that per customer, against its
  applicability statement.

## Who it applies to

The regulation binds the entity, not its suppliers. Arcus meets it **through
the customer**: the customer's T6 (third party) controls and its contract pass
requirements down to Intertec. So the rows below say what Intertec can
evidence as the supplier, and what the customer still does itself (for
example, its own users' access reviews in its own tenant).

## Mapping

<!-- matrix:CMP-03 start -->
| Control | Topic (our summary) | What Arcus has (see capabilities) | Status | Owner | Action |
|---|---|---|---|---|---|
| **M1** Strategy and Planning | Information security policy, scope, roles, management commitment | ISMS: Information security management system | **Gap** | Management (ISMS owner) | Write the information security policy and ISMS scope (Arcus SaaS + dedicated installations); name the ISMS owner; approve the policy set in docs/policies. |
| **M2** Information Security Risk Management | Risk assessment method, register and treatment plan | RISK: Risk assessment and treatment | **Gap** | Security lead | Create a risk register seeded from the findings in docs/policies/README.md, SEC-11 and the gaps in this matrix; review quarterly. |
| **M3** Awareness and Training | Security awareness for all staff, role-based training | HR: People security: screening, NDA, awareness training, leavers | **Gap** | HR | Annual awareness course with attendance records; secure-coding training for engineers; keep records as evidence. |
| **M4** Human Resources Security | Screening, terms of employment, disciplinary process, leavers | HR: People security: screening, NDA, awareness training, leavers | **Gap** | HR | Confirm screening, NDA and leaver steps; tie leavers to the access review (account removal within 1 working day). |
| **M5** Compliance | Legal and regulatory requirements identified, compliance reviewed | PRIV: Privacy programme: notices, DPA, records, DPIA; EVID: Continuous control evidence | **Partly** | Compliance lead | This register of obligations (docs/compliance) is the start; approve the privacy drafts; schedule a yearly internal audit. |
| **M6** Performance Evaluation and Improvement | Monitoring, measurement, internal audit, management review | EVID: Continuous control evidence; VULN: Vulnerability management | **Partly** | Security lead | Monthly evidence pack (CMP-10) reviewed in the operations review; add metrics: patch-within-target %, access review completion. |
| **T1** Asset Management | Asset inventory, ownership, acceptable use, classification and handling | ASSET: Asset inventory; CLASS: Information classification and handling | **Partly** | Engineering lead | Add an information asset register (systems, data stores, owners, classification); adopt a 3-level classification. |
| **T2** Physical and Environmental Security | Secure areas and equipment protection | PHYS: Physical and environmental security | **Met** | Cloud Ops lead | Inherited from AWS / Azure: file their current ISO 27001 / SOC 2 reports in the evidence pack yearly. Office and laptop controls: confirm with IT. |
| **T3** Operations Management | Operating procedures, change, capacity, malware, backup, logging, vulnerabilities | SDLC: Secure development and change control; BKP: Backups; LOG: Logging and monitoring of infrastructure and security events; VULN: Vulnerability management; ENV: Separation of environments | **Partly** | Cloud Ops lead | Apply monitoring_enabled and the immutable backup vault; central log retention; weekly rescan of production images (PAT-03). |
| **T4** Communications | Network security, segregation, information transfer, encryption in transit | CRYPT-TRANSIT: Encryption in transit; AUTHZ: Authorisation and tenant isolation | **Partly** | Cloud Ops lead | Encrypt the CDN-to-origin hop (HTTPS origin) on AWS and Azure; document the network diagram. |
| **T5** Access Control | Access policy, user lifecycle, privileges, authentication, access reviews | AUTHN: Authentication: SSO, MFA, break-glass, brute-force limits; SESS: Sessions; AUTHZ: Authorisation and tenant isolation; ACCREV: Periodic user access review; STAFF: Operator (Intertec staff) access to customer data; AUDIT: Audit trail | **Partly** | Security lead | Run the first quarterly access review with collect-evidence --bff; switch STAFF_ACCESS=jit in production; write the access control policy. |
| **T6** Third Party Security | Supplier security requirements, monitoring and review | SUPPLIER: Supplier and sub-processor management | **Partly** | Legal | Approve DPP-03; record a yearly review of each sub-processor's attestations. Customers will treat Intertec itself as a T6 third party: answer with this matrix. |
| **T7** Information Systems Acquisition, Development and Maintenance | Security requirements, secure development, testing, cryptography | SDLC: Secure development and change control; VULN: Vulnerability management; PENTEST: Independent security testing; CRYPT-REST: Encryption at rest | **Partly** | Engineering lead | Commission an independent penetration test before go-live and yearly; apply image signing (KMS). |
| **T8** Information Security Incident Management | Incident reporting, response, evidence, lessons learned | INC: Incident and breach management; AUDIT: Audit trail | **Partly** | Security lead | Approve the incident process and DPP-13; run a tabletop exercise; confirm the national CERT reporting route for government customers. |
| **T9** Information Systems Continuity Management | Continuity planning, redundancy, testing | BCP: Continuity and disaster recovery; BKP: Backups | **Partly** | Cloud Ops lead | Choose the DR option (HA-11), run a restore drill and record RPO/RTO achieved. |
| **IAR applicability** Scope | Applies to UAE government entities and critical-sector entities; suppliers are reached through T6 and contracts | RESID: Data location | **N/A** | Compliance lead | Ask each in-scope customer for its IAR priority level and flow-down clauses; SaaS in us-east-1 is unlikely to be accepted for government data: offer the UAE dedicated installation. |
<!-- matrix:CMP-03 end -->

## What it would take to answer an IAR customer "yes"

In order of effect:

1. The ISMS basics (M1, M2, M5, M6): policy, scope, risk register, internal
   audit. Without these every family stays "Partly" at best.
2. Hosting the customer in the UAE (dedicated installation) with AI drafting
   off, since government data in us-east-1 is very unlikely to be accepted.
3. Switch on what is built: `monitoring_enabled`, `backup_vault_enabled`,
   `STAFF_ACCESS=jit`, image signing; fix the origin TLS hop.
4. The first quarterly access review and monthly evidence packs (CMP-10).
5. An independent penetration test.
