# CMP-04: Dubai DESC Information Security Regulation alignment and CSP certification gap list

**Status: DRAFT — Compliance lead and Security lead to review.** Not legal
advice. Version 0.1, 2026-12-04.

## Sources and how far they were checked

* **DESC Information Security Regulation (ISR), version 3.** Organised in 13
  domains under three classes: Governance, Operation and Assurance. The domain
  titles used below for domains 1–8 and 11–13 come from a public summary of
  ISR v3 and were not checked against the DESC document; **domains 9 and 10
  could not be verified at all**. Some sources mention a version 3.1: confirm
  which version a customer's contract names.
* **DESC Cloud Service Provider (CSP) Security Standard.** A certification for
  cloud services offered to Dubai Government and semi-government entities,
  issued after an audit by a DESC-accredited certification body. Public
  summaries by large providers say it builds on ISO/IEC 27001, 27002, 27017,
  CSA STAR Level 2 and the ISR. The standard itself was not obtained: the gap
  list below is built from those summaries and must be confirmed against it.

Obtain both documents from DESC (desc.dubai.ae) before this alignment is
used with a customer.

## ISR alignment

<!-- matrix:CMP-04 start -->
| Control | Topic (our summary) | What Arcus has (see capabilities) | Status | Owner | Action |
|---|---|---|---|---|---|
| **ISR D1** Information Security Management and Governance | Security governance, policy, roles | ISMS: Information security management system | **Gap** | Management (ISMS owner) | As CMP-03 M1. |
| **ISR D2** Information and Information Assets Management | Asset inventory, classification, handling | ASSET: Asset inventory; CLASS: Information classification and handling | **Partly** | Engineering lead | As CMP-03 T1; align the classification with Dubai Government data classification when serving a Dubai entity. |
| **ISR D3** Information Security Risk Management | Risk assessment and treatment | RISK: Risk assessment and treatment | **Gap** | Security lead | As CMP-03 M2. |
| **ISR D4** Incident and Problem Management | Incident handling, reporting, problem management | INC: Incident and breach management | **Partly** | Security lead | Approve the incident process; add the DESC reporting route for Dubai government customers (confirm with DESC). |
| **ISR D5** Access Control | Identity, authentication, privilege, review | AUTHN: Authentication: SSO, MFA, break-glass, brute-force limits; SESS: Sessions; AUTHZ: Authorisation and tenant isolation; ACCREV: Periodic user access review; STAFF: Operator (Intertec staff) access to customer data; AUDIT: Audit trail | **Partly** | Security lead | As CMP-03 T5. |
| **ISR D6** Operation, Systems and Communication Management | Operations, logging, network, encryption, backup | LOG: Logging and monitoring of infrastructure and security events; CRYPT-TRANSIT: Encryption in transit; CRYPT-REST: Encryption at rest; BKP: Backups; VULN: Vulnerability management | **Partly** | Cloud Ops lead | As CMP-03 T3 and T4. |
| **ISR D7** Business Continuity Planning | BCP and DR, tested | BCP: Continuity and disaster recovery | **Partly** | Cloud Ops lead | As CMP-03 T9. |
| **ISR D8** Information Systems Acquisition, Development and Management | Secure SDLC, testing, change | SDLC: Secure development and change control; PENTEST: Independent security testing; ENV: Separation of environments | **Partly** | Engineering lead | As CMP-03 T7; add a staging environment. |
| **ISR D9** (title to confirm) | Domain 9: title and content not verified | - | **N/A** | Compliance lead | Obtain ISR v3 from DESC and complete this row. |
| **ISR D10** (title to confirm) | Domain 10: title and content not verified | - | **N/A** | Compliance lead | Obtain ISR v3 from DESC and complete this row (likely people or supplier security: check). |
| **ISR D11** Compliance and Audit | Regulatory compliance, audit | PRIV: Privacy programme: notices, DPA, records, DPIA; EVID: Continuous control evidence | **Partly** | Compliance lead | As CMP-03 M5. |
| **ISR D12** Information Security Assurance and Performance Assessment | Measuring control effectiveness | EVID: Continuous control evidence; PENTEST: Independent security testing | **Partly** | Security lead | Monthly evidence pack; independent test yearly. |
| **ISR D13** Cloud Security | Cloud-specific controls for cloud consumers and providers | RESID: Data location; CRYPT-REST: Encryption at rest; AUTHZ: Authorisation and tenant isolation; EXIT: Exit and portability | **Partly** | Cloud Ops lead | Tenant isolation and export exist; data location (US) is the blocker for Dubai government use of the SaaS. |
| **CSP** CSP Security Standard certification | Certification by a DESC-accredited body for cloud services to Dubai government | CERT: Third-party certification | **Gap** | Management (ISMS owner) | See the CSP gap list in CMP-04-dubai-desc-isr.md. |
<!-- matrix:CMP-04 end -->

## Gap list for DESC CSP certification

Arcus is **not ready** to apply. The blocking items are the ISMS and its
certification, and UAE hosting for the SaaS.

<!-- matrix:CSP start -->
| Requirement (as reported) | Status | Owner | Note |
|---|---|---|---|
| ISO/IEC 27001 certification of the Arcus service | Gap | Management (ISMS owner) | Reported by public CSP-standard summaries as a prerequisite; needs an ISMS (CMP-03 M1-M6) and a certification audit. |
| ISO/IEC 27017 (cloud controls) and CSA STAR Level 2 | Gap | Management (ISMS owner) | Reported as prerequisites in the same summaries; check the current DESC requirement and tier. |
| Compliance with DESC ISR | Partly | Compliance lead | See the ISR rows: governance and risk are gaps. |
| Data hosted in the UAE | Gap | Cloud Ops lead | SaaS is in us-east-1. A UAE-hosted SaaS region (Azure UAE North / AWS me-central-1) would be needed (check whether DESC requires it for the tier sought). |
| Certification by a DESC-accredited body, including possible on-site inspection | Gap | Compliance lead | Select a body; budget the audit. |
| Independent penetration test | Gap | Security lead | Before certification audit. |
| Central logging, monitoring and incident reporting to DESC | Partly | Cloud Ops lead | Apply monitoring.tf; add central log store; agree the reporting route. |
| Encryption in transit end to end | Partly | Cloud Ops lead | HTTPS origin on both CDNs. |
| Tested DR with documented RPO/RTO | Partly | Cloud Ops lead | HA-11 decision and drill. |
| Approved policy set | Partly | Management (ISMS owner) | Approve the drafts in docs/policies and docs/operations. |
<!-- matrix:CSP end -->

### Suggested route

1. Decide the commercial case: is a Dubai government SaaS customer expected?
   If the first Dubai customers can take a **dedicated installation in the
   UAE**, the CSP certificate may not be needed for them (the customer's own
   ISR assessment covers it); confirm with the customer and DESC.
2. If yes, the order is: ISMS and policies → ISO/IEC 27001 (and 27017) on the
   Arcus service → UAE-hosted SaaS region → penetration test → CSA STAR →
   DESC CSP audit by an accredited body.
3. Budget and timing are for management; none of it is in place today.
