# Incident process for Arcus itself

> **Status: DRAFT, needs approval** (readiness item OPS-05). Owner to confirm:
> the names, phone numbers and response times marked _to confirm_.

This is what we do when **Arcus Service Desk itself** is down, slow, losing
data or exposed — for the Intertec installation (AWS) and IRAOPS (Azure).
It is not about the tickets our customers raise *inside* Arcus.

## 1. Severity levels

Pick the highest level that fits. When unsure, pick the higher one; it can
be lowered later.

| Level | What it means | Examples | Respond within | Customer update every | Fix or workaround target |
|---|---|---|---|---|---|
| **SEV1, critical** | Arcus is unusable for all or most customers, or data is lost or exposed | site down; sign-in fails for everyone; database corrupted; a security breach or leaked secret | 15 min, 24×7 | 30 min | 4 hours |
| **SEV2, major** | A main function is broken for many users, no workaround | tickets cannot be created; email intake stopped; notifications not sent; very slow for everyone; a backup failed twice | 30 min, 24×7 | 1 hour | 8 hours |
| **SEV3, minor** | A function is broken for some users, or a workaround exists | one report fails; one customer's SSO broken; a capacity alert at 85% | 4 business hours | daily | 5 business days |
| **SEV4, low** | Cosmetic or one user | wrong label; a capacity alert at 70% | 1 business day | on fix | next release |

Response and update times are _to confirm_ against the SLA in customer
contracts; the contract wins where it is stricter.

Any suspected **security incident or personal-data breach** is SEV1 until
shown otherwise, and also follows the security/breach procedure (legal
notification deadlines, e.g. UAE PDPL; owned by the policy pack).

## 2. Roles

One person can hold several roles in a small incident; in a SEV1 the
Incident Lead does **not** also do the fixing.

| Role | Does | Who (_to confirm_) |
|---|---|---|
| **On-call engineer** | Receives the alert, confirms it is real, opens the incident, starts fixing | weekly rota |
| **Incident Lead** | Owns the incident until closed: sets severity, runs the war room, decides (rollback, restore, failover), asks for help | on-call lead / engineering manager |
| **Communications Lead** | Writes and sends customer and internal updates on time, keeps the status page ([status-page.md](status-page.md): `arcus-status`) | support manager |
| **Subject experts** | Called in by the Incident Lead (database, AWS/Azure, iTop, security) | as needed |
| **Executive contact** | Told of every SEV1 within 1 hour; approves public statements about breaches | _to confirm_ |

## 3. Where alerts come from

- AWS: emails from the SNS topic `arcus-servicedesk-notify` (server status,
  capacity at 70 % / 85 %, backup failed or missing, synthetic sign-in check
  failed, certificate expiry, pipeline failed). IRAOPS: Azure Monitor action
  group emails.
- Customers: a ticket or call to Intertec support saying Arcus is down.
- Anyone in the team who notices something.

An alert is not yet an incident: the on-call engineer checks it (within the
response time above) and either opens an incident or notes why it was a
false alarm.

## 4. Step by step

1. **Detect and open** — On-call confirms the problem, opens an incident
   record (a ticket in our internal tracker, title `INC Arcus <date> <short
   description>`), sets the severity, and names the Incident Lead.
2. **Assemble (SEV1/SEV2)** — Incident Lead opens the **war room** (below)
   and calls the Communications Lead and any experts.
3. **First customer notice** — Communications Lead sends the first update
   within the "respond within" time (template A).
4. **Stabilise first, then repair** — prefer the fastest safe way to get
   customers working again:
   - a bad release → **roll back** (CodePipeline → History → Rollback;
     `deploy/aws/README.md`);
   - lost or corrupted data → **restore** the last good backup
     (`deploy/aws/README.md`, "Restoring a backup"); decide what data since
     the backup may be lost and tell customers;
   - server dead → reboot from the console; failing that, rebuild from the
     latest disk snapshot.
   Every decision and command goes in the war-room log with the time.
5. **Update** customers on the cadence in the table, even when there is
   nothing new ("still investigating, next update at …").
6. **Resolve** — when customers can work normally again: final notice
   (template C), watch for 1 hour (SEV1) before closing the war room.
7. **Review** — post-incident review (section 7).

## 5. War room

- **Channel:** a dedicated chat channel per SEV1/SEV2, named
  `#inc-arcus-YYYYMMDD-short`, plus a standing video bridge (_link to
  confirm_). Only incident work in it.
- **Log:** a pinned running log — time (UAE, GST), who, what was seen or
  done. This becomes the timeline in the review.
- **Check-ins:** the Incident Lead summarises status every 30 min (SEV1)
  or 60 min (SEV2): what we know, what we are trying, next update time.
- **Changes:** only one person changes production at a time, and says so in
  the channel before doing it. No unrelated deploys during an incident.
- **Hand-over:** after 4 hours, or at the end of a shift, the Lead hands over
  explicitly in the channel ("X is now Incident Lead").

## 6. Customer communication

- **Who:** only the Communications Lead sends customer updates. Engineers do
  not reply to customers directly about the incident.
- **Channels:** email to each customer's named contacts; status page or a
  banner on the sign-in page when available; phone call to key accounts for
  SEV1.
- **Content:** what is affected, since when (GST), what customers can do
  meanwhile, when the next update comes. No guesses about cause until known;
  no blame on suppliers; never include secrets, internal hostnames or other
  customers' names.
- **Languages:** English; Arabic for customers whose contract requires it.

**Template A — first notice**

> Subject: [Arcus] Service issue — <short description> — <SEV>
>
> Since <time GST> some users cannot <affected function>. We are working on
> it now. <Workaround, if any.> Next update by <time GST>.

**Template B — update**

> Subject: [Arcus] Update — <short description>
>
> Status: <investigating / fix in progress / monitoring>. What we know:
> <one or two sentences>. Next update by <time GST>.

**Template C — resolved**

> Subject: [Arcus] Resolved — <short description>
>
> The issue that began at <time GST> was resolved at <time GST>. <Any data
> customers must re-enter, or "No data was lost".> We will share a summary
> of the cause and what we are changing within <5 working days>.

## 7. Post-incident review

Required for every SEV1 and SEV2; optional for SEV3.

- **When:** meeting within 5 working days of resolution; written
  root-cause report within 5 working days for a SEV1 (as promised in
  Template C) and within 10 working days for a SEV2.
- **Who:** Incident Lead (writes it), the engineers involved, Communications
  Lead, product owner.
- **Blameless:** we look for what in our systems and process let the problem
  happen, not for whom to blame.
- **The report** (stored with the incident record):
  1. Summary: what happened, impact (customers, duration, data), severity.
  2. Timeline from the war-room log (detection, key decisions, resolution).
  3. Root cause and contributing causes ("five whys").
  4. What went well, what went badly (including the alerting: did we hear
     about it from monitoring before customers?).
  5. Actions: each with an owner and a due date, tracked as tickets until
     done.
- **Customer summary:** for SEV1 (and SEV2 when a contract asks), a short
  non-technical version sent by the Communications Lead.
- **Follow-up:** open actions are reviewed monthly until closed.

## 8. Records and measures

Keep for each incident: severity, start, detection, resolution times, the
log, the review. Report monthly: number of incidents per severity, time to
detect, time to resolve, actions open. These feed SLA reporting.

## 9. Keeping this process alive

- Review this document every 6 months and after every SEV1.
- Run a practice incident (e.g. restore a backup to a test server, or a
  simulated outage) at least twice a year.
