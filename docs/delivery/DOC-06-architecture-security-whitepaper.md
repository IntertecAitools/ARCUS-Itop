# Arcus Service Desk — Architecture and security whitepaper

**Readiness item:** DOC-06 · **Version:** 0.1 draft, 2026-12-04 · **Status:
DRAFT — needs approval by the Intertec Security lead (and Legal for §9)
before it is given to customers.** Items marked **[OWNER: …]** are company
facts to be filled in; items marked **(planned)** are not in production yet
and must be described that way.

*Customer-facing.* For the security, risk and architecture teams evaluating
Arcus Service Desk. It summarises how the product is built, hosted and
secured. Detailed answers to standard questionnaires are in the security
questionnaire answer pack (SEC-23); this paper uses the same verified facts.

---

## 1. Summary

- Arcus Service Desk is an IT service management (ITSM) product: incidents,
  service requests, problems, changes, knowledge, service levels, a
  configuration management database (CMDB) and a self-service portal, in
  English and Arabic.
- It is offered as **SaaS** hosted by Intertec, as a **dedicated instance**
  (for example in a UAE region), or **deployed** on the customer's own
  servers.
- All data access goes through one application layer that signs people in,
  enforces permissions as the real user, and keeps each customer's data
  separate. The data store is never exposed to users or the internet.
- Security is built into development (peer review, automated tests,
  dependency and image scanning with a release gate, signed images, a threat
  model per component reviewed at every feature release) and into operations
  (encrypted storage, nightly backups, least-privilege access, change
  approval).

## 2. Architecture

```
 Browser (staff app / portal)
        │  HTTPS (TLS 1.2+)
        ▼
 CDN or customer TLS proxy ──► Web tier ──► Application layer (API) ──► Service-management engine ──► Database
                                (static app,   (sign-in, sessions,          (records, workflows,          (MySQL 8.4)
                                 headers)       permissions, tenancy,         SLA clocks)
                                                licensing, business rules)
                                                     │
                                                     ├─► Your identity provider (OpenID Connect)
                                                     ├─► Your mail server (SMTP out, IMAP in)
                                                     ├─► AI provider (optional)
                                                     └─► Webhooks / Microsoft Teams / REST API clients (optional)
```

| Layer | What it does |
|---|---|
| **Web tier** | Serves the single-page application and forwards API calls. Adds the browser security headers. The only component reachable from the network, and only through a TLS proxy. |
| **Application layer** | The only API the browser uses. Handles sign-in (password + MFA, or single sign-on), holds sessions server-side, decides what each person may do, separates customers on shared platforms, enforces the licence, applies business rules (dispatch, approvals, change governance, AI assistance). Calls the engine **as the signed-in person**, so every change is attributed to them. |
| **Service-management engine** | Stores every ticket, configuration item, contact, contract and attachment, and runs workflows and SLA clocks. It has no user interface exposed and no published network port: only the application layer can reach it, on an internal network with no route to the internet. |
| **Database** | MySQL 8.4, on the internal network only. Attachments are stored in the database. |
| **Backup** | Nightly consistent dumps of the databases and the engine's files. |

All components run as containers built and signed by Intertec, from one
code base. The same images run in every hosting option; product name,
branding and languages are settings.

### Hosting options

| Option | Where | Who operates it |
|---|---|---|
| **SaaS (shared)** | Intertec's cloud: AWS us-east-1 (N. Virginia, USA) today, behind Amazon CloudFront | Intertec |
| **Dedicated instance** | A separate installation for one customer, for example in Microsoft Azure UAE North, with its own data, secrets and backups | Intertec |
| **Deployed** | The customer's own virtual machines or Kubernetes cluster, on premises or in their cloud tenancy | The customer, optionally with Intertec managed operations |

Data residency options are in the data residency statement (DPP-04).

### Sizing

Measured with 50,000 tickets and 10,000 configuration items loaded: lists
and records answer in 0.1–0.45 seconds and the dashboard in 1–2.5 seconds.
One 4 vCPU / 8 GB server serves a Small installation (up to 50 agents). The
sizing guide gives Medium and Large tiers.

## 3. Identity and access

| Topic | How Arcus handles it |
|---|---|
| Single sign-on | OpenID Connect (Authorization Code with PKCE), e.g. Microsoft Entra ID, per installation or per customer |
| Multi-factor authentication | From your identity provider via SSO, or Arcus's own authenticator-app (TOTP) MFA, which can be required for all staff; 10 single-use recovery codes |
| Passwords | Complexity per the installation's policy; sign-in rate-limited (5 failures per account or 10 per address in 15 minutes, then a 15-minute block); reset links single-use, 256-bit, stored hashed |
| Sessions | Server-side, 256-bit random ids, renewed at sign-in, idle timeout 60 minutes and absolute 12 hours (configurable); cookie `HttpOnly`, `Secure`, `SameSite=Lax`; session data sealed at rest |
| Authorisation | Role-based: agents by profile (service desk, problem, change, configuration, service manager), administrators, portal users and portal power users. Every request is checked by the application layer and again by the engine as that user |
| Removing access | Disabling an account or changing its profiles signs it out everywhere at once |
| Break-glass | One emergency administrator account for when SSO is unavailable, with MFA; its use is logged |

## 4. Customer data separation (shared platforms)

On a shared platform, each customer (tenant) is mapped to its own
organisations. Every data request passes a single enforcement point that
restricts it to the caller's organisations; a record of another customer
cannot be read, changed, searched for or exported, even by guessing its id.
Automated cross-customer leak tests run on every build. Dedicated and
deployed installations are separated physically as well.

## 5. Data protection

| Topic | How Arcus handles it |
|---|---|
| In transit | HTTPS with TLS 1.2+ between users and the edge (HTTP redirected; HSTS). Outgoing mail requires TLS. On the Intertec SaaS, traffic between the CDN and the server stays inside AWS over HTTP today; **TLS to the origin is (planned)**. Deployed customers can encrypt every hop (hardening guide, SEC-22) |
| At rest | SaaS: server disks, snapshots and backups encrypted (AWS EBS encryption, S3 server-side encryption AES-256); settings and secrets in AWS Systems Manager Parameter Store under KMS. Deployed: disk encryption per the hardening guide |
| Keys | AWS KMS for platform keys; licence-signing and image-signing keys never leave KMS and have named custodians |
| Backups | Nightly and before every release; SaaS copies kept 90 days, daily disk snapshots 14 days; an immutable backup vault is available |
| Retention and deletion | Configurable retention rules; data-subject requests (export, erasure) supported; at contract end, a full export and certified deletion |
| Personal data | Processed under a Data Processing Agreement (DPP-03); UAE PDPL assessment (DPP-01) |

## 6. Application security

- **Input and output:** every API input is validated against a schema;
  queries to the engine use escaping helpers; output is escaped and text from
  records is never rendered as HTML; strict Content-Security-Policy with no
  inline scripts; frame embedding denied.
- **Request forgery:** `SameSite` cookies plus an origin check on every
  state-changing request.
- **Exports and files:** CSV exports neutralise spreadsheet formulas;
  uploads are limited in size and served back as downloads with safe types.
- **Errors and logs:** errors return plain messages without internal detail;
  request logs record method, route, status, timing and a request id, never
  passwords, cookies or request bodies.
- **API access:** the public REST API (OpenAPI 3.1) uses the OAuth 2.0 client
  credentials flow; client secrets are stored hashed and shown once; access
  tokens are short-lived and bound to a customer and scopes. Outgoing
  webhooks are signed (HMAC-SHA256 with a timestamp) and never sent to
  internal network addresses.

## 7. Secure development

Arcus is developed under a written secure development policy (SEC-01):

- every change is peer-reviewed and passes automated unit, API and browser
  tests before merge;
- static analysis, secret scanning, dependency scanning and container image
  scanning run on every build; a fixable Critical or High vulnerability
  blocks the build;
- each component has a threat model, reviewed at every feature release, and
  each release receives a recorded security review before a second engineer
  approves it for production;
- releases ship with a software bill of materials (SBOM) and signed
  container images;
- security self-assessment against OWASP ASVS Level 2 and the OWASP API
  Security Top 10 (SEC-11). **[OWNER: Security lead] An independent
  penetration test is planned before general availability.**

Vulnerabilities are fixed to published targets: Critical within 7 days,
High within 30, Medium within 90. A vulnerability disclosure policy and
`/.well-known/security.txt` are published on every site.

## 8. Operations

| Topic | How Arcus handles it |
|---|---|
| Server access (SaaS) | No SSH and no inbound ports except the web port from the CDN. Administrative access only through AWS Systems Manager Session Manager under IAM; AWS API calls recorded by CloudTrail |
| Staff access to customer data | No standing access. Just-in-time access per support case, approved by a second person, time-limited, every action logged **(built; confirm production status before stating as live)** |
| Change management | Every production change is raised and approved as a change request in Arcus itself and deployed through a pipeline with a manual approval by a second person; failed deploys roll back automatically |
| Releases | Feature releases about every four weeks, maintenance and security fixes in between, applied in a published maintenance window; breaking changes announced 90 days ahead |
| Monitoring | Availability checks every 5 minutes; alarms for server health, backups and certificates; a status page |
| Incidents | A documented incident process and breach procedure; customers are notified of personal-data breaches without undue delay **[OWNER: Legal — committed hours]** |
| Disaster recovery | Restore from backup onto a clean server with a scripted, drill-tested procedure; RPO and RTO per the hosting option **[OWNER: Cloud Operations — published targets]** |

## 9. AI features

AI is optional (Professional and Enterprise) and off unless enabled per
customer. Today it drafts root-cause analyses for problem records, using
Amazon Bedrock (or a customer-hosted model on deployed installations). A
person reviews every draft and nothing is saved automatically. Email
addresses and phone numbers are removed before sending, private notes are
excluded by default, and neither Intertec nor the AI provider uses customer
data to train models **[Legal confirms provider terms]**. Per-customer
budgets and per-user limits cap use. See the AI data statement (AI-08) and
the responsible AI statement (AI-14).

## 10. Compliance

Arcus is not certified today **[OWNER: Management — certification plan]**.
The cloud infrastructure provider's certifications (ISO 27001, 27017,
27018; SOC 1/2/3) cover the hosting layer of the SaaS. Control mappings for
the UAE Information Assurance Regulation, Dubai ISR, Abu Dhabi ADHICS,
Central Bank of the UAE outsourcing rules and DIFC / ADGM / KSA data
protection are available on request, with their gaps stated.

## 11. Shared responsibility

| Area | Intertec (SaaS / dedicated) | Customer |
|---|---|---|
| Application security, patching, backups, monitoring | ✓ | — |
| Hosting infrastructure | ✓ (cloud provider for the physical layer) | — |
| Users, profiles, access reviews, SSO and MFA configuration | Provides the controls | ✓ |
| Data entered, its classification and retention choices | — | ✓ |
| Deployed installations: OS, network, storage, backups off-server, hardening | Guidance (SEC-22), optional managed operations | ✓ |

## Related documents

Security questionnaire pack (SEC-23) · Secure development policy summary
(SEC-01 §10) · Hardening guide (SEC-22) · Data residency (DPP-04) · Data
Processing Agreement (DPP-03) · AI data statement (AI-08) · Customer DR
runbook (DOC-05) · Service description per edition (LEG-04).

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First draft from the code on `main` and SEC-23 | **[pending: Security lead; Legal for §9]** |
