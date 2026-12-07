# SEC-20: Administrative access to the production server

> **Status: DRAFT.** Owner: Cloud Operations lead; approvers: Security lead,
> Data Protection Officer. Internal. The controls are written in Terraform
> (`deploy/aws/terraform/jit-access.tf`, `server_jit_access_enabled`) and **not
> applied**; section 6 is the go-live.

## 1. Scope

Shell access to the SaaS production server (`<project>-server`, AWS). Access
to customer data **inside the application** is a separate control:
[DPP-11 staff access](DPP-11-staff-access.md). Deployments do not need shell
access: they go through the pipeline, with its own approval.

## 2. Rules

1. **No standing access.** Nobody holds a right to open a shell on the server
   day to day. There is no SSH (no key, no port); the only way in is AWS
   Session Manager.
2. **Just in time, approved by a second person.** Access is for one ticket, for
   at most 8 hours, granted by someone other than the requester.
3. **MFA.** The JIT role can only be taken with MFA used within the last hour.
4. **Recorded.** Every session uses our session document, which streams
   everything typed and shown to CloudWatch Logs `/<project>/server-sessions`,
   encrypted with our own KMS key, kept 365 days. Sessions end after 20
   idle minutes and at most 60 minutes.
5. **Visible.** Every session start e-mails the notify list.
6. **Least privilege.** The JIT role may open sessions on the production
   server only, with the recorded document only. It cannot change AWS resources.
7. **Reviewed quarterly** (section 5).

## 3. Who

| Role | Who | Notes |
|---|---|---|
| Eligible engineers | named IAM users in `server_jit_principals` | Changes to the list are a Terraform change, approved by the Cloud Operations lead |
| Approvers | Cloud Operations lead, Security lead, the on-call lead | Never for their own access |
| Reviewer | Security lead | Quarterly review |

## 4. Procedure

**Request.** The engineer opens or names a ticket (incident, change, or
problem) saying why shell access is needed and for how long.

**Approve.** The approver checks the ticket and runs:

```powershell
.\deploy\aws\scripts\server-access.ps1 -Grant -Requester jane.doe -Ticket INC-1234 -Hours 2 -Reason "disk full on /var"
```

The script refuses self-approval and people not on the eligible list. It
gives the requester an inline policy, `arcus-jit-INC-1234`, that allows the JIT
role for that ticket only and stops working at the expiry time. The approver
pastes the script's output into the ticket.

**Connect.** The requester runs (MFA code prompted):

```powershell
.\deploy\aws\scripts\server-access.ps1 -Connect -Ticket INC-1234
```

The session is named `<requester>-<ticket>`, so the recording and the e-mail
show which ticket it served.

**Finish.** When the work is done, the requester notes what was done in the
ticket; the approver (or anyone) revokes early:

```powershell
.\deploy\aws\scripts\server-access.ps1 -Revoke -Requester jane.doe -Ticket INC-1234
```

Expired grants have no effect, but are removed weekly (`-Cleanup`) to keep
IAM tidy.

**Emergency (Sev 1, no approver reachable in 15 minutes).** The break-glass
procedure: the AWS account administrator grants access and the incident lead
approves afterwards; the review below checks every such case.

## 5. Quarterly access review

In the first week of each quarter the Security lead runs:

```powershell
.\deploy\aws\scripts\server-access.ps1 -Report -Days 90
```

and checks, recording the result in `docs/compliance/access-reviews/<yyyy>-Q<n>.md` (template: [README](../compliance/access-reviews/README.md)):

1. Every grant has a ticket, an approver other than the requester, and a
   reason; every session started under a grant.
2. Sample at least three recordings (all of them if fewer): the commands
   match the ticket; no customer data was copied out.
3. The eligible list (`server_jit_principals`) still matches people who need
   it; leavers and movers are removed.
4. No one outside the JIT role started a session on the server (the report
   lists only JIT sessions: also check CloudTrail `StartSession` for the
   instance by other principals).
5. No grants are still open.

Findings become tickets with an owner and a date.

## 6. Going live

1. `server_jit_access_enabled = true` and `server_jit_principals = [ ... ]` in
   `terraform.tfvars`; `terraform plan`; review; apply.
2. Check that a CloudTrail trail records management events in the account
   (the session alert and `-Report` depend on it).
3. Test with one engineer and one approver: grant, connect, see the e-mail
   and the recording, revoke, check a second connect fails.
4. The account administrator removes `ssm:StartSession` on this instance from
   every other IAM user, group and role (staff rights, old policies), so the
   JIT role is the only way in. Without this step the control is advisory.
5. Record the go-live and the test in the change ticket; the first quarterly
   review follows at the start of the next quarter.

## 7. Deployed installations

The customer owns access to its servers. Intertec's remote access follows
[DEP-05 remote access](../delivery/deployed/DEP-05-remote-access.md): the
customer grants it per session and may record it.
