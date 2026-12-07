# CMP-08: SOC 2 Type II — readiness checklist

**Status: DRAFT for the ISMS owner and the Security lead.** Version 0.1,
2026-12-04. *Internal.*

**Owner:** ISMS owner, Security lead. **Decisions needed:** section 1.
**Action:** decide whether SOC 2 is wanted at all (ISO 27001 is the usual ask in
the Gulf); if yes, pick an auditor (a licensed CPA firm), run a readiness
assessment and start the observation period.

## About SOC 2

* A SOC 2 report is an **attestation by a licensed CPA firm** against the AICPA
  Trust Services Criteria (TSC, 2017, with revised points of focus 2022).
  *[Check the current TSC version with the auditor.]*
* **Type I** = controls are designed properly at a date. **Type II** = they
  **operated effectively over a period** (3–12 months; first report is often
  3–6 months). There is no "certificate"; the report is shared under NDA.
* **Security** (the Common Criteria, CC1–CC9) is mandatory. Availability,
  Confidentiality, Processing Integrity and Privacy are optional.
* Much of the work overlaps ISO 27001 (CMP-01). Doing ISO first and mapping
  to SOC 2 later is common.

## 1. Decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Do we need SOC 2? | Ask Sales: how many Gulf prospects ask for SOC 2 rather than ISO 27001? US/multinational buyers ask for SOC 2; regional government and banks ask for ISO 27001 + local frameworks. **Default: ISO 27001 first, SOC 2 when a deal needs it** |
| D2 | Criteria in scope | Security + **Availability** + **Confidentiality**. Privacy only if customers ask (heavy) |
| D3 | System boundary | Arcus SaaS on AWS (and the Azure installation if offered as a managed service). Deployed software is out of scope |
| D4 | Route | Type I first (fast, proves design), then Type II with a 6-month window |
| D5 | Auditor | Licensed CPA firm with SaaS experience; confirm the firm can issue in our jurisdiction and what it charges for readiness vs. audit |
| D6 | Compliance tool | Optional (automates evidence from AWS, GitHub, HR). The CMP-10 collector (PR #95) already gathers part of it |
| D7 | Subservice organisations | AWS, Microsoft Azure, Amazon Bedrock, Microsoft 365: use the **carve-out** method and rely on their own SOC 2 reports; we must list complementary controls |

## 2. Readiness checklist — Common Criteria (Security)

Status uses PR #95 capability IDs. "Evidence over the period" is what a Type II
auditor samples — it must exist for **every** month of the window.

| TSC | Area | What must exist | Today | Status | Evidence over the period |
|---|---|---|---|---|---|
| CC1.1–1.5 | Control environment: integrity, oversight, structure, competence, accountability | Code of conduct; org chart; security roles; HR screening; training | None evidenced (`HR`, `ISMS`) | Gap | Signed acknowledgements; training records; background checks for new hires |
| CC2.1–2.3 | Communication and information | Policies published to staff; system description; customer-facing commitments (LEG-05, SUP-01) | Drafts | Partly | Policy acknowledgements; release notes; customer notices |
| CC3.1–3.4 | Risk assessment, fraud risk, change in risk | Risk register; yearly risk assessment incl. fraud | None (`RISK`) | Gap | Dated risk assessment; updates on significant change |
| CC4.1–4.2 | Monitoring of controls | Internal reviews; deficiencies tracked | CMP-10 monthly evidence job (PR #95) | Partly | Monthly evidence folders; deficiency log |
| CC5.1–5.3 | Control activities and policies | Policies that map to controls; technology controls | Drafts; CI gates | Partly | Approved policies with review dates |
| CC6.1 | Logical access: software, infrastructure, architecture | SSO, MFA, roles, tenant isolation (`AUTHN`, `AUTHZ`) | Met for the product; cloud console access to document | Partly | Config screenshots; e2e tenancy test runs |
| CC6.2–6.3 | Provisioning, changes, removal | Joiner/mover/leaver for staff and operators; tickets for access | Not written | Gap | Access request/removal tickets for every change in the window |
| CC6.4 | Physical access | Inherited from AWS/Azure | Met (carve-out) | Met | Provider SOC 2 reports, reviewed yearly |
| CC6.5 | Disposal | Provider media; contract-end deletion certificate (`EXIT`) | Partly | Partly | Deletion certificates |
| CC6.6 | Boundary protection | CDN, origin lock, private engine network; CDN-origin plain HTTP | Partly | Partly | Network config; fix of the plain hop |
| CC6.7 | Data in transit and removable media | TLS; laptop encryption | Partly | Partly | TLS config; device management report |
| CC6.8 | Malware / unauthorised software | Image scanning; signed images (built); laptop EDR | Partly | Partly | Scan results per release; EDR report |
| CC7.1 | Vulnerability detection | CI scanning; PAT-03 | Partly (`VULN`) | Partly | Scan results; tickets closed within PAT-03 targets |
| CC7.2 | Monitoring for anomalies | Alarms written, not applied (`LOG`) | Partly | Partly | Alarm history; on-call responses |
| CC7.3–7.5 | Incident evaluation, response, recovery | Incident process, breach procedure (`INC`) | Partly | Partly | Incident tickets; post-incident reports; one tabletop exercise |
| CC8.1 | Change management | PR review, CI, pipeline approval, rollback (`SDLC`) | Met | Met | Every production change in the window has a PR, review and approval |
| CC9.1 | Business disruption risk | DR plan, backups (`BCP`, `BKP`) | Partly | Partly | Restore tests; DR drill |
| CC9.2 | Vendor and business partner risk | Sub-processor list (`SUPPLIER`) | Partly | Partly | Yearly vendor reviews with provider reports |

## 3. Optional criteria

| TSC | What it needs | Today | Status |
|---|---|---|---|
| A1.1 Availability — capacity | Capacity monitoring and planning | Performance targets and tests (PR #92); alarms not applied | Partly |
| A1.2 — environmental and backup | Backups, recovery infrastructure | Daily backups 90 days; single server, single region | Partly |
| A1.3 — recovery testing | Tested recovery plan | No restore test recorded against production backups | Gap |
| C1.1 Confidentiality — identify and protect | Classification; confidential data handling | No scheme (`CLASS`) | Gap |
| C1.2 — disposal | Disposal on schedule | Retention sweep off; contract-end deletion built | Partly |
| P1–P8 Privacy | Notice, choice, collection, use, access, disclosure, quality, monitoring | Privacy programme drafted (`PRIV`, `DSR`) | Partly — do not include in the first report |

## 4. Things a SOC 2 auditor will ask for early

- [ ] **System description** (services, infrastructure, software, people, data,
      procedures, subservice organisations, complementary user entity controls)
- [ ] List of all production systems and who has admin access (AWS, Azure,
      GitHub, CodePipeline, domain registrar, email)
- [ ] Complete population of production changes for the window (GitHub PRs and
      pipeline approvals — we have this)
- [ ] Population of new hires / leavers and their access tickets
- [ ] Policies with approval dates and staff acknowledgements
- [ ] Risk assessment
- [ ] Vendor list with reviews of their SOC reports
- [ ] Incident log (even if empty), restore test, DR test
- [ ] Quarterly access reviews (CMP-10 export)
- [ ] Complementary user entity controls for customers: customers manage their
      own users and SSO, protect their admin accounts, review their audit logs

## 5. Timeline (if D1 = yes)

| Step | Duration |
|---|---|
| Readiness assessment and fixing gaps (shares most work with CMP-01) | 3–4 months |
| Type I report | 1–2 months after readiness |
| Type II observation window | 6 months |
| Type II fieldwork and report | 1–2 months after the window |
