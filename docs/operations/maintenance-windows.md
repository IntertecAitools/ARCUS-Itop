# Maintenance window policy

> **Status: DRAFT, needs approval** (readiness item SAS-08). To be confirmed
> by the product owner and checked against customer contracts before it is
> published to customers.

This policy says **when** we may take Arcus Service Desk down or make risky
changes to it, and **how much notice** customers get. It covers the Intertec
installation (AWS) and IRAOPS (Azure).

## 1. Business hours we protect

UAE business hours: **Monday to Friday, 08:00–18:00 Gulf Standard Time
(GST, UTC+4)**, and every UAE public holiday is treated like a business day
for this purpose (we avoid maintenance on them too, because some customers'
support desks run on holidays).

Planned maintenance that can cause downtime or noticeable slowness **never
takes place during business hours**.

## 2. The standard window

| | GST (UTC+4) | UTC |
|---|---|---|
| **Standard weekly window** | **Saturday 22:00 – Sunday 02:00** | Saturday 18:00 – 22:00 |
| Extended window (major upgrades, at most once a quarter) | Saturday 20:00 – Sunday 06:00 | Saturday 16:00 – Sunday 02:00 |

- Most releases cause about 2 minutes of downtime (about 10–15 minutes when
  the ticket engine is upgraded). Those still go in the window.
- The nightly backup runs at 06:00 GST (02:00 UTC), outside the window, and
  a backup is also taken automatically before every release.
- If a window is not used, nothing is sent and nothing changes.

## 3. Notice to customers

| Kind | Notice | How |
|---|---|---|
| **Planned maintenance** in the standard or extended window | at least **5 working days** before | email to each customer's named contacts; banner in the app from the same day |
| **Planned maintenance outside the window** (only if a customer asks, or it cannot be done otherwise) | at least **10 working days**, and the affected customers must agree in writing | email + agreement |
| **Emergency maintenance** (a security fix that cannot wait, or to prevent an outage) | as much as possible; at least 2 hours where it can be done safely | email + banner; follows the incident process (`incident-process.md`) |
| **Changes with no downtime or visible effect** (e.g. a setting, a capacity increase) | none required | listed in the monthly release notes |

"Working days" means Monday–Friday excluding UAE public holidays. Example:
for maintenance on Saturday 12 December, notice goes out by Friday
4 December at the latest.

**Notice template**

> Subject: [Arcus] Planned maintenance — <date>, <start>–<end> GST
>
> We will carry out planned maintenance on Arcus Service Desk on <day,
> date> between <start> and <end> GST (<UTC times>). During this time
> the service may be unavailable for up to <expected downtime>. <What
> changes for users, if anything.> No action is needed from you. If this
> timing is a problem for your organisation, reply by <date, 2 working days
> before>.

A short "maintenance complete" email follows when the work is done, and an
"extended" notice immediately if the work will run past the end of the
window.

## 4. Rules for the team

1. Every planned maintenance has a change record with the plan, the
   rollback steps and who is doing it. The change is approved before the
   notice goes out. The record is a **change request in Arcus itself**
   (Intertec tenant), raised and approved as described in
   [change-management.md](change-management.md) (OPS-11).
2. The release is approved in the pipeline only inside the window (the
   pipeline's manual approval step is where this is enforced).
3. A backup is taken before the change (automatic for pipeline deploys).
4. If the work is not finished, or health checks fail, **15 minutes before
   the window ends**, we roll back rather than overrun.
5. During the window, monitoring alerts for the affected installation are
   expected; the person doing the work watches them and confirms everything
   is green before closing.
6. Overruns into business hours are handled as an incident.

## 5. Freeze periods

No planned maintenance (only emergency maintenance) during:

- the last 3 working days and first 2 working days of each month (month-end
  ticket and SLA reporting), unless a customer agrees;
- other dates a customer contract names (_to list per customer_).

## 6. Measuring and reporting

Planned maintenance inside the window with the right notice does **not**
count as downtime against the availability SLA (_to confirm in the SLA
document_). Maintenance outside the window, or with too little notice,
counts. Each month we report: windows used, actual downtime, overruns.

## 7. Review

The policy is reviewed once a year, or when customers ask for a different
time (for example customers outside the UAE).
