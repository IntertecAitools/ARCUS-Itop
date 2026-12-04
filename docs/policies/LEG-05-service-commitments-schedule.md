# LEG-05: Service commitments schedule

**Status: DRAFT — needs approval by Legal, the Support lead and the Cloud
Operations lead.** Not legal advice. On purpose, it gives **no availability
percentage** (uptime SLA) and no service credits. That is a commercial
decision still to be made.

*Customer-facing once approved, as a schedule to the Order Form.* Version 0.1,
2026-12-03. Each commitment was checked against what the system does today
(sources in square brackets, for the approvers). Remove those notes before
issuing.

---

## SERVICE COMMITMENTS SCHEDULE

This Schedule forms part of the Agreement for the Arcus service. It describes
what Intertec commits to do in running the Service (SaaS) or supporting the
Software (deployed). Section 6 says which parts apply to deployed
installations.

### 1. Support

1.1 Intertec provides support under the Support Policy (SUP-01) at the tier on
the Order Form: Standard or Premium. That policy sets out hours, channels,
severity levels and response targets.
1.2 Response targets are targets for Intertec's first response and updates.
They are not guarantees of resolution time.

### 2. Backup and restore (SaaS)

2.1 Intertec backs up Customer Data **daily**: a database dump and the
engine's files, stored separately from the production server. Backups are
kept for **90 days**. *[`backup_retention_days = 90`; S3 or Azure Storage
`daily/`]*
2.2 Intertec also keeps **daily snapshots of the server disk for 14 days**.
*[DLM policy / Azure backup vault]*
2.3 Intertec tests restoring from backup **at least [quarterly]** and keeps a
record of each test. *[Cloud Operations: no scheduled restore test is
recorded today. Set one up, or remove this clause.]*
2.4 Before every software release, Intertec takes a fresh backup. If the
release fails, the Service is automatically returned to the previous release.
*[`deploy/aws/server/deploy.sh`: backup before release, rollback on failed
health check]*
2.5 **Restore on request.** If Customer Data is lost or damaged through
Intertec's fault, Intertec restores it from the latest suitable backup at no
charge. Restores the Customer asks for for its own reasons (for example, a
user deleted records) are done on a reasonable-efforts basis and may be
charged at the rates on the Order Form. A restore applies to the whole
tenant's data at that point in time. *[Multi-tenant SaaS: a single-tenant
restore needs a manual procedure. Cloud Operations to confirm it is
feasible.]*
2.6 The recovery point is at most **24 hours** (daily backups). Intertec aims
to restore the Service within **[1 business day]** of a decision to restore.
*[Proposed targets, not tested yet.]*

### 3. Security

3.1 Intertec maintains the technical and organisational measures in Annex B of
the Data Processing Agreement.
3.2 **Vulnerabilities** are fixed within the target times in Intertec's patch
policy: critical 7 days (72 hours if actively exploited), high 30 days, medium
90 days, low 180 days, from public disclosure. *[PAT-03 §6]*
3.3 Every software release is scanned for known vulnerabilities, secrets and
misconfiguration before it can be deployed, and its images are signed and
verified on deployment. *[`security/README.md`]*
3.4 Staff accounts require multi-factor authentication. Single sign-on with
the Customer's identity provider is available in Professional and Enterprise.
*[`MFA_REQUIRED=staff`; SSO feature in `editions.ts`]*
3.5 **Security incidents** affecting Customer personal data are notified
within **24 hours** of confirmation, as in the DPA §6 and Intertec's breach
procedure. *[DPP-13]*
3.6 Penetration testing: *[Security lead: state frequency, for example yearly
by an independent firm, and whether a summary is shared. Remove if not yet
committed.]*

### 4. Maintenance and changes

4.1 **Planned maintenance** that may interrupt the Service is announced at
least **[5] business days** in advance to the Customer's administrators, and
scheduled in the maintenance window: **[Saturday 22:00–Sunday 02:00 Gulf
Standard Time]** (`docs/operations/maintenance-windows.md`). *[Proposed. Releases today go out when approved in the
pipeline.]*
4.2 Most releases cause no interruption, or one of a few minutes while
services restart. They still go in the maintenance window; maintenance
outside the window needs [10 business days'] notice and the Customer's
agreement in writing.
4.3 **Emergency maintenance** (for example, to fix a critical vulnerability)
may happen at any time, with as much notice as is practical.
4.4 Intertec may improve and change the Service, but will not materially
reduce the functionality of the Customer's edition during the term (Terms
§2.2). Material changes are announced in release notes.

### 5. Communications and status

5.1 Intertec notifies the Customer's administrators of unplanned outages that
affect the Service, by email *[and a status page: to be decided]*, with
updates at least every [2] hours during business hours until resolved.
5.2 For outages lasting more than [4] hours, Intertec sends a short incident
report within [5] business days.

### 6. Deployed installations

For Software run by the Customer:
* sections 1 (support) and 3.2 (vulnerability fixes, as fixed releases with
  security advisories) apply;
* sections 2, 3.1, 3.3–3.6, 4 and 5 do not apply. The Customer operates its
  own backups, security and maintenance. Intertec provides upgrade and backup
  documentation;
* Intertec supports the current release and the **[previous two minor
  releases]**. *[Product to confirm the support window.]*

### 7. What these commitments are not

This Schedule does not set an availability percentage and does not give
service credits. *[Legal and Product: add an availability SLA in a later
version if decided.]* Missing a target is not by itself a breach of the
Agreement. Repeated or serious failures may be escalated under the Support
Policy and, where material, dealt with under the termination clauses of the
Terms.
