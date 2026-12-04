# Quarterly access reviews (SEC-20, DPP-11)

One file per quarter, `<yyyy>-Q<n>.md`, written by the Security lead in the
first week of the quarter, covering the quarter before. Procedure:
[SEC-20 §5](../../policies/SEC-20-server-access.md) (server access) and
[DPP-11](../../policies/DPP-11-staff-access.md) (staff access to customer data in the application).

No review has been recorded yet: the first is due in the quarter after
SEC-20 goes live.

## Template

```markdown
# Access review <yyyy>-Q<n>

Reviewer: <name>    Date: <yyyy-mm-dd>    Period: <first day> to <last day>
Report: server-access.ps1 -Report -Days 90 (output attached / pasted below)

| Check | Result | Notes |
|---|---|---|
| Every grant has a ticket, an approver ≠ requester, a reason | pass / fail | |
| Recordings sampled (ids) match their tickets; no data copied out | pass / fail | |
| Eligible list matches current need (leavers, movers removed) | pass / fail | |
| No sessions outside the JIT role (CloudTrail StartSession) | pass / fail | |
| No grants still open | pass / fail | |
| Break-glass uses, each approved afterwards | pass / fail / none | |
| In-application staff access (DPP-11): grants and their tickets | pass / fail | |

## Findings

| # | Finding | Owner | Due | Ticket |
|---|---|---|---|---|
```
