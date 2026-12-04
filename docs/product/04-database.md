# Arcus ITSM — Data and Database

**Audience:** management and customers (At a glance); engineers, DBAs and auditors (everything after it) · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **Two databases, one MySQL server.** Each installation runs MySQL 8.4 with two databases: **iTop's database**, which holds the business records, and the **BFF database** (`arcus_bff`), which holds what the product itself needs to run.
- **iTop's database is the system of record.** Every ticket (incident, request, problem, change), every configuration item, contact, organisation, team, service, contract, SLA, knowledge article and attachment lives there, with iTop's full change history.
- **The product never writes to iTop's tables directly.** All reads and writes go through iTop's own API, so iTop's validation, workflows, permissions and audit trail always apply.
- **The BFF database is small and focused:** 26 tables for sign-in sessions, authenticator (MFA) enrolments, the sign-in audit log, customer (tenant) settings and branding, rules (assignment, change plans), drafts, worklogs, request forms, import reports, and licences.
- **Sensitive values are protected.** Session contents and authenticator secrets are encrypted (AES-256-GCM); session ids, password-reset links and recovery codes are stored only as one-way hashes; the server disks and backup storage are encrypted at rest.
- **Backed up every night,** both databases plus iTop's configuration and files, kept 14 days on the server and 90 days in cloud storage (Amazon S3 for Intertec, Azure Storage for IRAOPS), with daily disk or VM snapshots on top.
- **Each customer's data is kept apart** by organisation: on a shared platform, every query is limited to the organisations that customer owns.

## Contents

1. [Overview](#1-overview)
2. [The iTop database](#2-the-itop-database)
3. [The BFF's own tables](#3-the-bffs-own-tables)
4. [What is encrypted or hashed](#4-what-is-encrypted-or-hashed)
5. [Retention](#5-retention)
6. [Backups and restore](#6-backups-and-restore)
7. [How schema changes are made](#7-how-schema-changes-are-made)
8. [Related documents](#related-documents)

---

## 1. Overview

```mermaid
flowchart LR
  bff["BFF (Node.js)"] -->|"REST/JSON over HTTP<br/>webservices/rest.php"| itop["iTop (PHP)"]
  itop -->|"iTop ORM, SQL"| itopdb[("iTop database<br/>itop / itop_prod")]
  bff -->|"mysql2, SESSION_DB_*"| bffdb[("BFF database<br/>arcus_bff")]
  cron["itop-cron"] --> itopdb
  backup["backup container"] --> itopdb
  backup --> bffdb
```

| Database | Owner | Default name | Created by | Holds |
|---|---|---|---|---|
| iTop | iTop | `ITOP_DB_NAME` in `itop.env` (default `itop`; `itop_prod` in local development) | iTop's unattended setup (`docker/itop-prod/itop-setup.sh`) | All business records and their history, iTop accounts and profiles, attachments, notifications, audit rules, data-synchro staging |
| BFF | the BFF | `arcus_bff` (`SESSION_DB_NAME`) | `docker/mysql-init/01-databases.sh` creates the database and user; the BFF creates its tables on first use | Sessions, MFA, sign-in audit, preferences, tenants, rules, drafts, worklogs, documents, import reports, licences |

The BFF has **no connection to iTop's database**. It uses only the `SESSION_DB_*` settings, and only for `arcus_bff`. With `SESSION_STORE=memory` (development), the BFF keeps all of its own data in memory and needs no database.

## 2. The iTop database

### 2.1 The data model

iTop's data model is a class hierarchy compiled from XML (`iTop/datamodels/2.x/*/datamodel.*.xml` plus our extensions). Each class is stored in its own table, and a subclass adds a table joined on the parent's id (for example `ticket` → `ticket_incident`, `ticket_request`, `ticket_problem`; `contact` → `person`, `team`). The BFF reads a JSON extract of the compiled model, `cmdb-schema/cmdb-schema.json`, which lists **158 classes** (45 of them configuration-item classes) with their fields, types, lifecycle states, transitions and per-state flags.

### 2.2 Tickets, people and organisations

```mermaid
erDiagram
  ORGANIZATION ||--o{ CONTACT : "org_id"
  ORGANIZATION ||--o{ TICKET : "org_id"
  ORGANIZATION ||--o{ FUNCTIONALCI : "org_id"
  CONTACT ||--|| PERSON : "is a"
  CONTACT ||--|| TEAM : "is a"
  PERSON }o--o{ TEAM : "lnkPersonToTeam"
  PERSON ||--o{ USER : "contactid"
  TICKET ||--|| USERREQUEST : "is a"
  TICKET ||--|| INCIDENT : "is a"
  TICKET ||--|| PROBLEM : "is a"
  TICKET ||--|| CHANGE : "is a"
  PERSON ||--o{ TICKET : "caller_id, agent_id"
  TEAM ||--o{ TICKET : "team_id"
  TICKET ||--o{ WORKORDER : "ticket_id"
  TICKET }o--o{ FUNCTIONALCI : "lnkFunctionalCIToTicket"
  TICKET }o--o{ CONTACT : "lnkContactToTicket"
  INCIDENT ||--o{ INCIDENT : "parent_incident_id"
  PROBLEM ||--o{ INCIDENT : "parent_problem_id"
  CHANGE ||--o{ INCIDENT : "parent_change_id"
  PROBLEM ||--o{ KNOWNERROR : "problem_id"
  CHANGE ||--o{ CHANGECABDECISION : "change_id"
  TICKET ||--o{ ATTACHMENT : "item_class + item_id"

  TICKET {
    string ref
    string title
    text description
    datetime start_date
    datetime last_update
    caselog private_log
    enum operational_status
  }
  INCIDENT {
    enum status
    enum impact
    enum urgency
    enum priority
    caselog public_log
    stopwatch tto
    stopwatch ttr
    date next_action_date "extension"
    enum major_incident "extension"
    datetime dispatch_date "extension"
  }
  USERREQUEST {
    enum status
    enum request_type
    enum priority
    caselog public_log
    stopwatch tto
    stopwatch ttr
    date next_action_date "extension"
    datetime dispatch_date "extension"
  }
  PROBLEM {
    enum status
    enum priority
    text root_cause "extension"
    text workaround "extension"
    text solution "extension"
  }
  CHANGE {
    enum status
    enum outage
    text fallback
    text implementation_plan "extension"
    text test_plan "extension"
  }
```

| Class | Table | Role in the product | Main relations |
|---|---|---|---|
| `Ticket` (abstract) | `ticket` | Common ticket fields: `ref`, `title`, `description`, `caller_id`, `agent_id`, `team_id`, `org_id`, dates, `private_log` | CIs and contacts through link classes; work orders |
| `UserRequest` | `ticket_request` | Service requests, raised by agents or the portal; approvals | `service_id`, `servicesubcategory_id`, parent incident / problem / change / request |
| `Incident` | `ticket_incident` | Unplanned interruptions; major incidents; parent/child | `service_id`, `parent_incident_id`, `child_incidents_list` |
| `Problem` | `ticket_problem` | Root-cause analysis; known errors | `related_change_id`, `knownerrors_list`, `related_incident_list` |
| `Change` (abstract) with `RoutineChange`, `NormalChange`, `EmergencyChange` | `change` + subclass tables | Change management with plans, CAB and calendar | `requestor_id`, `manager_id`, `supervisor_id`, groups, `parent_id` |
| `WorkOrder` | — | Sub-tasks of a ticket | `ticket_id`, `team_id`, `agent_id` |
| `Organization` | `organization` | Customers and internal units; the unit of tenant separation | `parent_id` (hierarchy), `deliverymodel_id` |
| `Contact` (abstract), `Person`, `Team` | `contact`, `person`, `team` | Callers, agents, teams | `org_id`, `location_id`, `manager_id`, `lnkPersonToTeam` |
| `User` (and subclasses such as `UserLocal`, `UserExternal`) | — | iTop accounts; staff call iTop as their own `User`; profiles via `URP_UserProfile`, allowed organisations via `URP_UserOrg` | `contactid` → `Person` |
| `Attachment` | `attachment` | Files on any object, stored as a blob in the database | `item_class` + `item_id`, `item_org_id` |

### 2.3 Services, contracts and service levels

```mermaid
erDiagram
  SERVICEFAMILY ||--o{ SERVICE : "servicefamily_id"
  SERVICE ||--o{ SERVICESUBCATEGORY : "service_id"
  ORGANIZATION ||--o{ SERVICE : "org_id (provider)"
  ORGANIZATION ||--o{ CUSTOMERCONTRACT : "org_id (customer)"
  CUSTOMERCONTRACT ||--o{ LNKCUSTOMERCONTRACTTOSERVICE : "customercontract_id"
  SERVICE ||--o{ LNKCUSTOMERCONTRACTTOSERVICE : "service_id"
  SLA ||--o{ LNKCUSTOMERCONTRACTTOSERVICE : "sla_id"
  COVERAGEWINDOW ||--o{ LNKCUSTOMERCONTRACTTOSERVICE : "coveragewindow_id (extension)"
  SLA }o--o{ SLT : "lnkSLAToSLT"
  COVERAGEWINDOW ||--o{ COVERAGEWINDOWINTERVAL : "coverage_window_id"
  HOLIDAYCALENDAR ||--o{ HOLIDAY : "calendar_id"
  SERVICESUBCATEGORY }o--o| APPROVALRULE : "approvalrule_id (extension)"
  TICKET }o--o| SERVICE : "service_id"

  SLT {
    string name
    enum request_type
    enum priority
    enum metric "tto or ttr"
    int value
    enum unit
  }
  CUSTOMERCONTRACT {
    string name
    date start_date
    date end_date
    enum status
  }
  COVERAGEWINDOWINTERVAL {
    enum weekday
    string start_time
    string end_time
  }
```

| Class | Table | Role in the product |
|---|---|---|
| `Service`, `ServiceFamily`, `ServiceSubcategory` | `service`, … | The service catalogue shown to agents and in the portal |
| `CustomerContract`, `ProviderContract` (`Contract` abstract) | `contract` + subclass tables | Which customer receives which service, under which SLA. Contract `start_date`/`end_date` are editable but not used by SLA computation (🟡 Partly built) |
| `lnkCustomerContractToService` | — | The contract–service link carrying the `sla_id` and, with the coverage-windows extension, the `coveragewindow_id` |
| `SLA`, `SLT`, `lnkSLAToSLT` | `sla`, `slt` | Targets: time to own (TTO) and time to resolve (TTR) per request type and priority; iTop's stopwatches on tickets measure them |
| `CoverageWindow`, `CoverageWindowInterval`, `HolidayCalendar`, `Holiday` | (extension) | Business hours, so TTO/TTR count working time only |
| `ApprovalRule`, `ApprovalScheme`, `ExtendedApprovalScheme` | (extension) | Request approval rules per service subcategory and the running approval of each request |

### 2.4 Configuration items, knowledge and other classes

- **Configuration items:** `FunctionalCI` (abstract) and 45 CI classes (servers, applications, network devices, databases, middleware, virtual machines, ...). Relations: `lnkFunctionalCIToTicket`, `lnkFunctionalCIToService`, `lnkContactToFunctionalCI`, `lnkApplicationSolutionToFunctionalCI`, and the class-specific dependency links that iTop's impact analysis (`core/get_related`) follows.
- **Knowledge:** `FAQ` (with `FAQCategory`) and `KnownError` (linked to a `Problem` and to CIs). The publishing workflow (draft, review, published, retired) is kept by the BFF, not iTop (see `kb-article` in [3.2](#32-table-reference)).
- **Notifications:** iTop's `Trigger*`, `ActionEmail` and `lnkTriggerAction` objects, edited through the BFF's notification-rule screens; iTop sends the mail.
- **Audit:** `AuditDomain`, `AuditCategory`, `AuditRule` (OQL rules over data quality).
- **Data synchro:** iTop's `SynchroDataSource` objects and their staging tables, used by the BFF's sync-source screens.

### 2.5 Our iTop extensions

The extensions in `itop-extensions/` add what iTop's own model lacks. They are installed into the `arcus-itop` image and compiled by iTop's setup.

| Extension | Origin | Adds | Used by |
|---|---|---|---|
| `arcus-problem-rca` | Ours | `Problem.root_cause`, `workaround`, `solution` (text) | Problems module, RCA |
| `arcus-incident-extras` | Ours | `Incident.next_action_date`, `Incident.major_incident`; `UserRequest.next_action_date` | Incidents (on hold, major incidents) |
| `arcus-change-cab` | Ours | `Change.implementation_plan`, `test_plan`; class `ChangeCabDecision` (change, meeting date, attendees, decision, conditions, notes, recorded by/at); relaxes `fallback` from mandatory | Changes module (plans, CAB) |
| `arcus-ticket-dispatch` | Ours | `Incident.dispatch_date`, `UserRequest.dispatch_date`; the **Dispatched** lifecycle state and `ev_dispatch` stimulus | Dispatch module (team queues) |
| `approval-base` | Combodo | `ApprovalScheme`, `TriggerOnApprovalRequest`, `approve.php` | Approvals |
| `combodo-approval-extended` | Combodo | `ApprovalRule` (two levels, OQL approvers, timeouts, substitutes), `ExtendedApprovalScheme`; removes `UserRequest.approver_id`/`approver_email` | Approvals |
| `itop-approval-portal` | Combodo | Approval from iTop's portal (not used by our UI) | — |
| `combodo-sla-computation` | Combodo | `CoverageWindow`, `CoverageWindowInterval`, `HolidayCalendar`, `Holiday`; working-time SLA computation | Business hours, SLA |
| `combodo-coverage-windows-computation` | Combodo | `lnkCustomerContractToService.coveragewindow_id` | Business hours |

The extracted `cmdb-schema.json` comes from iTop's own model and does not list the extension classes; the BFF's modules address them directly over REST, and `backend/src/schema/load.ts` adds the extension behaviour the generic screens need (for example the Dispatched state and the relaxed `fallback` flag).

## 3. The BFF's own tables

### 3.1 Map

All 26 tables are created by the BFF itself with `CREATE TABLE IF NOT EXISTS` the first time a store is used, in the `arcus_bff` database (InnoDB, utf8mb4). They exist only with `SESSION_STORE=mysql`.

```mermaid
erDiagram
  BFF_TENANTS ||--o{ BFF_TENANT_DOMAINS : "tenant_id"
  BFF_TENANTS ||--o{ BFF_TENANT_ORGS : "tenant_id"
  BFF_TENANTS ||--o{ BFF_TENANT_EMAIL_DOMAINS : "tenant_id"
  BFF_TENANTS ||--o| BFF_TENANT_BRANDING : "tenant_id"
  BFF_MFA ||--o{ BFF_MFA_RECOVERY : "user_id"
  BFF_LICENCES }o--|| BFF_LICENCE_STATE : "scope"
  BFF_LICENCES }o--o{ BFF_USAGE_DAILY : "scope"
  BFF_LICENCES }o--o{ BFF_LICENCE_EVENTS : "scope"

  BFF_TENANTS {
    varchar id PK
    varchar name
    varchar status
  }
  BFF_TENANT_ORGS {
    int org_id PK "iTop Organization id"
    varchar tenant_id FK
  }
  BFF_SESSIONS {
    char id_hash PK
    int user_id "iTop User id"
    varbinary data "sealed"
    bigint created_at
    bigint last_seen
  }
  BFF_MFA {
    int user_id PK
    varbinary secret "sealed"
  }
  BFF_LICENCES {
    bigint id PK
    varchar scope
    text licence_text
  }
```

Only the tenant tables have declared foreign keys (`ON DELETE CASCADE` to `bff_tenants`). Other columns that point at iTop records (`user_id`, `org_id`, `ticket_id`, `target_id`) are plain integers: iTop is the authority, and the BFF never joins across the two databases.

### 3.2 Table reference

**Sign-in and accounts** (`backend/src/platform/auth/`)

| Table | Columns (key in bold) | Purpose |
|---|---|---|
| `bff_sessions` | **`id_hash`** CHAR(64), `user_id`, `data` VARBINARY(8192), `created_at`, `last_seen` | Server-side sessions. `data` is the sealed caller, including a password-signed-in staff member's iTop credential (`session.mysql.ts`) |
| `bff_password_resets` | **`token_hash`** CHAR(64), `user_id`, `expires_at` | One-time password-reset links, stored hashed (`reset-token.store.ts`) |
| `bff_mfa` | **`user_id`**, `login`, `secret` VARBINARY(512), `last_step`, `enrolled_at` | Authenticator-app (TOTP) enrolments; `last_step` blocks code reuse (`mfa.store.ts`) |
| `bff_mfa_recovery` | **`user_id`, `code_hash`** | One-time recovery codes, hashed |
| `bff_sign_in_audit` | **`id`**, `at`, `event`, `login`, `user_id`, `method`, `address`, `detail` | Sign-ins, refusals, MFA events, and every request of a break-glass session (`sign-in-audit.ts`) |
| `bff_user_prefs` | **`user_id`**, `language`, `updated_at` | Interface language (English or Arabic), which iTop cannot keep (`preferences.store.ts`) |

**Tenancy and branding** (`backend/src/platform/tenancy/tenant.store.ts`)

| Table | Columns | Purpose |
|---|---|---|
| `bff_tenants` | **`id`**, `name`, `status` (`active`/disabled), `created_at` | The customers on a shared platform (`TENANCY=on`) |
| `bff_tenant_domains` | **`domain`**, `tenant_id` | Host names that select a tenant |
| `bff_tenant_orgs` | **`org_id`**, `tenant_id` | The iTop organisations each tenant owns: the basis of data separation |
| `bff_tenant_email_domains` | **`domain`**, `tenant_id`, `org_id` | Email domains for self-registration and for routing mail from unknown senders |
| `bff_tenant_branding` | **`tenant_id`**, `product_name` (≤60), `accent_color` (#RRGGBB), `logo` (data URL) | Per-tenant branding served before sign-in |

`TENANTS_FILE` can replace these tables with a JSON file (read-only), for installations without the BFF database.

**Rules, settings and working data** (`backend/src/modules/`, `backend/src/shared/doc-store.ts`)

| Table | Columns | Purpose |
|---|---|---|
| `bff_documents` | **`tenant_id`, `kind`, `doc_key`**, `body` MEDIUMTEXT (JSON), `updated_at`, `updated_by` | A small per-tenant JSON document store. Kinds: `change-risk-model`, `change-risk` (answers per change), `change-pir` (post-implementation reviews), `change-blackout`, `kb-article` (article workflow state and review dates), `kb-feedback` (helpfulness votes), `kb-settings` (reviewers), `auto-close` (delay and reminder settings), `auto-close-reminded` |
| `bff_change_plan_rules` | **`tenant_id`**, `rules` (JSON), `updated_at`, `updated_by` | Which plans each change type needs before Plan / Implement |
| `bff_assignment_rules` | **`tenant_id`**, `rules` (JSON), `updated_at`, `updated_by` | Rules that route new tickets to teams |
| `bff_request_forms` | **`scope`, `target_id`**, `fields` (JSON), `updated_at`, `updated_by` | Extra questions per service or service subcategory |
| `bff_import_reports` | **`id`**, `tenant_id`, `finished_at`, `report` (JSON) | Results of import-wizard runs, downloadable later |
| `bff_drafts` | **`id`**, `tenant`, `user_id`, `kind`, `title`, `data` (JSON), `created_at`, `updated_at` | Each user's unfinished new-ticket forms |
| `bff_priority_overrides` | **`id`**, `tenant`, `class`, `ticket_id`, priority/impact/urgency before and after, `reason`, `by_name`, `at` | Audit of every manual priority override |
| `bff_worklogs` | **`id`**, `tenant`, `class`, `ticket_id`, `ticket_ref`, `org_id`, `user_id`, `contact_id`, `agent_name`, `minutes`, `note`, `work_date`, `created_at` | Time logged on incidents and requests, and the time report |

**Licensing** (`backend/src/platform/licensing/licence.store.ts`, `issuer/register.store.ts`)

| Table | Columns | Purpose |
|---|---|---|
| `bff_installation` | **`singleton`**, `id` (UUID), `created_at`, `report_public_key`, `report_private_key` (sealed) | This installation's identity and the key pair that signs its usage reports |
| `bff_licences` | **`id`**, `scope`, `licence_text`, `uploaded_by`/`_at`, `eula_accepted_by`/`_at`, `eula_version` | Installed licence keys per scope (installation or tenant) and EULA acceptance |
| `bff_licence_state` | **`scope`**, `high_water`, `state`, `grace_started_at` | Licence state machine and a clock high-water mark (against clock rollback) |
| `bff_licence_rebind` | **`scope`**, `started_at` | A re-binding in progress after the installation moved |
| `bff_usage_daily` | **`scope`, `day`**, `agents`, `peak_sessions`, `cis`, `ai_actions`, `storage_bytes` | Daily usage figures for limits and the usage report |
| `bff_licence_events` | **`id`**, `scope`, `at`, `type`, `actor`, `detail` | Licence history: installs, warnings, refusals, "would refuse" (warn mode) |
| `bff_licence_register` | **`licence_id`**, `customer`, `order_ref`, `binding_ref`, `expires_at`, `issued_at`/`_by`, `reason`, `replaces`, `replaced_by`, `revoked_at`/`_by`, `revoke_reason`, `entry` (JSON) | The issuer's register of every licence issued (licence desk and `npm run licence`); used on the operator's platform only |

## 4. What is encrypted or hashed

| Data | Protection | Key or method | Source |
|---|---|---|---|
| Session contents (`bff_sessions.data`), including staff iTop credentials | AES-256-GCM, bound to the row's id hash and user id as authenticated data | Key derived (scrypt) from `SESSION_SECRET` | `platform/auth/session.mysql.ts` |
| Session id | SHA-256 hash only; the raw id exists only in the browser cookie | — | same |
| Authenticator secrets (`bff_mfa.secret`) | AES-256-GCM | scrypt(`SESSION_SECRET`, purpose `mfa`) | `platform/auth/seal.ts`, `mfa.store.ts` |
| Recovery codes, password-reset tokens | Hash only (64-hex) | — | `mfa.store.ts`, `reset-token.store.ts` |
| Installation report private key | AES-256-GCM | scrypt(`SESSION_SECRET`, purpose `licence`) | `licence.store.ts` |
| SSO state, nonce and PKCE verifier | Sealed in a short-lived browser cookie | scrypt(`SESSION_SECRET`, purpose `sso-state`) | `platform/auth/sso.service.ts` |
| iTop account passwords | Hashed by iTop (bcrypt) | iTop | iTop core |
| iTop's `config-itop.php` (database and SMTP passwords, iTop's encryption key) | File on the `itop-conf` volume; included in backups | Backup folders are created `0700` | `docker/backup/backup.sh` |
| Server disks | Encrypted at rest | AWS EBS encryption (`encrypted = true`, `deploy/aws/terraform/server.tf`); Azure managed disks (platform default) | Terraform |
| Backup storage | Encrypted at rest, public access blocked | S3 server-side encryption (`deploy/aws/terraform/main.tf`); Azure Storage encryption | Terraform |

Licence texts are stored as issued: they are signed, not secret. Ticket contents in iTop's database are not encrypted at column level; they rely on disk encryption, network isolation (MySQL is reachable only on the internal Docker network) and access control.

Changing `SESSION_SECRET` signs everyone out and makes existing MFA enrolments unreadable (users re-enrol). Keep it in SSM Parameter Store (AWS) or Azure Key Vault with the other secrets.

## 5. Retention

| Data | Kept for | Mechanism |
|---|---|---|
| Sessions | Until idle (`SESSION_IDLE_MINUTES`, default 60) or older than `SESSION_MAX_HOURS` (default 12) | Sweeper every 5 minutes; deleted on sign-out |
| Password-reset tokens | Until used or expired (`PASSWORD_RESET_MINUTES`, default 30) | Deleted on use and when expired |
| MFA enrolments and recovery codes | Until reset by an administrator or re-enrolment; a recovery code is deleted when used | `DELETE /api/admin/users/:id/mfa` |
| Sign-in audit log | Indefinitely (never pruned) | `sign-in-audit.ts` |
| Import reports | Newest 50 per tenant | `KEPT_REPORTS = 50`, `data-import/report-store.ts` |
| Daily usage figures | About two years (732 days) | `KEEP_DAYS = 2 * 366`, `licensing/usage.service.ts` |
| Licence events, licence register | Indefinitely | — |
| Drafts, worklogs, rules, documents, preferences | Until deleted by a user or administrator | — |
| iTop records and their history | Indefinitely; iTop keeps every change (`CMDBChangeOp`) | iTop |
| Data synchro staging | Per source (`delete_policy_retention`) | iTop Data Synchro |
| Backups on the server | 14 days (`BACKUP_KEEP_DAYS`) | `docker/backup/backup.sh` |
| Backups in cloud storage | 90 days | S3 lifecycle (AWS); storage management policy (Azure) |
| Disk / VM snapshots | 14 | AWS DLM; Azure Recovery Services vault |

## 6. Backups and restore

```mermaid
flowchart LR
  db1[("iTop database")] -->|"mysqldump --single-transaction"| folder["/backups/UTC-stamp/<br/>itop.sql.gz<br/>arcus_bff.sql.gz<br/>itop-files.tar.gz"]
  db2[("arcus_bff")] -->|"mysqldump"| folder
  vols["iTop volumes<br/>conf/ data/ env-production/"] -->|tar| folder
  folder -->|"daily copy"| cloud["S3 (AWS) or Azure Storage<br/>90 days"]
  disk["Server disk"] -->|"daily"| snap["Snapshots (14)"]
```

- The `backup` container (`docker/backup/loop.sh`, `backup.sh`) runs nightly at `BACKUP_TIME`, while everything stays up. A deploy also takes a backup before it changes anything (`deploy/aws/server/deploy.sh`, `deploy/azure/server/deploy.sh`).
- A host cron job copies the backup folders off the server every night at 03:30 (`aws s3 sync` in `deploy/aws/terraform/user-data.sh`; `azcopy sync` with the VM's managed identity in `deploy/azure/terraform/cloud-init.sh`), and each deploy syncs them too.
- `restore` drops and reloads both databases and replaces iTop's files. A restore needs the matching `prod.env` and `itop.env`; with a different `SESSION_SECRET` users must sign in again and re-enrol MFA.
- An iTop upgrade only goes forward; undoing one means restoring the backup taken just before it.

Procedures: [docs/deployment.md, "Backups"](../deployment.md#backups), [deploy/aws/README.md, "Restoring a backup"](../../deploy/aws/README.md#restoring-a-backup), [deploy/azure/README.md, "Restoring a backup"](../../deploy/azure/README.md#restoring-a-backup).

> **Note.** `docs/deployment.md` and the comment in `docker/backup/backup.sh` call `arcus_bff` "the sessions database (losing it only signs people out)". That is no longer true: it also holds tenants and branding, MFA enrolments, licences, rules, drafts, worklogs, request forms and the change and knowledge documents. Treat it as business data and always restore it with the iTop database.

## 7. How schema changes are made

### 7.1 iTop's model

```mermaid
flowchart LR
  xml["Edit or add an extension<br/>itop-extensions/<name>/datamodel.*.xml"] --> img["Build arcus-itop image<br/>(extension copied in)"]
  img --> setup["Deploy: itop-setup --upgrade<br/>iTop compiles the model and alters its tables"]
  setup --> extract["Re-extract the model<br/>cmdb-schema/extract-schema.py"]
  extract --> json["cmdb-schema/cmdb-schema.json"]
  json --> bff["BFF loads it at start<br/>(schema corrections in schema/load.ts)"]
```

1. Never edit `iTop/`. A field or class iTop lacks goes into a small extension in `itop-extensions/` (XML `_delta="must_exist"` on an existing class, or `_delta="define"` for a new one).
2. Local iTop: run the matching upgrade response file (`docker/itop-*-upgrade.xml`); see [backend/README.md](../../backend/README.md) for each extension's section (for example "The arcus-change-cab iTop extension").
3. Production: the deploy compares the iTop image tag with the running one and runs iTop's unattended upgrade (`docker/itop-prod/itop-setup.sh --upgrade`) when it changed; a new base image date in `docker/itop-prod/base-refresh` also forces it.
4. Refresh the extracted model with `cmdb-schema/extract-schema.py` (and `refresh-from-source.py`), and vendor it into the BFF package with `npm run schema:pull` (`backend/scripts/pull-schema.mjs`) before packaging.
5. Behaviour the extract cannot express (extension states, relaxed flags) is described in `backend/src/schema/load.ts`, and covered by `backend/test/schema-extensions.test.ts`.

### 7.2 The BFF's tables

- There is no migration framework. Each store runs `CREATE TABLE IF NOT EXISTS` on first use, so a new table appears on the first start of the release that adds it.
- A new column on an existing table is added in code with an existence check against `information_schema` followed by `ALTER TABLE` (example: `bff_licences.eula_version`, added 2026-11-19, in `licence.store.ts`).
- Changes must stay additive and backward-compatible, because the automatic rollback starts the previous release against the same database.
- Every store has a memory twin used in tests; MySQL behaviour is covered by tests such as `backend/test/session-mysql.test.ts`.

## Related documents

- [01-product.md](01-product.md) — what the product is
- [02-design.md](02-design.md) — design system
- [03-architecture.md](03-architecture.md) — how the parts fit together
- [05-api.md](05-api.md) — the BFF API reference
- [06-agents.md](06-agents.md) — the AI inside the product
- [07-project-implementation.md](07-project-implementation.md) — delivery
- [08-setup.md](08-setup.md) — installation, database settings
- [09-features.md](09-features.md) — feature catalogue
- [10-authentication-security.md](10-authentication-security.md) — sessions, MFA, encryption keys
- [11-mcp-server-proposal.md](11-mcp-server-proposal.md) — proposed MCP server
- [12-integrations.md](12-integrations.md) — integrations, including data synchro
- [13-testing-qa.md](13-testing-qa.md) — testing
- [14-debugging.md](14-debugging.md) — troubleshooting
