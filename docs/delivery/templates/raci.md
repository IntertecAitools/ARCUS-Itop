# <Customer> — Arcus Service Desk implementation RACI

*R = does the work · A = accountable (exactly one per row) · C = consulted · I = informed. Start from this table (the IMP-01 RACI, broken down per deliverable) and change it only where the customer's organisation needs it. Put names, not just roles, in the people table.*

## People

| Role | Side | Name |
|---|---|---|
| Executive sponsor (Spon) | Customer | |
| Project lead (CPL) | Customer | |
| Process owners (PO) | Customer | |
| Customer IT (CIT) | Customer | |
| Data owner (DO) | Customer | |
| Delivery lead (DL) | Arcus | |
| Solution consultant (SC) | Arcus | |
| Integration / data engineer (IE) | Arcus | |
| Trainer (TR) | Arcus | |
| Support engineer (SE) | Arcus | |

## Deliverables

| Deliverable | Spon | CPL | PO | CIT | DO | DL | SC | IE | TR | SE |
|---|---|---|---|---|---|---|---|---|---|---|
| Project charter and plan | A | C | I | I | I | R | C | I | I | I |
| RAID log | I | C | I | I | I | A/R | C | C | I | I |
| Status reports | I | I | I | I | I | A/R | C | C | C | I |
| Workshops and notes | I | A | R | C | C | C | R | C | I | I |
| Solution design | A | R | C | C | C | C | R | C | I | I |
| Configuration workbook | I | A | C | I | C | C | R | C | I | I |
| Configuration in staging | I | A | C | I | I | C | R | I | I | I |
| SSO registration | I | A | I | R | I | I | C | C | I | I |
| Mailboxes, DNS, firewall | I | A | I | R | I | I | I | C | I | I |
| Integration set-up and tests | I | A | I | C | I | C | C | R | I | I |
| Data extract | I | A | C | C | R | I | I | C | I | I |
| Mapping, trial loads, reconciliation | I | A | C | I | R | C | C | R | I | I |
| SIT | I | I | I | I | I | A | R | R | I | I |
| UAT execution and sign-off | I | A | R | C | C | C | C | C | I | I |
| Training plan and delivery | I | A | C | I | I | C | C | I | R | I |
| Go-live communication | I | A/R | C | C | I | C | C | I | C | I |
| Go/no-go decision | A | R | C | C | C | R | C | C | I | C |
| Cutover | I | A | C | R | C | R | R | R | I | C |
| Hypercare | I | A | C | C | I | R | R | C | I | R |
| Hand-over to support | I | C | I | I | I | A | C | C | I | R |
| Closure report and sign-off | A | R | C | I | I | R | C | I | I | I |
| Change requests (IMP-08) | A | R | C | C | I | R | C | C | I | I |
