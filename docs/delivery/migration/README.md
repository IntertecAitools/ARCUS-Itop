# IMP-04 — Data migration toolkit

**Status:** templates, mapping sheet and a trial script drafted and trialled
on a local test installation (2026-12-04, passed). Needs Delivery lead
review. Used in phase 5 ("Migrate") of the implementation method (IMP-01).

## What is here

| Item | File | Use |
|---|---|---|
| Templates, one CSV per record type | [`templates/`](templates/) | The column headings are the import wizard's column targets, so the wizard maps them without changes. Each has sample rows to show the format: delete them before use |
| Mapping sheet | [`mapping-sheet.csv`](mapping-sheet.csv) | One row per target column: required, key, allowed values, transformation rule; fill in the source system, table and field per customer and get it signed by the customer's data owner |
| Trial script | `backend/scripts/e2e-migration-trial.mjs` (`npm run e2e:migration-trial`) | Loads every template through the import API (preview, then run), reruns to prove nothing changes, reconciles counts, writes a report, deletes what it created. Used to test the templates against a release, and as the model for a customer trial load script |
| Trial reports | [`trial-runs/`](trial-runs/) | One report per trial |

## Templates and load order

Load in file-name order; each file may refer to records loaded by earlier
files.

| # | File | Record type | Matched on (key) | Notes |
|---|---|---|---|---|
| 01 | `01-Organization.csv` | Organisation | name | Parents before children; a child naming a parent in the same file needs a second run |
| 02 | `02-Location.csv` | Location | name + organisation | |
| 03 | `03-Team.csv` | Team | name + organisation | Team members are added after people are loaded (team record, Members tab) |
| 04 | `04-Person.csv` | Person | email | Managers in the same file need a second run |
| 05 | `05-Server.csv` | Server | name + organisation | status: production / implementation / stock / obsolete |
| 06 | `06-PC.csv` | PC | name + organisation | type: laptop / desktop |
| 07 | `07-NetworkDevice.csv` | Network device | name + organisation | The network device type (e.g. Switch) must exist as reference data first |
| 08 | `08-ApplicationSolution.csv` | Application | name + organisation | status: active / inactive |
| 09 | `09-Software.csv` | Software (catalogue) | name + version | type: DBServer / Middleware / OtherSoftware / PCSoftware / WebServer |
| 10 | `10-DBServer.csv` | Database instance | name + system | Runs on a server or PC loaded in 05/06; status active / inactive |

The same pattern works for the other software instance types (Middleware,
WebServer, PCSoftware, OtherSoftware): copy `10-DBServer.csv` and change
the class when you upload it.

**Limits:** 2,000 rows and 10 MB per file. Split larger extracts (for
example people by first letter of the surname); the import matches on the
key, so re-running a file is safe.

## Method (per customer)

1. **Extract** from the old tool; agree the scope (which records, which
   statuses; obsolete CIs usually left behind).
2. **Map**: copy `mapping-sheet.csv`, fill the source columns, agree the
   transformation rules (value lists, date formats, phone format), get it
   signed.
3. **Transform** the extract into the templates (Excel or a script).
4. **Trial load** into staging with the import wizard: preview each file,
   fix errors at the source, run. Second-run files that refer to themselves
   (organisation parents, managers). Download every run's report.
5. **Reconcile**: counts per type (file rows = created + updated +
   unchanged), plus a sample of 10 records per type checked field by field
   by the customer.
6. **Repeat** until clean; record the timings for the cutover plan
   (IMP-06).
7. **Cutover load** into production with the final extract.

**Tickets and history** are not loaded by the wizard. If the customer needs
open tickets or history moved, Arcus engineering scripts it through the API
(scope and price it in phase 1). Most customers re-raise the few open
tickets and keep the old tool read-only for history.

## Trial of 2026-12-04

Run on a local test installation with the templates' sample rows:
[`trial-runs/2026-12-04-local.md`](trial-runs/2026-12-04-local.md).
Every file loaded; the expected second runs (child organisation, managers)
completed; a re-run came back all unchanged; every type reconciled (19
records); everything was deleted afterwards. Timings in that run are not
representative (the test machine was heavily loaded): measure timings on the
customer's staging for the cutover plan. The trial found three template
errors (a required network device type column; application and database
status values), fixed before this version.
