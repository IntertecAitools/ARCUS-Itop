# DPP-02: DIFC, ADGM and KSA data protection coverage

**Status: DRAFT — DPO and Legal to review.** Not legal advice. Version 0.1,
2026-12-04. Builds on the UAE federal PDPL assessment (DPP-01), which
flagged these regimes as out of its scope.

## Sources and how far they were checked

| Regime | Law | Regulator |
|---|---|---|
| DIFC (Dubai International Financial Centre) | DIFC Data Protection Law, DIFC Law No. 5 of 2020, and the Data Protection Regulations | DIFC Commissioner of Data Protection |
| ADGM (Abu Dhabi Global Market) | Data Protection Regulations 2021 | ADGM Office of Data Protection |
| Saudi Arabia | Personal Data Protection Law (Royal Decree M/19 of 2021, amended 2023), its Implementing Regulations and the Regulation on Personal Data Transfer outside the Kingdom | SDAIA |

All three are broadly modelled on the GDPR. Rows give **topics only**. We did
not quote article numbers; the deadlines shown are those reported by
secondary sources and are marked "check". Legal must confirm each against
the official text.

## Who is who

As for the PDPL (DPP-01 §2): the **customer** is the controller; **Intertec**
is the processor for SaaS and Intertec-operated installations. A customer
established in the DIFC or ADGM, or processing data of people in Saudi
Arabia, brings its regime with it. Intertec's own duties are mainly: the
processor contract, security, breach notice to the customer, help with data
subject requests, and lawful transfers.

## Mapping

<!-- matrix:DPP-02 start -->
| Control | Topic (our summary) | What Arcus has (see capabilities) | Status | Owner | Action |
|---|---|---|---|---|---|
| **DIFC DPL: processor contract** Controller-processor contract | Written contract with required processor terms | PRIV: Privacy programme: notices, DPA, records, DPIA | **Partly** | Legal | DPA (DPP-03) is written to the UAE PDPL; add a DIFC/ADGM schedule (definitions, regulator, transfer clauses). |
| **DIFC DPL: transfers** Transfers outside the DIFC | Transfers only to adequate jurisdictions or with safeguards | RESID: Data location | **Gap** | DPO | SaaS data goes to the USA: needs safeguards (standard clauses) and a transfer assessment, or the UAE dedicated installation. |
| **DIFC DPL: security & breach** Security of processing; breach notification | Appropriate security; processor tells controller without undue delay; controller tells the Commissioner | INC: Incident and breach management; CRYPT-REST: Encryption at rest; AUTHN: Authentication: SSO, MFA, break-glass, brute-force limits | **Partly** | DPO | DPP-13 timeline to include the DIFC Commissioner route. |
| **DIFC DPL: high-risk processing** DPO / DPIA for high-risk processing | Controllers doing high-risk processing appoint a DPO and run assessments | PRIV: Privacy programme: notices, DPA, records, DPIA; AI: AI processing | **Partly** | DPO | Provide a DPIA input pack (data flows, AI use) to customers. |
| **ADGM DPR: processor terms and transfers** Processor contract; international transfers | Similar to DIFC | PRIV: Privacy programme: notices, DPA, records, DPIA; RESID: Data location | **Partly** | Legal | Same schedule as DIFC; ADGM and DIFC recognise each other as adequate (check the current lists). |
| **ADGM DPR: breach** Breach notification | Notification to the Commissioner of Data Protection (72 hours reported by secondary sources; check) | INC: Incident and breach management | **Partly** | DPO | As DIFC. |
| **Data subject rights (all three)** Access, correction, erasure, objection, portability | Support the controller to answer within the legal deadline | DSR: Data subject rights; EXIT: Exit and portability | **Partly** | DPO | Add a screen for subject requests; record each request. |
| **Retention (all three)** Storage limitation | Keep personal data no longer than needed | RET: Retention and deletion | **Partly** | DPO | Turn the retention sweep on per customer setting. |
| **KSA PDPL: transfers outside the Kingdom** Cross-border transfer | Transfers only under the Transfer Regulations' conditions (adequacy or safeguards) | RESID: Data location | **Gap** | DPO | No KSA hosting. Saudi customers' data would go to the USA (SaaS) or UAE (dedicated): needs a transfer assessment and safeguards, or a KSA-hosted installation. |
| **KSA PDPL: breach** Breach notification to SDAIA | Controller notifies SDAIA within 72 hours of becoming aware, where notification is required (Implementing Regulations; check) | INC: Incident and breach management | **Partly** | DPO | DPP-13: processor notice to the controller must leave room for the 72 hours. |
| **KSA PDPL: records and registration** Records of processing; registration on SDAIA's national register where required | Controller duties | PRIV: Privacy programme: notices, DPA, records, DPIA | **Gap** | DPO | Provide record-of-processing input per customer; no Intertec registration assessed yet. |
| **KSA sector rules** Sector regulators (e.g. NCA cloud controls, SAMA for banks) | Extra hosting and security conditions per sector | - | **N/A** | Compliance lead | Not assessed. Assess when a Saudi customer in a regulated sector appears. |
<!-- matrix:DPP-02 end -->

## The main issue: transfers

* **DIFC / ADGM customers on the SaaS**: their data goes to the USA. That is
  a transfer outside the free zone; the US is not on the adequacy lists as far
  as we know (check). It needs contractual safeguards and a transfer
  assessment, or the UAE dedicated installation. Transfers from DIFC/ADGM to
  onshore UAE are themselves transfers under these laws: check the adequacy
  position of the UAE (onshore) under each.
* **Saudi customers**: no KSA hosting exists. Any installation outside the
  Kingdom means a cross-border transfer under the Transfer Regulation; public
  sector and some regulated sectors may be required to host in the Kingdom.
  Do not sell to Saudi regulated or government customers before this is
  assessed.

## Actions

1. Add a DIFC/ADGM/KSA schedule to the DPA (DPP-03): definitions, regulator,
   transfer mechanism, breach-notice timing that leaves the customer time
   for a 72-hour regulator deadline (check).
2. Provide each customer a DPIA input pack: data categories (DPP-01 §3),
   flows and locations (DPP-04), AI use (AI-08), sub-processors.
3. Add a screen for data subject requests (API exists).
4. Decide on in-country hosting for KSA before pursuing Saudi customers.
