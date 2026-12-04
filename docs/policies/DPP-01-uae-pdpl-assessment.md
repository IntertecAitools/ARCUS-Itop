# DPP-01: UAE Personal Data Protection Law assessment

**Status: DRAFT — needs approval by Legal and the Data Protection Officer.**
This is a working assessment prepared from the product's code and
configuration. It is not legal advice. Article references are to Federal
Decree-Law No. 45 of 2021 on the Protection of Personal Data ("PDPL") and must
be checked by Legal against the official text and any Executive Regulations or
Data Office guidance in force at approval.

*Internal.* Version 0.1, 2026-12-03, from `main` at `711c578a`.

---

## 1. Scope

| Item | In scope |
|---|---|
| Product | Arcus Service Desk: the web app (frontend), the BFF (backend) and the ITSM engine behind it, which holds the data |
| Delivery models | **SaaS**: Intertec hosts it (production on AWS). **Deployed**: the customer runs it on its own infrastructure (also the IRAOPS install on Azure, which Intertec operates) |
| Law | PDPL (Federal Decree-Law 45/2021). Sector and free-zone regimes are flagged in section 8, not assessed |

## 2. Roles under the PDPL

| Delivery model | Customer organisation | Intertec |
|---|---|---|
| SaaS | **Controller** of all Customer Data (its staff, end users, tickets, CMDB) | **Processor** (SaaS terms §5.3, `backend/src/platform/licensing/eula.ts`) |
| SaaS, Intertec's own data about customers (billing contacts, licence register, usage metering) | — | **Controller** |
| Deployed, customer-operated | Controller, and operator of the system | Not a processor in normal running. **It becomes a processor whenever its staff access the system or data for support or hypercare** (SUP-01, SUP-07) |
| Deployed, Intertec-operated (for example IRAOPS) | Controller | Processor (hosting and operations) |

The **licence activation** and **usage report** features send installation
and usage counts to Intertec (`backend/src/platform/licensing/activation.ts`,
`usage.service.ts`). Legal should confirm that these hold no personal data
beyond the administrator who activates. That is our reading of the code; it
needs a check before approval.

## 3. Personal data the product processes

| Category | Data subjects | Where it comes from | Where it is stored |
|---|---|---|---|
| Identity and contact: name, email, phone, organisation, location, manager, function | Customer staff, end users (requesters), suppliers' contacts | Admin entry, bulk import, synchronisation, self-registration (`SELF_REGISTRATION`), email-to-ticket | ITSM engine database (MySQL) |
| Account and authentication: login, password hash, MFA (TOTP) secret, SSO identity claims, language, theme | Users | Sign-in, SSO (Microsoft Entra ID or another OIDC IdP), MFA enrolment | Engine database; BFF tables; sessions encrypted with AES-256-GCM (`backend/src/platform/auth/session.mysql.ts`) |
| Ticket content: descriptions, case logs, attachments, approvals, satisfaction | Requesters, agents, **and anyone named in free text** | Users, email intake | Engine database and file store |
| CMDB: devices and their assigned users | Staff | Admin, import, synchronisation | Engine database |
| Audit and history: who changed what and when | Users | Automatic | Engine database (change history), BFF audit log lines |
| Technical logs: IP address, URL, user login, request timing | All users | Automatic (web server, BFF request log) | Container logs on the server disk (no rotation set, see §6) |
| AI drafting input: problem and incident text, with emails and phone numbers redacted and log authors removed | Anyone named in ticket text | Problem manager presses "Draft with AI" | Sent to Amazon Bedrock; the full redacted prompt is also written to the BFF audit log (`backend/src/modules/problems/rca-ai.ts`, `rca.service.ts`) |

**Special categories (sensitive data):** the product does not ask for any.
They can still appear in free text or attachments (for example health details
in an HR request). Customers in health, HR or finance should be told this and
should set their own rules for what users may write. See §8 on the UAE health
data law.

## 4. Lawful basis (Art. 4) and consent (Art. 6)

The customer, as controller, chooses the lawful basis. For a service desk the
usual bases are **performance of a contract** (employment or service contract)
and **legal obligations**, both exceptions to consent under Art. 4. Consent is
not normally the right basis for staff data.

Intertec, as processor, processes only on the customer's documented
instructions: the DPA (DPP-03) and the customer's use of the configuration.

**Gap:** self-registration and email-to-ticket create a Person record for
outsiders (for example a supplier who emails the support mailbox,
`MAIL_INTAKE_UNKNOWN_SENDERS`). The customer should give those people a
privacy notice. The draft portal notice (DPP-15) covers portal users only.

## 5. Principles and obligations: status

| PDPL requirement | Status today | Evidence | Action |
|---|---|---|---|
| Purpose limitation, minimisation (Art. 5) | Partly met | AI sends public logs only by default (`RCA_AI_PRIVATE_LOGS=off`) and redacts emails and phones | Document purposes in the record of processing; confirm the usage report holds no personal data |
| Accuracy, rectification (Art. 5, 15) | Met by function | Admins and users can edit records | — |
| Storage limitation (Art. 5) | **Gap** | Backups are kept 90 days (S3, Azure Storage) plus 14 days of snapshots. Container logs have **no rotation or limit**. Records are kept until the customer deletes them | Set log rotation (for example 30 days) and a documented retention schedule. Offer customers a ticket purge or anonymisation option |
| Security (Art. 20) | Largely met | TLS from the browser to CloudFront / Front Door (**but the CDN reaches the server over plain HTTP**: `cdn.tf` `http-only`, `frontdoor.tf` `HttpOnly`); MFA required for staff (`MFA_REQUIRED=staff`); encrypted sessions; signed images; CI security scans (`security/README.md`); security review (`docs/security-review.md`) | The SaaS server disk is encrypted (`encrypted = true`, `deploy/aws/terraform/server.tf`). S3 is encrypted with S3-managed keys (`security/README.md`). Still to confirm: the Azure disks and storage. Turn on TLS between the CDN and the server. Plus PAT-03 patch targets |
| Breach notification (Art. 9) | **Gap: no procedure** | — | DPP-13 (drafted) |
| Data Protection Officer (Art. 10–12) | Unknown | — | Legal to decide whether Intertec must appoint one (large-scale processing as a SaaS processor makes this likely) and name them |
| Rights: information, access, portability, rectification, erasure, restriction, objection, automated processing (Art. 13–18) | Mostly possible through admin functions | Export (CSV/Excel), record edit and delete | Write a runbook for the customer's admin; Intertec helps on request (DPA clause). AI drafting is not automated decision-making: a person reviews and saves every draft |
| Records of processing (Art. 7) | **Gap** | — | Intertec to keep a record for its processor activities (the table in §3 is a start) |
| Processor obligations (Art. 8) | Partly met | SaaS terms §5 | DPP-03 DPA with sub-processor list and flow-down terms |
| Impact assessment (Art. 21) | **Gap** | — | Customers processing at scale or using AI may need one. Offer a template answer pack (this document plus DPP-04 and AI-08) |
| Cross-border transfer (Art. 22–23) | **Major gap** | See §6 | Decision needed |

## 6. Cross-border transfers: the main risk

| Data | Location today | Leaves the UAE? |
|---|---|---|
| SaaS: database, attachments, server disk, container logs | AWS `us-east-1`, USA (`deploy/aws/terraform/variables.tf`) | **Yes, all of it** |
| SaaS backups | S3 `us-east-1` (90 days), EBS snapshots (14) | **Yes** |
| SaaS CDN | CloudFront, global edge (TLS ends at the nearest edge, which may be in the UAE or elsewhere) | In transit |
| SaaS deploy logs | CloudWatch Logs `us-east-1` (no customer data expected) | Yes, if any |
| AI drafting, SaaS and IRAOPS | Amazon Bedrock `us-east-1` | **Yes** |
| IRAOPS database, backups | Azure UAE North | No |
| Email (both) | Microsoft 365 (`smtp.office365.com`, IMAP intake): location depends on Intertec's M365 tenant | To confirm |
| Customer's own SSO identity provider | Customer's choice | Customer's responsibility |

Art. 22 allows transfers to countries the Data Office has found adequate.
Art. 23 allows others only under listed conditions, such as a contract that
binds the recipient to PDPL-level protection, or the data subject's express
consent. Legal must confirm which applies. Whatever the answer, **many UAE
public-sector and regulated buyers will not accept US hosting.**

**Options for decision (Product, Cloud Operations, Legal):**
1. Move SaaS production to an in-country region: AWS `me-central-1` (UAE) or
   Azure UAE North (already proven by IRAOPS). Then the AI provider is the only
   transfer left.
2. For AI: use Bedrock in a UAE or nearby region if the Claude models are
   offered there (Cloud Operations to check availability). Otherwise keep AI
   **off by default** for UAE-resident tenants, and turn it on only with the
   customer's written approval of the transfer. The product already supports
   `RCA_AI=off` and per-tenant opt-out (`RCA_AI_DISABLED_TENANTS`).
3. Until 1 is done: sell SaaS only with the transfer disclosed in DPP-04 and
   accepted in the order form (LEG-03), with Legal's chosen Art. 23 basis.

## 7. Deployed (customer-run) installations

* The customer is controller and operator, and responsible for hosting
  location, backups, logs and access.
* AI drafting is **off unless the customer configures a provider and key**.
  The customer chooses the Anthropic API or Bedrock and the region.
* Intertec becomes a processor during remote support and hypercare. Use a
  short support DPA (DPP-03, Annex C) and least-privilege, time-limited access.
* Licence activation and usage reports: confirm there is no personal data
  (see §2).

## 8. Other regimes to flag (not assessed)

* **DIFC** (DP Law No. 5 of 2020) and **ADGM** (Data Protection Regulations
  2021) customers are outside the PDPL and have their own rules, including
  72-hour breach notification to the regulator.
* **Health data**: Federal Law No. 2 of 2019 (ICT in health fields) restricts
  storing health data outside the UAE. SaaS in `us-east-1` is unsuitable for
  health-sector customers.
* **Government and critical-sector buyers**: national and emirate-level
  information assurance and cloud requirements (for example the UAE IA
  Standard and Dubai's cloud security rules) may require in-country hosting
  and certification.
* Customers in **KSA** or other GCC states: their own laws (for example Saudi
  PDPL transfer rules) apply.

## 9. Action list

| # | Action | Owner | Priority |
|---|---|---|---|
| 1 | Decide SaaS hosting region (§6 options) | Product, Cloud Operations, Legal | Launch blocker |
| 2 | Choose the Art. 22/23 transfer basis for anything that stays outside the UAE | Legal | Launch blocker |
| 3 | Approve DPA and sub-processor list (DPP-03) | Legal, DPO | Launch blocker |
| 4 | Approve breach procedure (DPP-13) and run the first tabletop | DPO, Security lead | Launch blocker |
| 5 | Decide on appointing a DPO and publish contact details | Legal, management | High |
| 6 | Set container log rotation and a written retention schedule | Cloud Operations | High |
| 7 | Confirm encryption at rest for the Azure disks and storage (the SaaS disk and S3 are already encrypted) | Cloud Operations | High |
| 7a | Turn on TLS between the CDN and the server, on AWS and Azure | Cloud Operations | High |
| 8 | Record of processing activities for Intertec as processor | DPO | High |
| 9 | Approve privacy notice (DPP-15) and AI statement (AI-08) | Legal, DPO, Product | High |
| 10 | Confirm the licence usage report and activation hold no personal data | Engineering lead | Medium |
| 11 | Data-subject request runbook for customer admins | Support lead | Medium |
