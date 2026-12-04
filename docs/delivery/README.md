# Customer delivery pack

What we use to sell, implement, train and support an Arcus Service Desk customer. Customer-facing documents name the product **Arcus Service Desk** and never the engine underneath.

| ID | Document | Status |
|---|---|---|
| IMP-01 | [Standard implementation method](IMP-01-implementation-method.md) | Draft for Delivery review |
| IMP-02 | [Implementation packages: Essentials, Professional, Enterprise](IMP-02-implementation-packages.md) | Draft; day counts and prices for Delivery / Finance approval |
| IMP-03 | [Project templates](templates/README.md): plan, workshop agendas, solution design, RACI, RAID log, status report | Draft for Delivery review |
| IMP-05 | [UAT script library](IMP-05-uat-script-library.md) · [workbook](IMP-05-uat-scripts.xlsx) | Draft (52 scripts, six practices) |
| IMP-06 | [Cutover runbook and go-live checklist](IMP-06-cutover-runbook.md) | Draft for Delivery and Operations review |
| IMP-08 | [Change requests (work outside the package)](IMP-08-change-requests.md) | Draft for Delivery, Commercial and Legal review |
| SUP-08 | [Quarterly service review (Premium)](SUP-08-quarterly-service-review.md) | Draft agenda and report template |
| SUP-11 | [Training courses](SUP-11-training-courses.md) | Outlines done; slides and exercise cards to make |
| DOC-02 | [Agent guide](guides/agent-guide.md) · [Portal guide](guides/portal-guide.md) | English draft with screenshots; Arabic is a follow-up |
| GTM-01 | [Demo tenant and demo scripts per edition](GTM-01-demo-tenant-and-scripts.md) | Scripts done; tenant not loaded (needs a decision on where) |
| GTM-02 | [Presales training and battlecard (ServiceNow, Ivanti, ManageEngine)](GTM-02-presales-training-and-battlecard.md) | Draft; **internal only**; competitor rows unverified |
| GTM-04 | [RFP response library](GTM-04-rfp-response-library.md) | Draft; [OWNER] fields to fill |
| DOC-08 | [Documentation portal, versioned per release](DOC-08-docs-portal.md) · site in [`docs-portal/`](../../docs-portal/) | Docusaurus set up over the guides; hosting not decided |
| GTM-06 | [Quick quote tool](GTM-06-quick-quote.md) · [workbook](GTM-06-quick-quote.xlsx) | Working; **prices are DRAFT placeholders** until Finance approves |
| FUN-02 | [Claims register](FUN-02-claims-register.md) | Landing page corrected; comparison workbook changes proposed |
| FUN-13 | [IT asset management options](FUN-13-asset-management-options.md) | For Product decision |
| FUN-12 | [Migration mapping specification](FUN-12-migration-mapping.md) (five tools) | Importers built; mapping checked against each tool's documented export, not against real customer files |
| FUN-14 | [Release management, on-call, improvement register: options](FUN-14-options-paper.md) | For Product decision |

**Deployed (on-premises) customers:** infrastructure readiness, remote access,
managed operations, DR, operational acceptance, patching, on-premises AI and
escrow are in [`deployed/`](deployed/README.md). **Partners:** reseller
agreement and partner support model are in [`../partners/`](../partners/README.md).

## Generated files

Edit the source, then rebuild:

| File | Source | Rebuild |
|---|---|---|
| IMP-05 Markdown and workbook | `tools/uat_scripts.py` | `python docs/delivery/tools/build_uat.py` |
| GTM-06 workbook | `tools/build_quote.py` | `python docs/delivery/tools/build_quote.py` |
| Guide screenshots `guides/img/` | `tools/shoot-guides.mjs` | see the comment at the top of the script |
