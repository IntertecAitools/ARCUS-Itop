# DPP-13: Personal data breach procedure

**Status: DRAFT — needs approval by the Data Protection Officer and the
Security lead (Legal to review the notification timelines).** Not legal
advice. Regulator deadlines must be checked against the PDPL Executive
Regulations and Data Office guidance in force at approval.

*Internal.* Version 0.1, 2026-12-03.

---

## 1. Purpose and scope

How Intertec detects, contains, assesses, records and reports a **personal
data breach** affecting:

* **Arcus SaaS** and Intertec-operated installations (for example IRAOPS),
  where Intertec is the **processor**: we notify the customer, who as
  controller decides on notifying the regulator and the people affected;
* Intertec's own data (customer contacts, billing, licence register), where
  Intertec is the **controller** and notifies the regulator itself; and
* **deployed** installations, only when the breach happens through Intertec
  (for example during support access) or through a product defect that
  Intertec must disclose.

A personal data breach is any breach of security that leads to the accidental
or unlawful destruction, loss, alteration, unauthorised disclosure of, or
access to, personal data. **Availability incidents count too**, for example
losing data that cannot be restored.

## 2. Roles

| Role | Who | Responsibility |
|---|---|---|
| **Incident lead** | On-call Security lead (deputy: Cloud Operations lead) | Runs the response, decides severity, keeps the timeline |
| **Data Protection Officer (DPO)** | [name] | Decides whether it is a personal data breach, the risk to people, and what notification is needed; owns the breach register |
| **Technical responders** | Cloud Operations and Engineering on call | Containment, evidence, root cause, fix |
| **Customer liaison** | Support lead (or account manager) | Sends customer notifications from the approved templates; single point of contact |
| **Legal** | [name] | Advises on obligations, regulator contact and wording; approves external statements |
| **Executive sponsor** | [name, for example CEO/CTO] | Approves notifications to regulators, the press, or many customers |

Each role has a named deputy. The contact sheet is kept in [location] and
checked every quarter.

## 3. Timeline

Clock **T0** = the moment anyone at Intertec becomes aware of a suspected
breach.

| By | Step |
|---|---|
| **T0 + 1 h** | Report to the incident lead (security channel or [phone]). Open a confidential incident record. Preserve evidence: do not wipe or rebuild servers before snapshots are taken |
| **T0 + 4 h** | Initial assessment: what happened, which installations and tenants, what data, still ongoing? Contain (revoke keys and sessions, block access, isolate the host). The DPO decides "**confirmed personal data breach**" (time **T1**) or "not a breach" (recorded with reasons) |
| **T1 + 24 h** | **Notify each affected customer (controller)**: the initial notice (template A). This is the DPA commitment (DPP-03 §6.1). Do not wait for full facts |
| **T1 + 72 h** | Detailed report to customers (template B): scope, data categories, numbers, likely consequences, measures taken, recommendations. Regulator notification where Intertec is controller (see §4) |
| Every 48 h until closed | Updates to affected customers |
| **Closure + 10 working days** | Post-incident review: root cause, lessons, actions with owners. Final report to customers. Breach register updated |

## 4. Regulator and data-subject notification

| Situation | Who notifies | To whom | When (to be confirmed by Legal) |
|---|---|---|---|
| UAE PDPL, Intertec is **processor** | The **customer** decides and notifies. Intertec helps | UAE Data Office; people affected where the breach may harm their privacy, confidentiality or security | PDPL Art. 9: on becoming aware, within the period in the Executive Regulations. **Intertec's 24 h notice exists so the customer can meet this** |
| UAE PDPL, Intertec is **controller** | Intertec (DPO, with Legal and the executive sponsor) | UAE Data Office; people affected | As above |
| Customer in **DIFC** or **ADGM** | The customer | Commissioner of Data Protection (DIFC) or Office of Data Protection (ADGM) | As soon as practicable, **within 72 hours** under those laws |
| Sector rules (health, banking, government) | The customer, plus Intertec under contract | Sector regulator | Per sector rule and contract |
| Criminal activity | Executive sponsor with Legal | Police or UAE Cybersecurity Council / aeCERT | As advised |

Intertec never notifies a customer's regulator or the customer's data
subjects for the customer unless the customer instructs it in writing.

## 5. Severity

| Level | Examples | Response |
|---|---|---|
| **S1 Critical** | Cross-tenant data exposure; database or backup exfiltrated; credentials or keys leaked and used; ransomware | All roles engaged at once; executive sponsor informed within 1 h |
| **S2 High** | One tenant's data exposed to an unauthorised party; attachment sent to the wrong recipient in bulk; AI provider incident affecting submitted data | Incident lead, DPO, responders; sponsor informed the same day |
| **S3 Moderate** | Single misdirected email with personal data; contained access by an authorised user beyond their role | DPO assessment; customer notified if the DPO decides it is a personal data breach |
| **S4 Low / near miss** | Blocked attack, no data accessed | Recorded; reviewed monthly |

## 6. Product-specific evidence sources

| Source | Where | Use |
|---|---|---|
| BFF request and audit logs | Container logs on the server (`docker compose logs bff`) | Who accessed what. AI requests (`rca_ai_request` lines) show what was sent |
| Engine change history | The engine database (object history) | What records changed, by whom |
| Session table | `bff_sessions` (encrypted) | Revoke sessions; count active sessions |
| CDN logs | CloudFront / Front Door (if enabled: **check, not on by default**) | Source IPs |
| Cloud audit trails | AWS CloudTrail; Azure Activity Log | Console and API actions on the infrastructure |
| Backups and snapshots | S3 / Azure Storage; EBS snapshots / VM backups | Restore; evidence of the state before the incident |

**Containment levers already in the product:** sign-out of all sessions (drop
rows in `bff_sessions`), disable a user, rotate secrets in SSM / Key Vault and
release again, turn AI off (`RCA_AI=off`, or per tenant
`RCA_AI_DISABLED_TENANTS`), turn email intake off, and roll back to the
previous release (`deploy.sh` does this automatically on a failed release).

## 7. Breach register

The DPO keeps one entry per suspected breach, **including those found not to
be breaches**: date and time found, T1, description, installations and
tenants, data categories, approximate number of people and records, risk
assessment, notifications sent (to whom, when), actions, and closure. Keep for
at least **[5] years**.

## 8. Notification templates

**Template A: initial notice to a customer (within 24 h of T1)**

> Subject: Security incident affecting your Arcus data: initial notice
> [Reference]
>
> On [date/time, GST] Intertec confirmed a security incident affecting
> personal data in your Arcus service. What we know now: [nature]. Data that
> may be affected: [categories]. Approximate scale: [number or "being
> determined"]. What we have done: [containment]. What we recommend you do:
> [actions, if any]. We will send a detailed report by [T1 + 72 h] and updates
> every 48 hours. Your contact: [name, email, phone].

**Template B: detailed report (within 72 h of T1)** adds: a timeline, root
cause (if known), data subjects and records affected per category, likely
consequences, measures taken and planned, and help offered for your own
notifications.

## 9. Tabletop exercise plan

| Item | Plan |
|---|---|
| Frequency | Before launch, then **every 6 months**, and after any major change to hosting or providers |
| Duration | 2 hours, plus 30 minutes of review |
| Participants | Every role in §2 and deputies; one customer success person playing "the customer" |
| Facilitator | DPO or an external facilitator; one note-taker |
| Output | Timeline against §3; gaps found; action list with owners; procedure updated within 2 weeks |

**Scenarios (rotate through them):**

1. **Cross-tenant exposure.** A bug in tenant scoping lets a portal user of
   tenant A see tickets of tenant B for 3 days before a customer reports it.
   Tests detection from a customer report, log analysis across tenants,
   notifying several controllers, and the hotfix and patch timeline (PAT-03).
2. **Leaked secret.** The engine's service-account password or the Bedrock
   key is found in a public repository. Tests secret rotation, checking for
   misuse, and deciding whether it counts as a personal data breach.
3. **Backup exposure.** The S3 backup bucket's policy is changed by mistake
   and becomes readable from outside. Tests cloud audit trails, scope (90 days
   of dumps), and controller notification at scale.
4. **AI provider incident.** The AI provider reports an incident affecting
   prompts in our region. Tests what was sent (the audit log), the redaction
   evidence, and the customer notice.
5. **Ransomware on a deployed customer's server during hypercare.** Tests
   roles when the customer is the operator and Intertec only had support
   access.

**Inject timeline for scenario 1:** at 0:00 the customer reports. At 0:20,
logs show 40 cross-tenant reads. At 0:45, a second tenant is found. At 1:10,
a journalist asks. At 1:30, the fix is ready but not yet tested.

## 10. Review

Reviewed after every S1 or S2 breach, after every tabletop, and at least once
a year.
