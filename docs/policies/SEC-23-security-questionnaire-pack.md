# SEC-23: Security questionnaire answer pack

**Status: DRAFT — needs approval by the Security lead (and Legal for §I and
§J).** Answers marked **[OWNER: …]** are company-level facts the code cannot
tell us; the named owner must fill them in before the pack is used. Answers
marked **(planned)** describe work not yet in production: say so to the
customer, do not present it as done.

*Customer-facing once approved (send as PDF or paste into the customer's own
questionnaire).* Version 0.1, 2026-12-04. Structured like the CSA CAIQ-lite /
SIG Lite domains. Every technical answer is verified against the repository
on 2026-12-04 and names its source, so it can be re-checked when the code
changes. Applies to the **Intertec-hosted SaaS** unless stated; dedicated
installations follow the customer's own hosting.

Never name the underlying engine in an answer: say "the service-management
engine".

---

## A. Governance and risk

| # | Question | Answer | Source |
|---|---|---|---|
| A1 | Do you have an information security policy approved by management? | **[OWNER: Security lead]** Product-level policies are drafted: patch targets (PAT-03), vulnerability disclosure (SEC-21), breach procedure (DPP-13), incident process (OPS-05). | `docs/policies/` |
| A2 | Are you certified (ISO 27001, SOC 2)? | **[OWNER: Management]** Not certified today. Our cloud provider's certifications (AWS: ISO 27001/27017/27018, SOC 1/2/3) cover the infrastructure layer. | — |
| A3 | Do you perform risk assessments? | A security self-assessment against OWASP ASVS Level 2 and the OWASP API Top 10 (SEC-11) and a pre-go-live review (2026-10) were done; findings are tracked to closure. | `docs/security/SEC-11-asvs-api-assessment.md`, `docs/security-review.md` |
| A4 | Named security owner? | **[OWNER: Management]** | — |

## B. Hosting and data location

| # | Question | Answer | Source |
|---|---|---|---|
| B1 | Where is customer data hosted? | AWS region **us-east-1 (N. Virginia, USA)** for the shared SaaS today. A dedicated installation can be hosted in the UAE (e.g. Azure UAE North) or on the customer's premises. | `deploy/aws/terraform/variables.tf`; DPP-04 |
| B2 | Where are backups stored? | Same AWS region: nightly database and file backups copied to S3 (kept 90 days), daily encrypted disk snapshots (14 kept). | `deploy/aws/terraform/main.tf`, `server.tf` |
| B3 | Sub-processors? | AWS (hosting, AI model via Amazon Bedrock), Microsoft 365 (outgoing email). Full list in the DPA. | DPP-03 |
| B4 | Is customer data separated between customers? | Yes. On the shared platform every data request passes one enforcement point that restricts it to the customer's organisations; another customer's record cannot be read, changed or found by guessing its id. Covered by automated cross-customer leak tests on every build. | `backend/src/platform/tenancy/scoped-client.ts`, `backend/test/tenancy.test.ts` |

## C. Identity and access (customer users)

| # | Question | Answer | Source |
|---|---|---|---|
| C1 | Single sign-on? | Yes: OpenID Connect (e.g. Microsoft Entra ID), per installation. | `backend/README.md` "Sign-in" |
| C2 | Multi-factor authentication? | Yes: from your identity provider via SSO, or Arcus's own authenticator-app (TOTP) MFA, which administrators can require. | same |
| C3 | Password rules and lockout? | Password complexity follows the service-management engine's password policy for the installation. Sign-in is rate-limited: 5 failures per account or 10 per address in 15 minutes, then a 15-minute block. Password reset links are single-use, 256-bit, stored hashed. | `docs/security-review.md` #3 |
| C4 | Session management? | Server-side sessions, 256-bit random ids, new id at every sign-in, idle timeout 60 min and absolute 12 h (configurable), cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Session data sealed at rest. | `deploy/aws/scripts/init-settings.ps1`, `docs/security-review.md` |
| C5 | Role-based access? | Yes: agent profiles, administrators, portal users and portal power users; the engine enforces each user's profiles and organisations on every request, as that user. | `docs/security-review.md` |
| C6 | Can access be removed immediately? | Yes: disabling an account, or changing its profiles or organisation, signs it out everywhere at once. | same |

## D. Privileged and staff access (Intertec)

| # | Question | Answer | Source |
|---|---|---|---|
| D1 | Do your staff have access to our data? | Not standing access. In the application, operators use just-in-time access: requested per support case, approved by a second person, limited in time, every action logged. **(Built; switched on in production after approval — check status before answering.)** Cloud-side time-limited access is **(planned)**. | DPP-11; `backend/src/platform/tenancy/staff-access.ts` |
| D2 | How is server access controlled? | No SSH; no inbound ports except the web port from the CDN. Server access only via AWS Systems Manager Session Manager under IAM. | `deploy/aws/terraform/main.tf` |
| D3 | Are admin actions logged? | Yes: sign-ins, MFA events, break-glass use, staff-access grants and their use, AI requests. AWS API calls are recorded by CloudTrail. | `backend/src/platform/auth/`, DPP-11 |
| D4 | Background checks, NDAs, security training for staff? | **[OWNER: HR]** | — |

## E. Encryption

| # | Question | Answer | Source |
|---|---|---|---|
| E1 | In transit? | HTTPS (TLS 1.2+) between users and the CDN (AWS CloudFront; HTTP redirected to HTTPS). **Between the CDN and the server the connection is HTTP inside AWS today; TLS to the origin is (planned)** — see SEC-11 finding. Outgoing email over TLS (STARTTLS required). | `deploy/aws/terraform/cdn.tf`, `backend/src/config/env.ts` |
| E2 | At rest? | Server disk (database, attachments) encrypted (EBS encryption); backups in S3 with server-side encryption (AES-256); disk snapshots encrypted; settings and secrets in SSM Parameter Store (KMS). | `deploy/aws/terraform/server.tf`, `main.tf` |
| E3 | Key management? | AWS KMS; licence and image-signing keys in KMS with named custodians. | `deploy/aws/terraform/licensing.tf`, `image-signing.tf` |

## F. Application security and development

| # | Question | Answer | Source |
|---|---|---|---|
| F1 | Secure development? | Code review on every change, automated tests in CI on every pull request (unit, API, browser journeys), dependency and image scanning with a release gate, SBOM per release, signed container images. | `.github/workflows`, `security/README.md` |
| F2 | Penetration testing? | Internal self-assessment against OWASP ASVS L2 / API Top 10 (SEC-11). **[OWNER: Security lead]** Independent penetration test: not yet done — planned before general availability. | SEC-11 |
| F3 | Vulnerability management? | Patch targets by severity (Critical 7 days, High 30, Medium 90; PAT-03). Builds with a fixable Critical/High vulnerability are blocked. | PAT-03, `security/README.md` |
| F4 | Vulnerability disclosure? | Yes: published policy and `/.well-known/security.txt` on every site. | SEC-21 |
| F5 | OWASP Top 10 protections? | Parameterised/escaped queries throughout, schema validation of all input, CSRF protection (SameSite + origin check), strict Content-Security-Policy, no inline scripts, security headers, CSV-formula defusing on export, uploads served as downloads with safe types. | `docs/security-review.md` |

## G. Logging and monitoring

| # | Question | Answer | Source |
|---|---|---|---|
| G1 | What is logged? | Every API request (method, route, status, time, request id; no passwords or cookies), sign-in audit, staff access, AI requests and usage. | `backend/src/app.ts` |
| G2 | Retention? | **[OWNER: Cloud Operations]** Container logs on the server are not yet rotated to a fixed period; proposed 30 days for application logs, 1 year for audit events (AI-08 raises the same point). | AI-08 |
| G3 | Monitoring and alerting? | Synthetic availability checks every 5 minutes, alarms for server health, backups and certificates **(built, being applied: BKP-06 / HA-13)**. | `deploy/aws/terraform/monitoring.tf` |

## H. Resilience

| # | Question | Answer | Source |
|---|---|---|---|
| H1 | Backups? | Nightly, plus before every release; copied to S3 and kept 90 days; daily disk snapshots kept 14 days. | `deploy/aws/` |
| H2 | RPO / RTO? | **[OWNER: Cloud Operations]** Today's architecture is a single server: RPO up to 24 h (nightly backup), RTO in hours (restore from snapshot). Targets to be confirmed by the DR work (wave 2). | `deploy/aws/terraform/server.tf` |
| H3 | Restore tested? | **[OWNER: Cloud Operations]** | — |

## I. Privacy

| # | Question | Answer | Source |
|---|---|---|---|
| I1 | DPA available? | Yes (draft, DPP-03). | DPP-03 |
| I2 | UAE PDPL? | Assessment drafted (DPP-01). | DPP-01 |
| I3 | Breach notification? | Procedure drafted (DPP-13): customers notified without undue delay. **[OWNER: Legal — confirm the committed hours]** | DPP-13 |
| I4 | Data deletion at contract end? | **[OWNER: Legal / Cloud Operations]** | — |

## J. AI

| # | Question | Answer | Source |
|---|---|---|---|
| J1 | Do you use AI on our data? | One optional feature, "Draft with AI" on problem records, through Amazon Bedrock. A person reviews every draft; nothing is saved automatically. Can be turned off per customer. | AI-08, AI-14 |
| J2 | Is our data used for training? | No — not by Intertec, and not by the AI provider under its terms. **[Legal confirms provider terms, AI-08]** | AI-08 |
| J3 | Personal data sent to the AI? | Email addresses and phone numbers removed before sending; log authors removed; private logs excluded by default. | `backend/src/modules/problems/rca-ai.ts` |
| J4 | Cost and abuse controls? | Per-customer monthly and daily token budgets, a per-user hourly limit, and spending alerts. | AI-15; `backend/src/platform/ai-budget/` |
| J5 | Quality? | Measured on a labelled sample before each AI change (AI-09). | `docs/ai/evaluation.md` |
| J6 | Responsible AI? | Statement aligned with UAE national AI guidance (AI-14). | AI-14 |
