# Training tenant and reset procedure (SUP-11)

**Status:** procedure drafted; **the tenant is not set up yet** (owner:
Delivery lead). It needs a non-production installation (the demo
installation from GTM-01, or a Small-tier VM) with `TENANCY=on`.

## What it contains

- The standard demonstration data (a fictitious UAE IT provider and ten client companies, six months of tickets), loaded by `backend/scripts/demo-data/seed.mjs` / `seed-app.mjs` (GTM-01).
- Licence: Enterprise evaluation, so every module can be shown; for an Essentials or Professional customer, the trainer hides the modules their edition lacks.
- Trainer accounts: `trainer.admin`, `trainer.agent`, `trainer.portal`, `trainer.manager`.
- Trainee accounts `trainee01` … `trainee12`, each with a matching portal account `trainee01.portal` … and a person record; course A trainees get Administrator, course B trainees Service Desk Agent + Problem Manager + Change Implementor (+ Change Approver for one trainee per pair).
- Passwords: one per course, generated, given out on the day on the attendance sheet, changed at each reset. MFA off for trainee accounts in the training tenant only (`MFA_REQUIRED=off` on the training installation).

## Set up (once)

1. Install a non-production installation (docs/deployment.md) on its own host name, e.g. `training.<our domain>`. **Creating new cloud resources costs money: get approval first.**
2. Create the tenant with `npm run tenants` (platform operator) and load the demo data.
3. Create the trainer and trainee accounts (Users screen, or the import wizard with a people file plus accounts).
4. Take a backup: this is the **golden copy** (`training-golden-<date>`); keep it off the server.

## Reset (before every course, 15 minutes)

1. `docker compose … stop` the application containers (database stays up).
2. `docker compose … run --rm backup restore <golden stamp>` (DR runbook §5 steps R3–R6).
3. `docker compose … up -d`; wait for healthy.
4. Change the trainee password for this course (Users screen, or the import of accounts).
5. Smoke check: sign in as `trainee01` and `trainee01.portal`; dashboard shows the six months of data.

Ticket dates in the demo data age over time; re-seed and take a new golden
copy each quarter so "last 30 days" figures stay meaningful.
