# GTM-04 — RFP response library

**Status:** draft for Pre-sales, Product, Security and Legal review · **Owner:** Pre-sales lead · **Audience:** internal library; the answers themselves are customer-facing once approved

Approved, reusable answers for requests for proposal (RFPs), requests for information and tender questionnaires. Copy an answer, adapt it to the question, and keep the meaning.

> **Rules**
> 1. **Customer-facing wording:** the product is **Arcus Service Desk**; the company is **Intertec**. Never name the engine underneath, its vendor or its extensions. Say "the service-management engine" only if a question insists on the architecture.
> 2. **Only what is built.** Every "Comply" below is ✅ Built in the feature catalogue (`docs/product/09-features.md`, checked 2026-12-04). Never upgrade a "Partial" or "Not available" to win a point. A "Roadmap" answer needs a date confirmed by Product in writing for that bid.
> 3. **Drafts stay drafts.** Answers that rely on a draft policy (support terms, DPA, service commitments) say "proposed terms" until that policy is approved.
> 4. **Fields marked [OWNER: …]** are company facts the product team cannot answer. The named owner fills them in once, here, so every bid uses the same answer.
> 5. A bid manager may not invent an answer that is not here. If a question is new, write the answer with Product or Security, get it approved, and add it to this library.

**Response codes used in compliance matrices**

| Code | Meaning |
|---|---|
| **C** — Comply | Available today, as standard, in the edition stated |
| **CF** — Configurable | Available today; set up during implementation with the product's administration screens, no code |
| **P** — Partial | Part of the requirement is available today; the answer says which part |
| **R** — Roadmap | Not available today; planned with a date confirmed by Product for this bid |
| **N** — Not available | Not available and not planned for this bid; give the workaround if there is one |

---

## 1. Product description

### 1.1 Short (about 50 words)

Arcus Service Desk is an IT service management (ITSM) application for IT teams and IT service providers. It covers incidents, service requests, problems, changes, knowledge, a configuration database and service levels, with a self-service portal in English and Arabic. It runs as Intertec's cloud service or as a dedicated installation in the customer's chosen location.

### 1.2 Medium (about 150 words)

Arcus Service Desk brings an IT team's daily work into one place. Employees raise and follow requests in a simple self-service portal, in English or Arabic, answer approvals there and find answers in the knowledge base. Agents work from team queues with automatic assignment rules, duplicate suggestions, drafts and email-to-ticket. Managers follow a live SLA dashboard counted in business hours, problem trends and time logged, and export any list to Excel or PDF.

The Professional edition adds problem management with an AI-drafted root-cause analysis that a person always reviews, change management with required plans, a weighted risk score, a CAB queue, a change calendar with clash and blackout warnings and post-implementation reviews, request forms and approvals, and single sign-on. The Enterprise edition adds several organisations on one desk, each with its own branding and administration, and data-quality audit and synchronisation.

Arcus is available as Intertec's cloud service (SaaS) or as a dedicated installation in the UAE, another region, or the customer's own data centre.

### 1.3 Long (for an executive summary)

Use 1.2, then add, as relevant to the bid:

- **Editions:** Essentials, Professional and Enterprise; each includes everything in the one before. Agents are licensed by name (or as shared concurrent seats); requesters and portal users are free.
- **Arabic:** the portal, sign-in, the main dashboard and organisation administration are in Arabic with a right-to-left layout; other staff screens are in English today.
- **Security:** multi-factor authentication for staff, single sign-on with any OpenID Connect provider (for example Microsoft Entra ID), role-based access, strict separation between customers, signed and scanned releases.
- **Implementation:** a nine-phase method with fixed-price packages of 12, 30 or 55 days by edition (3 to 16 weeks), followed by 4 weeks of hypercare.
- **Support:** in English and Arabic, Gulf business hours, with Premium support 24×7 for critical issues (proposed terms).

### 1.4 Company

[OWNER: Management — legal name, year founded, offices, number of staff, certifications held by Intertec, financial statements policy, reference customers who agreed to be named.]

---

## 2. Deployment and hosting

| Question | Answer |
|---|---|
| What deployment models do you offer? | (1) **Intertec cloud service (SaaS)**, multi-tenant with strict separation between customers; (2) a **dedicated instance** of the SaaS for one customer (add-on); (3) a **dedicated installation** in a cloud region of the customer's choice (for example Microsoft Azure UAE North) or in the customer's data centre, on any Linux host with Docker. The same software runs in all of them. |
| Where is the SaaS hosted? | Amazon Web Services, region us-east-1 (N. Virginia, United States), including backups. For data residency in the UAE, we offer a dedicated installation in the UAE. *(DPP-04)* |
| Can data stay in the UAE? | Yes, with a dedicated installation in a UAE region or on the customer's premises. Note: the optional AI drafting feature currently sends redacted text to a model hosted in the US; it can be turned off for the customer. *(AI-08)* |
| What does an on-premises installation need? | A Linux server with Docker, the Arcus container images, a MySQL database (bundled or existing), outbound email (SMTP), and HTTPS in front. Sizing depends on agents and data volume. [OWNER: Engineering — publish the sizing table.] |
| Who operates a dedicated installation? | The customer (or Intertec under a separate managed-service agreement). Intertec supplies releases, documentation and support. |
| How are upgrades done? | SaaS: by Intertec, after a backup, with automatic rollback if the new release fails its health check. Dedicated: by the customer, with release notes and upgrade instructions; the current and previous two minor releases are supported (proposed, PAT-02). |
| Licensing models? | Subscription (SaaS and dedicated); perpetual licence plus annual maintenance (dedicated); non-production and standby licences; 30-day evaluation. |

---

## 3. Functional compliance matrix

Edition = the lowest edition that includes the item (ESS Essentials, PRO Professional, ENT Enterprise).

### 3.1 Incident management

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F1 | Log incidents from a form, email and portal | C | ESS | Agents log incidents in a full form; each new email to the support mailbox becomes an incident and replies are added to it; end users raise requests and follow incidents in the portal. |
| F2 | Categorisation and prioritisation (impact × urgency) | CF | ESS | Categories, impact and urgency set the priority; agents can override it with a mandatory reason. |
| F3 | Automatic assignment to teams | C | ESS | Assignment rules route new tickets by service, subcategory, organisation and category; rules can be tested before saving; team members take tickets from a team queue. |
| F4 | Major incident handling | C | ESS | Flag an incident as major, link child incidents, send stakeholder updates; a banner shows on the dashboard. |
| F5 | On-hold with reason | C | ESS | Pending with a reason and a next-action date. |
| F6 | Duplicate detection | C | ESS | Similar open tickets are suggested while typing; duplicates are linked and resolved with the original. |
| F7 | Automatic closure | CF | ESS | Resolved tickets close after a set period, with a reminder to the caller first. |
| F8 | Time tracking | C | ESS | Agents log time on tickets; report per agent and per ticket. |
| F9 | Attachments | C | ESS | Upload, download and delete files on any ticket. |
| F10 | AI categorisation of tickets | N | — | Not available. |
| F11 | Monitoring tools create incidents automatically | N | — | Not available today. |

### 3.2 Service requests and portal

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F12 | Service catalogue in a self-service portal | CF | ESS | End users choose a service and subcategory and describe the request in plain words. |
| F13 | Dynamic request forms | CF | PRO | Extra questions per service or subcategory (text, number, date, choice; optionally required). |
| F14 | Approvals (single and multi-level) | CF | PRO | Approval rules per subcategory, with levels and substitutes; approvers answer in the portal, the staff screens or by email link. |
| F15 | Requester sees status and target date | C | ESS | "My requests" with target dates; the requester can comment, add files, cancel, confirm the fix with a rating or reopen. |
| F16 | Knowledge base in the portal | C | ESS | Published articles, searchable, grouped by topic, with "Was this helpful?". |
| F17 | Portal in Arabic | C | ESS | Yes, with a right-to-left layout. |
| F18 | Self-registration | CF | ESS | People at an email domain the customer claims can create a portal account, proven by a mailed link. |
| F19 | Mobile access | P | ESS | The portal, the agent workspace and approvals work in a mobile browser and are tested on Android and iPhone screen sizes. Native iOS and Android apps are on the roadmap with a target of 2027 Q3. |
| F20 | Chatbot / virtual agent | N | — | Not available. |

### 3.3 Problem management

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F21 | Problem records linked to incidents | C | PRO | Yes. |
| F22 | Root-cause analysis and known errors | C | PRO | Root cause, workaround and solution fields; known errors created from the problem. |
| F23 | Trend analysis of recurring incidents | C | PRO | Problem trends by service, CI or category. |
| F24 | AI assistance for root cause | C | PRO | An AI-drafted root-cause analysis citing the evidence (related incidents, changes, CIs, logs); a person reviews and edits before saving; the model and the reviewer are recorded; personal data is removed before sending; can be turned off. |

### 3.4 Change management

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F25 | Standard, normal and emergency changes | C | PRO | Routine (standard), normal and emergency change types. |
| F26 | Required plans (implementation, rollback, test) | CF | PRO | Required per change type; the change cannot move on until they exist. |
| F27 | Risk assessment | CF | PRO | Weighted questions per change type give a 0–100 score; a high-risk routine change must go to the CAB. |
| F28 | CAB | C | PRO | Awaiting-CAB queue; decisions (approved, deferred, rejected) with meeting date, attendees, conditions and notes. |
| F29 | Change calendar, clashes and blackout windows | C | PRO | Month, week and day views, filters; clashes on the same CI or service and blackout windows are flagged. |
| F30 | Post-implementation review | C | PRO | Outcome, lessons, incidents caused, follow-ups; queue of reviews due. |
| F31 | Automatic approver selection per change type or service | P | PRO | CAB decisions record attendees; there are no automatic approver rules for changes. |
| F32 | Impact assessment from the CMDB | P | PRO | Calendar clash detection and the CI impact graph; no automatic impact score from the CMDB. |
| F33 | Retrospective (post-facto) changes | N | — | Not available. |

### 3.5 Configuration management (CMDB)

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F34 | CI classes and relationships | C | ESS | Servers, PCs, network devices, applications, databases, middleware, software, locations, documents and more, with relationships and history. |
| F35 | Impact analysis | C | ESS | Graph of what a CI depends on and what depends on it; export as PDF or PNG. |
| F36 | Import CIs | C | ESS | Import wizard (CSV or Excel) with column mapping, matching keys and a dry run. |
| F37 | Synchronisation with other systems | C | ENT | Sync sources keep CIs or people in step with another system's export; run on upload, with logs. Scheduled automatic runs are not available. |
| F38 | Data-quality audit | C | ENT | Audit rules and categories; failing records listed. |
| F39 | Automatic discovery | N | — | Not available; CIs come from the customer's discovery or asset tool by import or sync. |
| F40 | Whole-CMDB relationship map | P | ESS | Per-CI impact graph; no map of the whole CMDB at once. |

### 3.6 Service levels

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F41 | SLA targets per priority and request type | CF | ESS | Time to own and time to resolve per request type and priority, grouped in SLAs, applied through customer contracts. |
| F42 | Business hours and holidays | CF | ESS | Coverage windows and holidays per contract service; targets count working time only. |
| F43 | Warnings before a breach | CF | ESS | Notification rules on SLA thresholds (for example 75 % and 100 %). |
| F44 | SLA dashboard | C | ESS | Within target, at risk, breached; by team, priority and customer; drill down to tickets. |
| F45 | SLA dashboard for the customer's own users | N | — | Not available; the portal shows each request's target date. |
| F46 | SLA per configuration item | N | — | Not available. |

### 3.7 Knowledge

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F47 | Article lifecycle with review and approval | C | ESS | Draft, in review, published, retired; sending back needs a comment; authors cannot approve their own articles. |
| F48 | Periodic review | CF | ESS | Next review date set on approval (default 180 days). |
| F49 | Feedback on articles | C | ESS | One vote and comment per person. |

### 3.8 Reporting

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F50 | Dashboards | C | ESS | Home dashboard (volumes, SLA compliance, trends, categories) and overview dashboards for helpdesk, incident, problem, change, configuration and service management. |
| F51 | Ad hoc queries and saved reports | C | PRO | Saved queries over any record type: create, run, share, export. |
| F52 | Export to Excel, CSV, PDF | C | ESS | Any list or saved query, all pages, with a column picker. |
| F53 | Report templates and scheduled email reports | N | — | Not available; use dashboards and exported saved queries. |

### 3.9 Notifications and integration

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F54 | Configurable email notifications | CF | ESS | Rules on create, update, state changes, SLA thresholds, mentions and portal updates, with conditions on field values. |
| F55 | In-app notifications | C | ESS | A bell with unread count, for staff and end users. |
| F56 | Microsoft 365 mailbox | C | ESS | Email to ticket over IMAP with Microsoft 365 app-only sign-in (OAuth) or a mailbox password; outbound by SMTP. |
| F57 | Single sign-on | C | PRO | Microsoft Entra ID or any OpenID Connect provider. |
| F58 | LDAP / Active Directory synchronisation | N | — | Not available; people can be imported or kept in step with a sync source from an HR or directory export (ENT). |
| F59 | REST API / webhooks for customers | N | — | Not available today. [Product: change to R with a date if confirmed for the bid.] |
| F60 | Microsoft Teams / Slack | N | — | Not available. |

### 3.10 Administration, multi-organisation, languages

| # | Requirement | Code | Edition | Answer |
|---|---|---|---|---|
| F61 | Role-based access | C | ESS | Agent profiles, administrators, portal users and portal power users; lifecycle actions follow each user's rights. |
| F62 | Configuration without code | C | ESS | Administration screens for notifications, request forms, assignment rules, auto-close, change rules, service levels, business hours, knowledge, import and audit. |
| F63 | Several organisations / companies on one desk | C | ENT | Each with its own organisations, users, branding, email domains and administrators, kept strictly apart. |
| F64 | Branding | C | ESS | Product name, colour, logo and favicon (per organisation in ENT); light and dark themes. |
| F65 | Arabic interface for all users | P | ESS | Portal, sign-in, dashboard and organisation administration in Arabic (right to left); other staff screens in English. |
| F66 | Audit trail of record changes | C | ESS | History of who changed what and when on every record; sign-in audit recorded. |

### 3.11 Compliance with standards and regulations

A mapping of Arcus Service Desk to regulations and frameworks (for example UAE PDPL, NESA/IAS, ISO 27001 controls) is being prepared under `docs/compliance/`. Until it is merged, use:

| Topic | Source |
|---|---|
| UAE Personal Data Protection Law | DPP-01 (internal assessment); answer from DPP-03 and DPP-04 |
| Data processing terms and sub-processors | DPP-03 |
| Data residency | DPP-04 |
| AI data use | AI-08 |
| ITIL alignment | Incident, request, problem, change, knowledge, configuration and service-level management are covered as in section 3. Arcus is not certified by an ITIL accreditation body. [OWNER: Product — confirm before claiming any "ITIL-verified" status: none is held today.] |

---

## 4. Security answers

Short answers for RFP security sections, drawn from the existing security documents. For full questionnaires (CAIQ, SIG Lite), use the security questionnaire answer pack **SEC-23** (in review), which has the detailed answers and sources; keep both consistent.

| # | Question | Answer | Source |
|---|---|---|---|
| S1 | How do users sign in? | Single sign-on with any OpenID Connect provider (for example Microsoft Entra ID), or password plus multi-factor authentication. | 10-authentication-security; SEC-23 C1 |
| S2 | Is MFA supported / enforced? | Yes. Authenticator-app (TOTP) MFA with recovery codes, required for staff by default, or MFA from the customer's identity provider through SSO. Emergency (break-glass) accounts always need MFA. | SEC-23 C2; DPP-03 Annex B |
| S3 | Brute-force protection? | Sign-in is rate-limited per account and per address; after the limit, sign-in is blocked for 15 minutes. Password reset links are single-use and stored hashed. | `docs/security-review.md` #3 |
| S4 | Session security? | Server-side sessions with random 256-bit ids, a new id at every sign-in, an idle timeout (default 60 minutes) and a maximum length (default 12 hours); cookies are HttpOnly, Secure and SameSite; session data is encrypted at rest. | DPP-03 Annex B; SEC-23 C4 |
| S5 | Access control? | Role-based profiles enforced on every request, as the signed-in user; disabling a user or changing their rights signs them out everywhere. | SEC-23 C5–C6 |
| S6 | How are customers separated on the SaaS? | Every data request passes one enforcement point that limits it to the customer's own organisations; automated cross-customer leak tests run on every build. A dedicated instance or installation is available for full separation. | SEC-23 B4 |
| S7 | Encryption in transit? | HTTPS (TLS 1.2 or later) between users and the content delivery network edge. Between the edge and the server, traffic stays inside the cloud provider's network and is not yet encrypted; TLS on that hop is planned. **Do not answer "end-to-end TLS".** | DPP-03 Annex B drafting note; SEC-23 E1 |
| S8 | Encryption at rest? | Server disks, backups and disk snapshots are encrypted; secrets are kept in the cloud provider's parameter store with key-management keys. | SEC-23 E2 |
| S9 | Network protection? | The application server accepts web traffic only from the content delivery network; there is no SSH or other inbound access; the database and the service-management engine are not reachable from the internet. | DPP-03 Annex B; SEC-23 D2 |
| S10 | Secure development? | Code review and automated tests on every change; secret scanning, dependency and container-image vulnerability scanning, infrastructure checks and static analysis on every build — a build with a fixable critical or high vulnerability is blocked; software bills of materials kept; container images signed and verified before deployment. | `security/README.md` |
| S11 | Web application protections? | Input validation on every request, escaped queries, CSRF protection, strict Content-Security-Policy with no inline scripts, security headers, safe handling of uploaded files, spreadsheet-formula defusing on exports. | `docs/security-review.md` |
| S12 | Vulnerability patching times? | Critical within 7 days (72 hours if actively exploited), high 30 days, medium 90 days, low 180 days, from public disclosure. | PAT-03; LEG-05 §3.2 |
| S13 | Penetration testing? | An internal assessment against OWASP ASVS Level 2 and the OWASP API Top 10, and a pre-production security review, were done and their findings fixed. An independent penetration test has not been done yet. [OWNER: Security lead — planned date.] | SEC-23 F2 |
| S14 | Certifications (ISO 27001, SOC 2)? | Intertec is not certified today. The cloud infrastructure provider's certifications cover the hosting layer. [OWNER: Management — any plans.] | SEC-23 A2 |
| S15 | Backups? | Daily database and file backups, kept 90 days, plus daily disk snapshots kept 14 days; a fresh backup before every release. | LEG-05 §2 |
| S16 | Recovery objectives? | Recovery point at most 24 hours (daily backups). Recovery time: target to be confirmed by the disaster-recovery work. [OWNER: Cloud Operations.] | LEG-05 §2.6; SEC-23 H2 |
| S17 | Logging and audit? | Every API request is logged (without passwords or cookies); sign-ins, MFA events, break-glass use, staff access and AI requests are audited; record history shows who changed what. Log retention periods are being set. | SEC-23 G1–G2 |
| S18 | Intertec staff access to customer data? | No standing access in the application: support access is requested per case, approved by a second person, time-limited and logged (proposed; check its production status before answering). Server access only through the cloud provider's audited session manager. | SEC-23 D1–D2 |
| S19 | Security incident notification? | Personal-data breaches are notified to the customer without undue delay, within 24 hours of confirmation (proposed terms). | DPP-03 §6; LEG-05 §3.5 |
| S20 | Vulnerability disclosure? | A published vulnerability disclosure policy and a `security.txt` file (in review). | SEC-21 |
| S21 | Is customer data used to train AI? | No. The optional AI drafting feature sends redacted text to a model provider whose terms exclude training on it (Legal confirming); email addresses and phone numbers are removed first; a person reviews every draft; the feature can be turned off. | AI-08 |
| S22 | Data deletion at contract end? | A 30-day export window with a full export, then deletion from the live service within 60 days and a deletion certificate; backup copies expire after the retention period (proposed). | `docs/operations/contract-end.md` |
| S23 | Sub-processors? | The cloud hosting provider (also providing the AI model service) and the outgoing email provider; the full list is in the DPA. | DPP-03 Annex C |

---

## 5. Implementation, training and support answers

| Question | Answer | Source |
|---|---|---|
| Implementation methodology? | Nine phases (initiate, design workshops, configure, integrate, migrate, test, train, go-live, hypercare), each ending with named deliverables and a sign-off. | IMP-01 |
| Typical duration? | Essentials 3–5 weeks, Professional 6–10 weeks, Enterprise 10–16 weeks. | IMP-01, IMP-02 |
| Fixed price? | Yes: fixed-scope packages of 12, 30 and 55 Intertec days by edition, with a published list of deliverables and limits; extra work through a change-request process. | IMP-02, IMP-08 |
| Project templates? | Charter and plan, workshop agendas, solution design, RACI, RAID log, status report, UAT scripts, cutover runbook. | IMP-03, IMP-05, IMP-06 |
| Data migration? | People, organisations, teams, locations, CIs and software through the import wizard with a dry run and reconciliation. Open tickets and ticket history need a scripted load, quoted separately. | IMP-01 phase 5 |
| Testing? | System integration test by Intertec; user acceptance test by the customer with a library of 52 scripts. | IMP-05 |
| Training? | Administrator course (2 days), agent course (1 day, up to 12 people), train-the-trainer; agent and portal guides. | SUP-11, DOC-02 |
| Hypercare? | 4 weeks after go-live (2 weeks for Essentials), then handover to support. | SUP-07, IMP-02 |
| Support hours and channels? | Standard: Gulf business hours, portal and email. Premium: adds 24×7 for Severity 1 and a phone hotline, a named technical account manager and quarterly service reviews. (Proposed terms.) | SUP-01 |
| Response times? | Standard S1 2 business hours … S4 2 business days; Premium S1 30 minutes 24×7. (Proposed terms.) | SUP-01 §4 |
| Languages of support? | English and Arabic on every channel, with the same targets. (Proposed terms.) | SUP-04 |
| Service reviews? | Quarterly for Premium customers, with a report on tickets, targets, incidents, security and usage. | SUP-08 |
| Version support / end of life? | SaaS is always current. Dedicated installations: current and previous two minor releases supported; notice periods for end of support and end of sale. (Proposed terms.) | PAT-02, SUP-12 |
| Availability SLA? | No availability percentage or service credits are offered today; commitments cover backups, patching, maintenance notice and outage communication. | LEG-05 §7 |
| Documentation? | Agent and portal guides (English; Arabic in preparation), published on a versioned documentation site (planned). | DOC-02, DOC-08 |

---

## 6. Commercial answers

| Question | Answer |
|---|---|
| How is it licensed? | Per named agent (or shared concurrent seat), per edition. Requesters and portal users are free. Extra configuration items, AI actions and storage in packs. |
| What happens if we exceed a limit? | Administrators are warned at 80 % and 100 %; use may run 10 % over before new use pauses. Nothing stops without warning. |
| What happens if the licence expires? | A grace period, then read-only; data is never deleted by the licence. |
| Prices? | From the approved price list only (GTM-06 prices are drafts until Finance approves). [OWNER: Finance.] |
| Payment terms, currency? | [OWNER: Finance.] |
| Contract documents? | Order form, terms, service commitments schedule, support policy, data processing agreement (all in approval). |

---

## 7. Keeping the library current

- Re-check sections 3 and 4 against the feature catalogue and SEC-23 after every minor release; change the date at the top of section 3.
- When a policy is approved, remove "(proposed terms)" from the answers that cite it.
- Record each bid's new questions and the approved answers here within a week of submission.
