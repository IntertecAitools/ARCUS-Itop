# DPP-11: Just-in-time staff access to customer data

**Status: application control BUILT (off by default, `STAFF_ACCESS=open`);
this procedure is a DRAFT — needs approval by the Data Protection Officer,
the Security lead and the Cloud Operations lead.** Nothing in AWS or Azure
has been changed; §4 proposes the cloud-side steps.

*Internal; §6 is the customer-facing summary.* Version 0.1, 2026-12-04.

---

## 1. The rule

Intertec staff look at a customer's data only when a ticket needs it, with
another person's approval, for a limited time, and every action is logged.
There is no standing access to customer data for anyone, except the
break-glass accounts in §5.

## 2. The ways staff could reach customer data

| Path | Control | Status |
|---|---|---|
| **The application**, as a platform operator (`PLATFORM_LOGINS`) on a customer's site | Just-in-time grants in the BFF (§3) | Built; turn on with `STAFF_ACCESS=jit` |
| **The server** (AWS: EC2 via Session Manager; Azure: VM) — containers, logs, files | Time-limited cloud role with approval (§4) | Proposed |
| **The database** (MySQL on the server) | Only through the server path; no network listener outside the host | Already so (`deploy/aws/terraform/main.tf`: only the web port is open, to CloudFront) |
| **Backups** (S3 / Azure storage) | Same cloud role; restores only under the DR runbook | Proposed |
| **The service-management engine's own admin screens** | Not exposed to the internet (the BFF is the only client) | Already so |

## 3. In the application (built)

With `STAFF_ACCESS=jit` (see `backend/README.md`, "Just-in-time staff
access"):

1. The operator asks for access on the platform address: customer, reason
   (the ticket number), duration (1–8 hours by default).
2. A second operator approves or denies. Nobody can approve their own request.
3. Access works on that customer's site only, until it expires or is revoked.
4. Logged: the request, the decision, the revocation (with the whole grant),
   and **every API request made under the grant** (`staff_access_use`).
   Grants are kept permanently in the BFF database.

**To switch it on in production:** name at least two platform operators,
set `STAFF_ACCESS=jit` in the production settings (SSM `prod-env`) and
release. *Needs the owner's go-ahead: it changes production.*

**Not built yet (follow-ups):** a screen for the grants (the API is complete;
operators use it from the browser console or `curl` today); a notification
to the approver when a request is waiting; showing customers their own grant
history.

## 4. On the cloud (proposed, not applied)

**AWS**

* Remove standing human access to the production account's EC2 / SSM / S3
  backups. Create an IAM Identity Center permission set
  `ArcusProdSupport` (SSM Session Manager to the server, read on the backups
  bucket) with a **session duration of 4 hours**, assigned only through
  AWS's temporary elevated access (TEAM) or an equivalent approval flow:
  requester ≠ approver, reason with ticket number required.
* Session Manager: turn on session logging to a dedicated S3 bucket/CloudWatch
  log group, encrypted, retained 1 year; CloudTrail already records the
  `StartSession` calls.
* Alarm on any `StartSession` outside an approved window (EventBridge rule on
  CloudTrail → the ops SNS topic from BKP-06/HA-13).

**Azure** (IRAOPS): the same with Privileged Identity Management (PIM)
eligible assignments on the resource group (max 4 hours, approval required,
justification required) and Bastion session recording.

These are changes to production cloud accounts: they need the Cloud
Operations lead's approval and a change record before anyone applies them.

## 5. Break-glass

The BFF's break-glass sign-in (`BREAK_GLASS_LOGINS`) and the AWS account root
remain for emergencies only. Every request a break-glass session makes is
already written to the sign-in audit log. Use is reviewed by the Security lead
within 1 business day.

## 6. Customer-facing summary

> Intertec staff do not have standing access to your data. When a support
> case needs it, an engineer requests access for that case, a second person
> approves it, the access ends automatically after a few hours, and
> everything done with it is logged. We can provide the access log for your
> organisation on request.

*(Publish only once `STAFF_ACCESS=jit` is on in production and §4 is in
place.)*
