# CMP-07: Central Bank of the UAE outsourcing and cloud requirements

**Status: DRAFT — Compliance lead and Legal to review.** Not legal advice.
Version 0.1, 2026-12-04.

## Source and how far it was checked

* **Outsourcing Regulation for Banks**, CBUAE Circular 14/2021 (in force
  31 May 2021), and the **Standards** that accompany it, both in the CBUAE
  Rulebook (rulebook.centralbank.ae).
* The topics below were checked against the Rulebook's article titles and
  public law-firm summaries. Article 6 (outsourcing outside the UAE) is the
  key one for us: confidential data, including the master system of record,
  is to stay in the UAE, and is not shared abroad without CBUAE approval and
  the customer's consent. **Exact wording, the Standards' numbering, and any
  later CBUAE cloud guidance were not verified**: check in the Rulebook.
* Other CBUAE-regulated firms (insurers, finance companies, payment firms)
  have their own outsourcing rules: not assessed here.

## Is Arcus "outsourcing" for a bank?

A bank using Arcus as its IT service desk outsources the hosting and
operation of that system to Intertec (SaaS or Intertec-operated). Whether
it is **material** is the bank's call; tickets can contain customer
information (account problems raised by staff), so treat it as handling
confidential data unless the bank decides otherwise.

## Mapping

<!-- matrix:CMP-07 start -->
| Control | Topic (our summary) | What Arcus has (see capabilities) | Status | Owner | Action |
|---|---|---|---|---|---|
| **Reg. non-objection** Prior notice of no-objection | The bank obtains CBUAE no-objection before outsourcing (material outsourcing especially) | - | **N/A** | Customer (bank) | Bank's obligation. Intertec supplies the information pack: service description, this matrix, sub-processors, locations, exit plan. |
| **Reg. Art. 6** Outsourcing outside the UAE | Master system of record with confidential data kept in the UAE; confidential data not shared outside the UAE without CBUAE approval and customer consent | RESID: Data location; AI: AI processing | **Gap** | Cloud Ops lead | SaaS (us-east-1) cannot meet this. Offer only the UAE dedicated installation (Azure UAE North or the bank's own), with AI drafting off or a UAE-hosted model. |
| **Reg. data ownership & access** Data ownership and regulator access | The bank keeps ownership of its data; CBUAE can access the data and the provider | EXIT: Exit and portability; PRIV: Privacy programme: notices, DPA, records, DPIA | **Partly** | Legal | Add audit and regulator access rights to the DPA / order form for banks; export tooling exists. |
| **Std. due diligence** Provider due diligence | Bank assesses the provider's capability, financial soundness and security | CERT: Third-party certification; PENTEST: Independent security testing; EVID: Continuous control evidence | **Gap** | Management (ISMS owner) | No certification or independent test report to hand over today. Priority: ISO/IEC 27001 and a penetration test. |
| **Std. contract** Outsourcing agreement terms | Service levels, confidentiality, data protection at least equal to the bank's, sub-outsourcing, termination | PRIV: Privacy programme: notices, DPA, records, DPIA; SUPPLIER: Supplier and sub-processor management | **Partly** | Legal | LEG-05 has no availability SLA; DPA draft not approved. Prepare a bank addendum. |
| **Std. security** Information security of the service | Provider meets the bank's security standards | AUTHN: Authentication: SSO, MFA, break-glass, brute-force limits; AUTHZ: Authorisation and tenant isolation; CRYPT-REST: Encryption at rest; CRYPT-TRANSIT: Encryption in transit; VULN: Vulnerability management; LOG: Logging and monitoring of infrastructure and security events | **Partly** | Security lead | Close the origin TLS gap and central logging before offering to banks. |
| **Std. BCP** Business continuity of the provider | Tested continuity arrangements | BCP: Continuity and disaster recovery; BKP: Backups | **Partly** | Cloud Ops lead | DR drill with recorded results; contractual RPO/RTO. |
| **Std. exit** Exit strategy | Documented, tested exit plan per arrangement | EXIT: Exit and portability | **Partly** | Cloud Ops lead | Run the export once end to end and keep the result as evidence. |
| **Std. monitoring** Ongoing oversight and reporting | Bank monitors provider performance; provider reports incidents promptly | INC: Incident and breach management; EVID: Continuous control evidence | **Partly** | Support lead | Monthly service report and evidence pack per bank customer. |
| **Std. register** Outsourcing register | Bank keeps a register of outsourcing arrangements | - | **N/A** | Customer (bank) | Bank's obligation; we provide the data fields. |
<!-- matrix:CMP-07 end -->

## What we can offer a bank today

* **Not the SaaS.** Data is in the USA.
* **A dedicated installation in the UAE**: in the bank's own environment
  (deployed), or operated by Intertec in Azure UAE North. AI drafting off, or
  pointed at a UAE-hosted model the bank approves.
* An information pack for the bank's no-objection request: this matrix, the
  DPA and sub-processor list (DPP-03), the data residency statement (DPP-04),
  the exit procedure (export and deletion certificate), the support policy.
* Before the first bank: approve the drafts, close origin TLS, central
  logging, a penetration test report, and a bank addendum to the contract
  (audit and regulator access rights).
