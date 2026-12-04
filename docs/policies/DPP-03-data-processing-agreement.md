# DPP-03: Data processing agreement (template) and sub-processor list

**Status: DRAFT — needs approval by Legal and the Data Protection Officer.**
This is a template for Legal to review and adapt. It is not legal advice and
must not be signed in this form. Square brackets mark choices or blanks.

*Customer-facing once approved.* Version 0.1, 2026-12-03. The sub-processor
facts were taken from the deployment configuration in `deploy/` and
`backend/src/config/env.ts`.

---

## DATA PROCESSING AGREEMENT

This Data Processing Agreement ("**DPA**") forms part of the agreement between
**[Intertec entity]** ("**Intertec**", the processor) and **[Customer legal
name]** ("**Customer**", the controller) for the Arcus service ("**Service**"),
made up of the Order Form, the Terms of Service and this DPA (together, the
"**Agreement**").

### 1. Definitions

Terms such as *personal data*, *processing*, *controller*, *processor*, *data
subject* and *personal data breach* have the meanings given in UAE Federal
Decree-Law No. 45 of 2021 on the Protection of Personal Data ("**PDPL**").
Where another data protection law applies to the Customer (for example DIFC or
ADGM law), that law's meanings also apply to the extent required.
"**Customer Personal Data**" means personal data in Customer Data that Intertec
processes for the Customer under the Agreement.

### 2. Roles and instructions

2.1 The Customer is the controller and Intertec is the processor of Customer
Personal Data.
2.2 Intertec processes Customer Personal Data only on the Customer's documented
instructions. Those instructions are the Agreement, this DPA, and the
Customer's configuration and use of the Service. Intertec will tell the
Customer if it believes an instruction breaks applicable law.
2.3 The subject matter, duration, nature and purpose of processing, and the
types of data and data subjects, are in **Annex A**.

### 3. Intertec's obligations

3.1 **Confidentiality.** Intertec ensures that the people it authorises to
process Customer Personal Data are bound by confidentiality.
3.2 **Security.** Intertec applies the technical and organisational measures in
**Annex B**. It may update them, provided that the overall level of protection
does not go down.
3.3 **Assistance.** Taking into account the nature of the processing, Intertec
gives the Customer reasonable help with: data subject requests (most can be
handled by the Customer's administrators in the Service); security; breach
notification; impact assessments; and consultation with the UAE Data Office or
another regulator. [Help beyond the Service's built-in functions may be charged
at the rates in the Order Form.]
3.4 **Data subject requests.** If Intertec receives a request directly from a
data subject about Customer Personal Data, it will pass it to the Customer
without undue delay and will not answer it except on the Customer's
instruction.
3.5 **Records.** Intertec keeps a record of its processing activities for the
Customer.

### 4. Sub-processors

4.1 The Customer gives general authorisation for Intertec to use the
sub-processors listed in **Annex C**.
4.2 Intertec will give at least **[30] days'** notice of any new or replacement
sub-processor, by [email to the Customer's notice contact / a notice in the
Service]. The Customer may object on reasonable data-protection grounds within
that period. The parties will then discuss it in good faith. If no solution is
found, the Customer may end the affected part of the Service and receive a
refund of prepaid fees for the remaining term.
4.3 Intertec imposes on each sub-processor data protection obligations that
are no less protective than this DPA, and remains responsible for its
sub-processors' performance.

### 5. Location and transfers

5.1 The locations where Customer Personal Data is stored and processed are in
**Annex C** and the Data Residency Statement (DPP-04).
5.2 **[Drafting note for Legal: SaaS production is currently in the United
States (AWS us-east-1), and AI drafting uses Amazon Bedrock in us-east-1.
Choose the PDPL Art. 22/23 basis and draft this clause accordingly, or change
it once hosting moves to the UAE.]**
5.3 Intertec will not move the primary storage location of Customer Personal
Data to another country without **[90] days'** prior notice.

### 6. Personal data breaches

6.1 Intertec will notify the Customer **without undue delay, and in any case
within [24] hours, after confirming** a personal data breach affecting
Customer Personal Data. It will give as much of the following as is known,
then add to it as more becomes known: the nature of the breach; the categories
and approximate number of data subjects and records; likely consequences;
measures taken or proposed; and a contact point.
6.2 Intertec's notification is not an admission of fault.
6.3 The Customer, as controller, decides whether to notify the regulator and
data subjects. Intertec's procedure is DPP-13.

### 7. Audits

7.1 Intertec will make available the information reasonably needed to show
compliance with this DPA. This includes its security documentation and
third-party certifications or reports where it has them.
7.2 The Customer may audit, at most **once a year**, with **[30] days'** notice,
during business hours, at its own cost, and under confidentiality. An audit
may also follow a personal data breach or a regulator's request. Audits of a
sub-processor's facilities are satisfied by that sub-processor's own
certifications (for example AWS and Microsoft ISO 27001 and SOC 2 reports).

### 8. Deletion and return

8.1 While the subscription is active, the Customer's administrators can export
Customer Data at any time.
8.2 When the Agreement ends, the Terms of Service apply: a grace period, then
read-only access, then **30 days** for export. After that, Intertec deletes
Customer Personal Data from the live Service. Backups expire on their normal
cycle, currently **up to 90 days** (backups) and **14 days** (disk snapshots).
Intertec does not restore deleted data from backups except to recover the
Service. On request, Intertec confirms deletion in writing.
8.3 Intertec may keep data only where the law requires it, and then protects
it under this DPA.

### 9. Liability and precedence

Liability under this DPA is subject to the limits in the Terms of Service,
except as those terms say otherwise for data protection breaches. On data
protection matters, this DPA prevails over the rest of the Agreement.

### 10. Term

This DPA lasts as long as Intertec processes Customer Personal Data.

---

## Annex A: Description of processing

| Item | Description |
|---|---|
| Subject matter | Hosting and operating the Arcus service desk for the Customer |
| Duration | The subscription term, plus the export and deletion periods in §8 |
| Nature | Storage, hosting, backup, display, search, email sending and receiving, optional AI-assisted drafting, support access |
| Purpose | Providing the Service, support, security and service improvement **without using Customer Data to train shared AI models** (see AI-08) |
| Data subjects | Customer staff and agents; end users and requesters; contacts of the Customer's suppliers and customers; anyone named in tickets |
| Data types | Identity and contact details; account data (login, password hash, MFA secret, SSO claims); ticket text, logs and attachments; CMDB records linked to people; audit history; technical logs (IP address, user agent, timestamps) |
| Special categories | Not required by the Service. They may appear in free text or attachments the Customer's users enter. The Customer controls what its users submit |

## Annex B: Technical and organisational measures (summary)

* **Access**: role-based profiles; multi-factor authentication required for
  staff; SSO with the Customer's identity provider; sessions with an idle
  timeout (default 60 minutes) and a maximum length (default 12 hours); session
  data encrypted at rest (AES-256-GCM).
* **Separation**: each customer's data is logically separated (multi-tenant
  organisation scoping) or held in a dedicated instance (add-on).
* **Encryption**: TLS in transit from the browser to the CDN edge; encrypted
  server disks. **[Drafting note: today the CDN reaches the server over plain
  HTTP inside the cloud provider's network (CloudFront `origin_protocol_policy
  = "http-only"`, Front Door `forwarding_protocol = "HttpOnly"`). Turn on TLS
  to the origin before this annex is published, or describe it accurately.]**
* **Network**: the origin accepts traffic only from the CDN; the engine is not
  reachable from the internet and only the BFF talks to it.
* **Software supply chain**: every build is scanned for secrets, vulnerable
  dependencies, infrastructure misconfiguration and code issues; images are
  signed and the signature is checked before deployment; SBOMs are kept.
* **Patching**: within the targets in the security patch policy (PAT-03).
* **Backups**: daily database and file backups, kept 90 days, plus daily disk
  snapshots kept 14 days; restores are documented.
* **Logging**: administrative and security events are recorded; AI requests
  are audited.
* **People**: confidentiality undertakings; least-privilege, time-limited
  production access; breach procedure (DPP-13).

## Annex C: Sub-processors

Taken from the deployment configuration on 2026-12-03. "Used" means
configured in that installation's settings. Legal must check each entity name
and the location against the contracts actually signed.

### C.1 Arcus SaaS (Intertec-hosted, production)

| Sub-processor | Service | Purpose | Data | Location | Source |
|---|---|---|---|---|---|
| Amazon Web Services | EC2, EBS, S3, Systems Manager, KMS, ECR, CloudWatch, SNS | Hosting, storage, backups, secrets, deployment notices | All Customer Data | **USA (us-east-1, N. Virginia)** | `deploy/aws/terraform/variables.tf`, `deploy/aws/README.md` |
| Amazon Web Services | CloudFront | HTTPS delivery and caching at the edge | Data in transit; static assets cached | Global edge network | `deploy/aws/terraform/cdn.tf` |
| Amazon Web Services | Amazon Bedrock (Anthropic Claude models) | Optional "Draft with AI" for root-cause analysis | Problem and incident text, with emails and phone numbers redacted | **USA (us-east-1)** | `deploy/aws/scripts/init-settings.ps1` (`RCA_AI_PROVIDER=bedrock`) |
| Microsoft (Microsoft 365, Entra ID) | Exchange Online SMTP and IMAP, OAuth | Sending notifications and password resets; email-to-ticket intake | Email addresses, names, message content | Per Intertec's Microsoft 365 tenant: **[to confirm]** | `deploy/aws/README.md` "Mail" |

Not sub-processors, but listed for transparency:
* **GitHub** (source code and build pipeline): no Customer Data.
* The **Customer's own identity provider** (for example Microsoft Entra ID)
  when the Customer turns on SSO: that is the Customer's own processor.
* **Anthropic PBC (Claude API)**: supported by the product
  (`RCA_AI_PROVIDER=anthropic`) but **not configured in SaaS production**. If
  Intertec ever enables it, it must first be added here with notice under
  §4.2.

### C.2 IRAOPS installation (Intertec-operated, Azure)

| Sub-processor | Service | Purpose | Data | Location |
|---|---|---|---|---|
| Microsoft Azure | Virtual Machine, managed disks, Storage (backups), Recovery Services vault, Key Vault | Hosting, backups, secrets | All Customer Data | **UAE North** |
| Microsoft Azure | Front Door | HTTPS delivery at the edge | Data in transit | Global edge network |
| Amazon Web Services | ECR, release pipeline | Delivering signed software images | **No Customer Data** (software only) | USA (us-east-1) |
| Amazon Web Services | Amazon Bedrock | Optional "Draft with AI" | Redacted problem and incident text | **USA (us-east-1)** (`deploy/azure/scripts/init-settings.ps1`) |
| Microsoft 365 | Mail (when configured) | Notifications, email intake | As C.1 | Per tenant **[to confirm]** |

### C.3 Deployed (customer-run) installations

Intertec uses no sub-processors. The Customer chooses its own hosting, mail
and (optionally) AI provider. Intertec processes Customer Personal Data only
during support or hypercare access, under a support data-processing addendum
based on this template (§§2–3, 6 and 8).

### C.4 Changes to this list

| Date | Change |
|---|---|
| 2026-12-03 | First draft |
