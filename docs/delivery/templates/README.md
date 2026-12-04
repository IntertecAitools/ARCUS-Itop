# IMP-03 — Project templates

**Status:** draft for Delivery review · **Owner:** Delivery lead · **Audience:** Delivery team; the filled-in copies go to the customer

The templates named by the implementation method (**IMP-01**) and the packages (**IMP-02**). Copy a template into the customer's project folder, fill the `<angle-bracket>` fields, and delete the guidance lines in *italics*.

> Customer-facing wording rule: every filled-in template goes to the customer. Call the product **Arcus Service Desk** and the data store "the service desk platform". Never name the engine underneath.

| Template | Used in phase | File |
|---|---|---|
| Project charter and plan | 1 Initiate | [project-plan.md](project-plan.md) |
| Workshop agendas (one per IMP-01 workshop) and notes | 2 Design | [workshop-agendas.md](workshop-agendas.md) |
| Solution design document | 2 Design | [solution-design.md](solution-design.md) |
| RACI | 1 Initiate, kept current | [raci.md](raci.md) |
| RAID log (risks, assumptions, issues, decisions) | Whole project | [raid-log.md](raid-log.md) |
| Status report | Weekly (fortnightly for Essentials) | [status-report.md](status-report.md) |
| Change request form | Any phase | in [IMP-08](../IMP-08-change-requests.md#5-change-request-form) |

Related templates elsewhere in the pack: UAT scripts (IMP-05), cutover runbook and go-live checklist (IMP-06), hypercare hand-over pack (SUP-07), quarterly service review (SUP-08).

## Formats

The templates are Markdown so they can be reviewed in pull requests. For the customer, convert the filled-in copy to Word or PDF (for example `pandoc project-plan.md -o project-plan.docx`). The RAID log and the project plan's milestone table also work as spreadsheets: paste the table into Excel.

## Still to make

- The **configuration workbook** (IMP-01 phase 2): one sheet per Administration area. It is best built as a spreadsheet generator like `tools/build_quote.py`, from the product's own settings lists; not done here.
- Arabic versions of these templates, if a customer asks for them (the support templates in SUP-04 are already in Arabic).
