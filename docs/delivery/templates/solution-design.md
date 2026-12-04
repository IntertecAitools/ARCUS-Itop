# <Customer> — Arcus Service Desk solution design

| | |
|---|---|
| Customer | `<Customer>` |
| Package / edition | `<Professional>` |
| Version | `<0.1>` · `<date>` · `<author>` |
| Status | `<Draft / For sign-off / Signed>` |
| Based on workshops | `<W1 … W12, dates>` |

*Write one section per workshop. For each item give the decision, the reason, and whether it differs from the product's standard set-up. Do not repeat the standard set-up in full: write "standard" and move on. The values themselves (team names, SLA minutes, form fields) go in the configuration workbook; this document says what was decided and why.*

---

## 1. Summary

*Half a page for the sponsor: what goes live, for whom, on what date, and the three or four decisions that matter most.*

## 2. Organisation and people *(W1)*

| Item | Decision | Reason | Std? |
|---|---|---|---|
| Organisations | | | |
| Locations | | | |
| Teams and team leads | see workbook sheet "Teams" | | |
| Agents at go-live | `<n>` named agents | | |
| Approvers | `<by role / requester's manager>` | | |
| People data source | `<import / sync source, owner, frequency>` | | |

## 3. Sign-in and access *(W2)*

| Item | Decision | Reason | Std? |
|---|---|---|---|
| Staff sign-in | `<SSO via <IdP> / password + MFA>` | | |
| End-user sign-in | | | |
| Allowed email domains | | | |
| MFA | | | |
| Break-glass accounts | `<n>, held by <roles>, tested <when>` | | |
| Staff profiles | see workbook sheet "Profiles" | | |

## 4. Incident *(W3)*

| Item | Decision | Reason | Std? |
|---|---|---|---|
| Categories | | | |
| Priority matrix | *(paste the impact × urgency table)* | | |
| Major incident | | | |
| On-hold reasons | | | |
| Auto-close | `<n> days after resolution, reminder at <n> days>` | | |
| Email to ticket | `<mailbox>` | | |

## 5. Service request *(W4)*

| Item | Decision | Reason | Std? |
|---|---|---|---|
| Catalogue | `<n>` request types: see workbook | | |
| Custom forms | `<list>` | | |
| Approvals | | | |
| Target dates | | | |

## 6. Problem *(W5)*

## 7. Change *(W6)*

| Item | Decision | Reason | Std? |
|---|---|---|---|
| Change types and required plans | | | |
| Risk questions and score bands | | | |
| CAB | `<members, rhythm>` | | |
| Blackout windows | | | |
| Post-implementation review | | | |

## 8. Knowledge *(W7)*

## 9. Service levels *(W8)*

| Priority | Response target | Resolution target | Business hours | Warnings to |
|---|---|---|---|---|
| P1 | | | | |
| P2 | | | | |
| P3 | | | | |
| P4 | | | | |

Holidays and special hours: `<public holidays, Ramadan hours>`

## 10. Assignment and notifications *(W9)*

## 11. Configuration items *(W10)*

| CI class | Source | Owner | Refresh | Relationships tracked |
|---|---|---|---|---|
| | | | | |

## 12. Reporting *(W11)*

| Role | Dashboard / saved query | Export |
|---|---|---|
| | | |

## 13. Branding, portal and languages *(W12)*

## 14. Integrations

| Integration | Customer provides | Settings | Test |
|---|---|---|---|
| Single sign-on | | | |
| Email to ticket | | | |
| Outbound mail | | | |
| Sync sources | | | |
| Own web address | | | |

*Secrets (client secrets, mailbox passwords) are never written here: name who holds them (credentials hand-over record).*

## 15. Data migration

| Data | Source | Volume | Mapping sheet | Trial loads | Cut-off rule |
|---|---|---|---|---|---|
| People | | | | | |
| Organisations, teams, locations | | | | | |
| CIs and software | | | | | |
| Open tickets | `<re-raise by hand / scripted load (change request)>` | | | | |

## 16. Gap list

| # | Requested | Product today | Agreed handling | Product sign-off |
|---|---|---|---|---|
| G1 | | | `<workaround / later release / out of scope>` | `<name, if a later release is named>` |

## 17. Sign-off

| | Name | Signature | Date |
|---|---|---|---|
| Customer project lead | | | |
| Customer sponsor | | | |
| Arcus solution consultant | | | |
