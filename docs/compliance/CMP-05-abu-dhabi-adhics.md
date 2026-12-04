# CMP-05: Abu Dhabi government information security standards and ADHICS

**Status: DRAFT — Compliance lead, Security lead and DPO to review.** Not
legal advice. Version 0.1, 2026-12-04.

## Sources and how far they were checked

* **ADHICS**, the Abu Dhabi Healthcare Information and Cyber Security
  Standard, issued by the Department of Health – Abu Dhabi (DoH). Mandatory
  for DoH-licensed healthcare entities. The DoH FAQ describes 11 domains and
  692 controls (162 primary, 530 secondary) for the earlier version; a second
  version (V2, 2024) is reported. The domain names below come from public
  summaries; the V2 structure was not verified. Control texts are not
  reproduced.
* **Abu Dhabi Government information security standards**, issued to Abu
  Dhabi government entities by the emirate's digital authority. We could not
  obtain the current control set, so it is referenced only (last row). Get it
  through the first Abu Dhabi government customer and map it then; it is
  expected to look like CMP-03.

## Our position

A hospital or clinic using Arcus is the regulated entity; Intertec is its
third-party supplier. ADHICS puts duties on the entity to control its
suppliers, so the rows below show what Intertec can evidence for the
customer's third-party and cloud controls.

**Health data in tickets.** Arcus does not ask for patient or health data,
but users can type it into a ticket or attach it. The UAE federal law on the
use of ICT in health fields (Federal Law No. 2 of 2019) restricts storing
health data outside the UAE (Legal to check the article and its exemptions).
So for healthcare customers: **UAE dedicated installation only, AI drafting
off**, and a usage rule from the customer telling staff not to put patient
records in tickets.

## Mapping

<!-- matrix:CMP-05 start -->
| Control | Topic (our summary) | What Arcus has (see capabilities) | Status | Owner | Action |
|---|---|---|---|---|---|
| **ADHICS Gov** Governance (section A) | Security governance committee, policy, risk, audit, reporting | ISMS: Information security management system; RISK: Risk assessment and treatment | **Gap** | Management (ISMS owner) | As CMP-03 M1/M2. Healthcare customers stay responsible for their own ADHICS compliance; Intertec supplies evidence as a third party. |
| **ADHICS HR** Human Resources Security | Screening, training, leavers | HR: People security: screening, NDA, awareness training, leavers | **Gap** | HR | As CMP-03 M3/M4. |
| **ADHICS AM** Asset Management | Inventory, classification, media handling | ASSET: Asset inventory; CLASS: Information classification and handling | **Partly** | Engineering lead | As CMP-03 T1; health data must be classified as the highest class. |
| **ADHICS PE** Physical and Environmental Security | Facilities | PHYS: Physical and environmental security | **Met** | Cloud Ops lead | Inherited from the hosting provider. |
| **ADHICS AC** Access Control | Identity, MFA, privilege, review | AUTHN: Authentication: SSO, MFA, break-glass, brute-force limits; AUTHZ: Authorisation and tenant isolation; ACCREV: Periodic user access review; STAFF: Operator (Intertec staff) access to customer data; AUDIT: Audit trail | **Partly** | Security lead | As CMP-03 T5. |
| **ADHICS OM / CM** Operations and Communications | Operations, logging, network, crypto, backup | LOG: Logging and monitoring of infrastructure and security events; CRYPT-TRANSIT: Encryption in transit; CRYPT-REST: Encryption at rest; BKP: Backups; VULN: Vulnerability management | **Partly** | Cloud Ops lead | As CMP-03 T3/T4. |
| **ADHICS DP** Data Privacy and Protection | Protection of health information and patient privacy | PRIV: Privacy programme: notices, DPA, records, DPIA; DSR: Data subject rights; RET: Retention and deletion; AI: AI processing | **Partly** | DPO | Tell health customers not to put patient records in tickets (DPP-01 section 3); offer AI off for their tenants. |
| **ADHICS TP** Third Party Security | Supplier controls and contracts | SUPPLIER: Supplier and sub-processor management | **Partly** | Legal | Approve DPP-03; be ready to sign the DoH third-party clauses the customer passes down. |
| **ADHICS SA** Information Systems Acquisition, Development and Maintenance | Secure SDLC | SDLC: Secure development and change control; PENTEST: Independent security testing | **Partly** | Engineering lead | As CMP-03 T7. |
| **ADHICS IM** Information Security Incident Management | Incident handling and reporting to DoH | INC: Incident and breach management | **Partly** | Security lead | Breach procedure must support the customer's DoH reporting deadline (check ADHICS). |
| **ADHICS BC** Information Systems Continuity | Continuity and DR | BCP: Continuity and disaster recovery; BKP: Backups | **Partly** | Cloud Ops lead | As CMP-03 T9. |
| **ADHICS Cloud** Cloud security | Cloud hosting conditions, data location | RESID: Data location | **Gap** | Cloud Ops lead | Health data in the SaaS would sit in the USA. Federal Law No. 2 of 2019 (ICT in health fields) restricts storing health data outside the UAE (check the article and exemptions with Legal). Offer the UAE dedicated installation only. |
| **AD Gov ISS** Abu Dhabi Government information security standards | Government entity controls passed to suppliers | - | **N/A** | Compliance lead | Obtain the current standard from the Abu Dhabi digital authority through the customer; map it when the first Abu Dhabi government customer asks. Expect the same gaps as CMP-03. |
<!-- matrix:CMP-05 end -->
