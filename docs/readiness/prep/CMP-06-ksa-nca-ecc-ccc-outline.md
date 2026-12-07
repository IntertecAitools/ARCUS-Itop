# CMP-06: Saudi Arabia — NCA ECC / CCC mapping outline and in-Kingdom hosting note

**Status: DRAFT OUTLINE for the Compliance lead, Security lead and Legal.**
Version 0.1, 2026-12-04. *Internal.* Not legal advice.

**Owner:** Compliance lead (proposed role) with Legal. **Decision needed:**
whether and when to sell to Saudi government or regulated customers, and with
which hosting (section 3). **Action:** download the official texts from the
National Cybersecurity Authority (NCA) and the Communications, Space and
Technology Commission (CST), check every ID and title below, then fill the
"Arcus today" column at control level.

> **Verify against official sources.** The domain and subdomain IDs below are
> from our knowledge of NCA **ECC-1:2018** and **CCC-1:2020**. NCA has since
> published **ECC-2:2024**, which we believe keeps the same numbering style but
> changes the structure (fewer main domains; industrial control systems moved
> out). Nothing below quotes the NCA wording; topics are our own summaries.
> **Every row marked ⚑ must be checked against the current official text**
> (nca.gov.sa, cst.gov.sa) before it is used with a customer.

---

## 1. Which frameworks apply

| Framework | Who it binds | Applies to Arcus when |
|---|---|---|
| NCA **Essential Cybersecurity Controls (ECC)** ⚑ | Government bodies, their companies, and private operators of critical national infrastructure | Our customer is in that group: they must meet ECC and push the relevant controls (especially third-party and cloud, domain 4) onto us |
| NCA **Cloud Cybersecurity Controls (CCC)** ⚑ | Cloud service providers (CSPs) serving those bodies, and the bodies as cloud tenants | We offer Arcus SaaS to such a customer. CCC controls are split into **provider** and **tenant** controls and graded by data classification level ⚑ |
| CST **Cloud Computing Regulatory Framework** ⚑ | Cloud service providers serving customers in the Kingdom | Likely requires **CSP registration with CST** for providing cloud services in KSA, and sets data-location rules by classification ⚑ |
| **PDPL** (Personal Data Protection Law, SDAIA) | Anyone processing personal data of people in KSA | Any Saudi customer. Covered at overview level in DPP-02 (PR #95): cross-border transfer rules apply |
| National Data Management Office (NDMO) data standards ⚑ | Government bodies | Data classification of the customer's records drives where hosting is allowed |
| Sector rules (SAMA for banks, etc.) | Regulated sectors | Separate mapping when a deal needs it |

## 2. ECC outline (ECC-1:2018 numbering ⚑)

Status uses PR #95 capability IDs. At outline level only: each subdomain has
several controls (e.g. `2-2-3-1`) to fill in later.

| ID ⚑ | Subdomain (our summary) | Arcus today | Status |
|---|---|---|---|
| **1** | **Cybersecurity governance** | | |
| 1-1 | Cybersecurity strategy | None | Gap (`ISMS`) |
| 1-2 | Cybersecurity management function | Roles proposed only | Gap |
| 1-3 | Policies and procedures | Drafts | Partly |
| 1-4 | Roles and responsibilities | Drafts | Partly |
| 1-5 | Risk management | None | Gap (`RISK`) |
| 1-6 | Cybersecurity in IT projects (secure development) | CI scanning, review, release gate | Partly / Met (`SDLC`) |
| 1-7 | Compliance with national and international standards | Compliance register (PR #95) | Partly |
| 1-8 | Periodic review and audit | None | Gap |
| 1-9 | Cybersecurity in human resources | Not evidenced | Gap (`HR`) |
| 1-10 | Awareness and training | None | Gap |
| **2** | **Cybersecurity defence** | | |
| 2-1 | Asset management | IaC, SBOM | Partly (`ASSET`) |
| 2-2 | Identity and access management | SSO, MFA, roles, access review export | Partly / Met (`AUTHN`, `AUTHZ`, `ACCREV`) |
| 2-3 | Protection of systems and processing facilities | Hardening partly; image scanning | Partly |
| 2-4 | Email protection | Intertec Microsoft 365 | To check |
| 2-5 | Network security management | CDN, origin lock; plain HTTP to origin | Partly (`CRYPT-TRANSIT`) |
| 2-6 | Mobile device security | — | Gap |
| 2-7 | Data and information protection | Classification missing | Gap (`CLASS`) |
| 2-8 | Cryptography | At rest and to edge | Partly (`CRYPT-*`) |
| 2-9 | Backup and recovery | Daily, 90 days; no restore test | Partly (`BKP`) |
| 2-10 | Vulnerability management | CI scans, PAT-03 | Partly (`VULN`) |
| 2-11 | Penetration testing | None independent | Gap (`PENTEST`, see SEC-17) |
| 2-12 | Event logs and security monitoring | Audit log; no SIEM | Partly (`LOG`, `AUDIT`) |
| 2-13 | Incident and threat management | Drafted | Partly (`INC`) |
| 2-14 | Physical security | Inherited from cloud provider | Met (`PHYS`) — **only if the provider region is acceptable** |
| 2-15 | Web application security | ASVS L2 self-assessment, WAF not in place | Partly |
| **3** | **Cybersecurity resilience** | | |
| 3-1 | Resilience in business continuity | Single region, DR plan drafted | Partly (`BCP`) |
| **4** | **Third-party and cloud computing cybersecurity** | | |
| 4-1 | Third-party cybersecurity | Sub-processor list | Partly (`SUPPLIER`) |
| 4-2 | Cloud computing and hosting cybersecurity — includes a control on **hosting and storing data inside the Kingdom** ⚑ | SaaS in USA; Azure installation in UAE | **Gap** (`RESID`) |
| **5** | Industrial control systems (ECC-1 only; moved out in ECC-2 ⚑) | Not applicable | N/A |

## 3. CCC outline (CCC-1:2020 ⚑)

CCC follows the same four domains as ECC, adding cloud-specific controls with
IDs that mark whether they bind the **provider (P)** or the **tenant (T)** — for
example a pattern like `2-3-P-1-x` ⚑. Many provider controls are mandatory only
for higher data classification levels ⚑.

| Area ⚑ | Provider-side themes for Arcus (our summary) | Arcus today |
|---|---|---|
| Governance | CSP security function, policies covering cloud, roles; screening of staff with access to customer data **(may require Saudi nationals for some roles at higher levels ⚑)** | Gap |
| Asset and data | Classification and labelling of tenant data; data location records | Gap |
| Identity and access | Privileged access management, MFA for operators, separation of operator and tenant accounts | Partly (JIT built, off) |
| Separation | Isolation between tenants; dedicated environments for higher classifications | Partly (logical isolation; dedicated install available) |
| Cryptography | Encryption at rest and in transit; **customer-managed keys** for higher levels ⚑ | Partly (BYOK is a flag only, LIC-16) |
| Logging | Logs retained for a set minimum, inside the Kingdom ⚑ | Partly; logs currently on US server |
| Incident | Notification to tenant and to NCA within set times ⚑ | Partly |
| Exit | Return and deletion of tenant data at contract end | Partly (`EXIT`) |
| Location | **Hosting, storage, backups and processing inside the Kingdom** for government data ⚑ | Gap |

## 4. In-Kingdom hosting note

**Today Arcus cannot meet in-Kingdom requirements.** SaaS customer data is in
AWS us-east-1 (USA), and the only in-region option is Azure **UAE** North — not
in KSA. Optional AI drafting calls Amazon Bedrock in us-east-1 for every
installation.

What a Saudi government or CCC-bound customer would most likely need ⚑:

1. **All customer data, backups, logs and disaster recovery copies in KSA.**
   Options to evaluate (availability changes quickly — **check the providers'
   current region lists before quoting**):
   * a hyperscaler region inside KSA (several providers have opened or announced
     Saudi regions; some operate through a local partner);
   * a Saudi CST-registered cloud provider or local data centre;
   * the customer's own data centre with the **deployed** edition
     (Kubernetes/Helm or Compose packages exist: PR #96) — usually the fastest
     route, since the customer owns hosting compliance.
2. **CSP registration with CST** if Intertec operates the service for the
   customer in KSA ⚑. A local entity or partner may be needed: **Legal to
   check**.
3. **AI drafting off** (`RCA_AI_DISABLED_TENANTS`), or an in-Kingdom AI
   endpoint, for these tenants.
4. **Support access from outside KSA** may be limited for higher data levels ⚑:
   operator JIT (PR #93) with approvals and logs helps; staff location rules to
   confirm.
5. **Monitoring, alerting and the licence check** must not ship customer
   records out of KSA (licence usage reports carry counts only — confirm, DPP-01
   §2).

**Recommendation for the first Saudi deals:** offer the **deployed** edition on
the customer's own infrastructure (or their chosen in-Kingdom cloud), with
Intertec support under JIT access. Revisit an Intertec-operated KSA region when
there are enough Saudi customers to pay for it.

## 5. Next steps for the owner

- [ ] Download ECC (current edition), CCC, the CST Cloud Computing Regulatory
      Framework and the NDMO data classification standard; check every ⚑ row
- [ ] Decide which offering (deployed vs. hosted in KSA) Sales may propose
- [ ] Legal: entity / CST registration / partner question
- [ ] Expand sections 2 and 3 to control level and add them to
      `docs/compliance/tools/controls.py` (PR #95) so they appear in the matrix
- [ ] Pre-sales: add a short KSA answer set to the security questionnaire pack
      (SEC-23)
