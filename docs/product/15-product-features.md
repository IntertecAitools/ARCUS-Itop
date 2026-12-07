# Platform features: flags, configuration packages, orders, evaluations, help

Audience: engineers, operators, product · Readiness items PAT-07, BKP-15,
FUN-19, SAS-03, SAS-05, DOC-07 (and the index of DPP-08, BKP-08/09,
FUN-12, AI-13, PAT-12).

## At a glance

| Item | What it gives | Where | Default |
|---|---|---|---|
| PAT-07 | **Feature flags** per tenant: new features ship switched off and are turned on tenant by tenant | `/api/features`, `/api/admin/feature-flags` | — |
| BKP-15 / FUN-19 | **Configuration packages**: export a tenant's set-up (catalogue, service levels, forms, rules), preview the differences against another tenant or environment, import with a backup taken first | `/api/admin/config-packages` | flag off |
| DPP-08 | **Field-level encryption** with a key per tenant | [policy doc](../policies/DPP-08-field-encryption.md) | flag off, needs a key |
| BKP-08 / BKP-09 | **Restore one customer**, or copy it into a sandbox | [ops doc](../operations/tenant-restore.md) | flag off |
| SAS-03 | **Orders to cash**: an order creates the customer, its tenant, its licence and an invoice schedule; **renewal reminders** at 90, 60 and 30 days | `/api/platform/orders` | flag off |
| SAS-05 | **30-day evaluation tenants** with demo data, extend, convert, expire | `/api/platform/evaluations` | flag off |
| FUN-12 | **Migration importers** for five service desks | [mapping spec](../delivery/FUN-12-migration-mapping.md) | flag on |
| AI-13 | **AI model change notices** with evaluations kept | [policy doc](../policies/AI-13-ai-model-change-notices.md) | flag on |
| PAT-12 | **Sandbox-first releases**, 14 days | [release process](../operations/release-process.md) | — |
| DOC-07 | **In-product help and first-use tours**, English and Arabic | the ? button in the top bar | flag on |

Screens: only DOC-07 has one. The others are API (and command line) for
now; their admin screens are follow-up work.

## Feature flags (PAT-07)

Code: `backend/src/platform/feature-flags/`. The catalogue `FLAGS` names
every flag, its label, default and scope:

| Flag | Scope | Default |
|---|---|---|
| `config_packages` | tenant | off |
| `field_encryption` | tenant | off |
| `tenant_restore` | tenant | off |
| `migration_import` | tenant | on |
| `ai_model_notices` | tenant | on |
| `help_tours` | tenant | on |
| `order_to_cash` | platform | off |
| `evaluation_tenants` | platform | off |

**Resolution**, first that says something wins: the tenant's own
override → the platform override (`*`) → `FEATURE_FLAGS` in the
environment (`config_packages=on,help_tours=off`; an unknown name stops
the server, so a typo cannot silently do nothing) → the default.
Platform-scope flags cannot be set per tenant. Overrides are stored in
the platform's document store (`feature-flags`), cached 5 seconds.

| Route | Who |
|---|---|
| `GET /api/features` | anyone signed in: the flags in force for their tenant (the frontend's `useFeature`) |
| `GET /api/admin/feature-flags` | operator: every tenant; tenant administrator: their own |
| `PUT /api/admin/feature-flags/:scope` | operator only; `:scope` is `platform` or a tenant id; body `{ "flags": { "tenant_restore": true, "help_tours": null } }` (`null` clears) |

A route behind a flag answers `403 FEATURE_OFF` when it is off.

## Configuration packages (BKP-15, FUN-19)

Code: `backend/src/platform/config-package/`. A package is JSON: a
header (product version, source tenant, time, digest) and **sections**,
each a list of items keyed by **name**, not id, so it moves between
tenants and environments.

| Section | Items |
|---|---|
| `catalogue` | services and subcategories |
| `service-levels` | SLTs and SLAs |
| `request-forms` | the extra fields per service / subcategory |
| `change-rules`, `change-risk` | change approval rules and the risk questionnaire |
| `assignment-rules` | rules, with teams and services by name |
| `auto-close` | resolved-ticket auto-close days |
| `knowledge` | knowledge categories |
| `roles` | checked only: roles cannot be created by an import; missing ones are reported |
| `feature-flags` | operator only |

Flow: `POST /export` → `POST /preview` (per item: add, change with the
changed fields, same, or keep-only-here; returns a **token** bound to the
package, the sections and the target's current state) → `POST /import`
with that token. If the target changed since the preview, the token no
longer matches (409) and the preview must be redone. Every import first
saves a backup of the sections it touches (`GET /backups`, last 20;
`GET /backups/:id` is itself a package that can be imported back).
Imports add and change; they never delete.

## Orders and renewal reminders (SAS-03)

Code: `backend/src/platform/orders/`. Operator only, flag
`order_to_cash`.

`POST /api/platform/orders` with the customer, edition, users, start
date, term (months), price and billing (annual / quarterly / monthly /
upfront):

1. creates the customer's organisation (unless `orgIds` are given) and
   tenant;
2. issues and installs the licence through the licensing desk; if that
   fails the tenant is rolled back. Without a licence signer
   (`LICENCE_SIGNER`) the order is kept with `licencePending`;
3. builds the **invoice schedule** (rounding remainder on the first line).

Reminders: `POST /api/platform/orders/reminders` (dry run unless
`{"dryRun": false}`), and every `ORDERS_CHECK_HOURS` (24) when a mailer
is configured. A reminder is sent at **90, 60 and 30 days** before the
term ends, each once; a missed one is not sent late (the next one is).
Copies go to `ORDERS_NOTIFY_EMAIL`. `POST /:id/renew` starts the next
term. **It does not send invoices or take payment**: the schedule is for
the finance system.

## Evaluation tenants (SAS-05)

Code: `backend/src/platform/evaluations/`. Operator only, flag
`evaluation_tenants`.

`POST /api/platform/evaluations` creates an organisation and a tenant
"Name (evaluation)", issues an **evaluation** licence for
`EVALUATION_DAYS` (30) and loads demo data (4 people, a team, a service
with 3 subcategories, 3 incidents, 2 requests). `/:tenant/extend` (60
days in all at most), `/:tenant/convert` (to a paid order). The sweep
(every `EVALUATION_CHECK_HOURS`, or `POST /sweep`) warns 7 days before the
end and disables the tenant after it. Its data is then deleted under the
normal contract-end process (docs/operations/contract-end.md).

## Help and tours (DOC-07)

Code: `frontend/src/features/help/`. The **?** button in the top bar opens
a side panel: what the current page is for (topic chosen from the URL),
tips, and two tours. The **welcome tour** (sidebar, search, help, user
menu) starts by itself once on first use; the **page tour** points at the
page title and its actions. Steps whose element is not on screen are
skipped. Esc ends a tour. "Seen" is remembered per browser
(`arcus.tours`). All text is in `help.*` in `en.ts` and `ar.ts`; the
panel opens on the end side, so it is on the left in Arabic. Flag
`help_tours` hides the button and the tours.
