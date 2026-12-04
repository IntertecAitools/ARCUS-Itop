# OPS-11: Platform change management — changes are raised as Arcus change requests

**Status: DRAFT — needs approval by the Cloud Operations lead and the
Engineering lead.** Version 0.1, 2026-12-04. *Internal; §8 is the
customer-facing summary.*

## 1. Rule

**Every change to a production installation that Intertec operates (the
Intertec SaaS on AWS, IRAOPS on Azure, and customer installations under
managed operations) is raised, assessed, approved and closed as a change
request in Arcus itself** — the Intertec internal Arcus tenant — before it
is made. We run our own platform on our own product ("eat our own cooking"),
so the change records are the evidence auditors and customers ask for.

The pipeline's manual approval (CodePipeline / Azure DevOps) and the
maintenance-window rules ([maintenance-windows.md](maintenance-windows.md))
still apply; the change request is the record those approvals point to.

## 2. What counts as a change

| In scope (needs a change request) | Not a change |
|---|---|
| Deploying a release (feature, maintenance, hotfix) | Reading logs, metrics, dashboards |
| Terraform / infrastructure changes (`deploy/aws`, `deploy/azure`) | Running the documented read-only health checks |
| Settings changes in SSM / Key Vault / settings files | Restore drills into a separate project that do not touch production (they get a record in the DR log) |
| Database changes made by hand; data fixes | Work in development, test or staging (unless it shares production resources) |
| Certificate and secret rotation | Customer administrators' own configuration in their tenant (their responsibility) |
| Emergency access to the engine console | |
| Licence installs on a deployed installation under managed operations | |

## 3. Change types (same as in the product)

| Arcus change type | Used for | Approval |
|---|---|---|
| **Routine** (standard) | Pre-approved, repeatable, low risk: a maintenance release through the pipeline, certificate renewal, a documented secret rotation. The list of routine changes is kept in §7 | Pre-approved; the change request is still raised and closed, no CAB |
| **Normal** | Feature releases, infrastructure changes, settings that change behaviour, manual data fixes | Change Approver (Cloud Operations lead or delegate) after review; CAB for high risk score |
| **Emergency** | Hotfix for a Severity 1 incident or a Critical/High vulnerability (PAT-03), emergency console access | Emergency CAB: any one of the Cloud Operations lead, Engineering lead or Security lead, by phone/chat; record within 1 business day |

The risk questionnaire in the product decides when a routine change must be
raised as normal.

## 4. Steps

1. **Raise** the change in the Intertec Arcus tenant (Changes → New):
   service *Arcus platform — <installation>*, the CIs affected (servers,
   databases, pipeline), type, description, the release or PR link.
2. **Plans** on the CAB & plans tab: implementation, rollback (the PAT-01 §5
   rollback step), test (health checks, smoke test), and the risk
   questionnaire. Planned start and end inside the maintenance window.
3. **Approve**: the Change Approver records the decision (CAB for high
   risk). For releases, the release notes and the SEC-01 §7 security review
   are attached.
4. **Notify** customers per the maintenance-window notice periods.
5. **Implement**: the pipeline approval is given only with an approved
   change request; the approver writes the change reference in the
   approval comment (for example `C-000123`).
6. **Monitor and finish**: health checks pass; outcome recorded (successful,
   rolled back, failed).
7. **Post-implementation review** for every failed or rolled-back change and
   every emergency change (PIR due list).

## 5. Linking to incidents and problems

A change that causes an incident is linked to that incident; recurring
change-related incidents open a problem. The change calendar shows planned
platform changes so on-call engineers see them.

## 6. Evidence and reporting

- Monthly, the Cloud Operations lead exports the closed platform changes
  (Changes list → filter service "Arcus platform" → Export) and compares
  them with the pipeline executions and Terraform applies of the month:
  every execution must have a change reference. Differences are incidents
  of the process and are reviewed. The export goes into the evidence pack
  (CMP-10).
- KPIs: number of changes by type, % successful, % emergency, changes
  without a record (target 0).

**[OWNER: Cloud Operations lead — set up the "Arcus platform" services and
CIs in the Intertec tenant, start raising records, and keep one month of
records (with the pipeline comparison) as the first evidence. The readiness
item stays "Partly" until that month exists.]**

## 7. Routine (pre-approved) changes

| Change | Conditions |
|---|---|
| Maintenance release through the pipeline | PAT-01 §2 checks green; inside the window |
| TLS certificate renewal | Same names; automated or documented procedure |
| Secret rotation per the documented procedure | Not the session secret (that one signs everyone out: normal change) |
| OS security patches on the hosts | From the vendor repository; host rebooted inside the window |

## 8. Customer-facing summary

> Every change to the Arcus platforms we operate is raised, risk-assessed
> and approved as a change request in Arcus itself before it is made, and is
> deployed through a pipeline that requires a second person's approval.
> Emergency changes follow an expedited approval and are reviewed
> afterwards. Change records are kept as audit evidence.

## Review

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First draft | **[pending: Cloud Operations lead, Engineering lead]** |
