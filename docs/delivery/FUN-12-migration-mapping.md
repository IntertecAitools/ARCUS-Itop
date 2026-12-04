# Migrating from another service desk (FUN-12): mapping specification

> Readiness item FUN-12. Who uses it: the implementation team during a
> customer's data load (IMP-01, step "Data"), and the customer's
> administrator for a re-load. Where: **Administration > Data import**,
> "From another tool", or the API under `/api/admin/migration`
> (feature flag `migration_import`, on by default).

Five tools are supported: **ServiceNow, ManageEngine ServiceDesk Plus,
Jira Service Management, Freshservice and Ivanti Neurons for ITSM**. Each
importer takes the export that tool already produces (CSV, or XLSX saved
as CSV), maps its columns onto ours, and hands the result to the same
import wizard as a hand-made file: a **preview first** (what would be
created, updated or refused, row by row), then the run. Nothing is
written by the preview.

## What is loaded

| Object | Loaded as | ServiceNow | ManageEngine | Jira SM | Freshservice | Ivanti |
|---|---|---|---|---|---|---|
| Organisations | organisation | yes | yes | yes | yes | yes |
| People | person (caller/contact) | yes | yes | yes | yes | yes |
| Computers | computer (asset) | yes | yes | — (Jira holds no asset list in a standard export) | yes | — (use the generic CSV import) |

Load **organisations first**, then people, then computers: people and
computers are matched to their organisation by name, and a row whose
organisation does not exist is refused in the preview.

Matching on a re-load: people by **email**, organisations by **name**,
computers by **name within the organisation**. A second load updates
what matched and creates the rest; it never deletes.

## Column mapping

Headings are compared ignoring case, spaces and punctuation
("Email ID" = "email_id"). The first listed heading present wins. Columns
not listed are reported as "ignored" in the preview, never loaded
silently.

### People

| Our field | ServiceNow (`sys_user`) | ManageEngine (Requesters) | Jira SM (Customers) | Freshservice (Requesters) | Ivanti (Employee) |
|---|---|---|---|---|---|
| Last name | last_name | Last Name | last word of Display name | Last Name | LastName |
| First name | first_name | First Name | rest of Display name | First Name | FirstName |
| Email (required, lower-cased) | email | Email ID, Email, Primary Email | Email address | Primary Email | PrimaryEmail |
| Phone | phone | Phone | Phone | Work Phone | Phone1 |
| Mobile | mobile_phone | Mobile | — | Mobile Phone | MobilePhone |
| Job title | title | Job title | Job title | Job Title | Title |
| Organisation (required) | company | Account, Site | Organization | Department, Company | OrganizationalUnit |
| Employee number | employee_number | Employee ID | — | Employee ID | EmployeeID, LoginID |
| Status (active/inactive) | active | — | User status | Active, Status | Status |

When a tool exports only a full name, it is split: "Lee, Ann" → first
name Ann, last name Lee; "Mary Ann Lee" → Mary Ann / Lee. Yes/true/active
become **active**; anything else **inactive**.

### Organisations

| Our field | ServiceNow (`core_company`) | ManageEngine | Jira SM | Freshservice | Ivanti |
|---|---|---|---|---|---|
| Name (required) | name | Account Name, Site Name | Organization | Department Name, Company Name | Name |
| Code | stock_symbol, u_code | Account Code | — | Code | Code |
| Status | — | — | — | — | Status |

### Computers

| Our field | ServiceNow (`cmdb_ci_computer`) | ManageEngine (Workstations) | Freshservice (Computer) |
|---|---|---|---|
| Name (required) | name | Workstation Name | Display Name, Hostname |
| Organisation (required) | company | Account, Site | Department, Company |
| Serial number | serial_number | Service Tag | Serial Number |
| Asset number | asset_tag | Asset Tag | Asset Tag |
| Status | install_status | Asset State | Asset State |
| Type | form_factor | Product Type | Asset Type |
| Description | short_description | Description | Description |

Status words are mapped: *in use, installed, deployed, assigned* →
**production**; *in store, available, spare, on order* → **stock**;
*retired, disposed, lost, stolen* → **obsolete**; *build, repair,
maintenance* → **implementation**; anything else is left empty. Type:
*laptop, notebook* → **laptop**; *desktop, workstation, tower* →
**desktop**.

## What is not loaded (and what to do instead)

| Not loaded | Why | What we do |
|---|---|---|
| **Tickets** (incidents, requests, changes, problems) and their history | Each tool's workflow states, SLA clocks and audit trail do not translate faithfully; a half-translated history misleads more than it helps | Open tickets are re-raised by hand or by the generic CSV import at cutover (IMP-06); closed history stays readable in the old tool's own export (CSV/PDF), kept by the customer for their retention period |
| Attachments, comments, work notes | Same, and they hold personal data that should not be copied without need | As above |
| Knowledge articles | Formatting (HTML, macros, images) differs per tool | Exported as HTML, cleaned and loaded through the knowledge import, reviewed by the customer |
| SLA definitions, workflows, assignment rules, forms | Configuration, not data | Re-built in the design workshop (IMP-01), then carried between environments as a configuration package |
| Users' passwords, roles, groups | Never exported by these tools; roles are ours | Staff accounts are created by invitation or single sign-on |
| Other asset types (servers, network devices, software) | Shapes vary too much per customer | The generic CSV import with a mapping made in the wizard |

## API

| | |
|---|---|
| `GET /api/admin/migration/sources` | the importers and the export each expects |
| `POST /api/admin/migration/:vendor/:object/map` | `{ headings, rows }` → the mapped table, which columns were used, ignored, missing |
| `POST .../preview` | the import wizard's plan, row by row; writes nothing |
| `POST .../run` | loads it |

`vendor`: servicenow, manageengine, jira, freshservice, ivanti. `object`:
people, organisations, computers.
