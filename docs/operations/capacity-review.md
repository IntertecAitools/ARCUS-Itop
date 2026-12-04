# Monthly capacity and cost review

Readiness **OPS-08**. Once a month, in the first week, for the month before:
how much each tenant (customer) uses, what it costs, whether the server
will keep up, and what to do about it. Internal.

## Producing the report

On the server (installed by each deploy as `arcus-capacity-report`):

```powershell
sudo arcus-capacity-report --month 2026-11 --cost 412.50 --currency USD --out /tmp/capacity-2026-11.md
```

- `--month`: the month reviewed (default: last month).
- `--cost`: that month's bill for this installation, from the provider's
  billing page (AWS: Billing → Bills, filtered by the project's tag;
  Azure: Cost Management, the resource group). The script calls no billing
  API: those are charged per call. Without it, the cost columns stay empty.
- Copy the file off the server (`scp`, or SSM Session Manager) and finish it.

What it reads, from the bundled MySQL (counts and sizes only, no record
content): per organisation, new tickets in the month, open tickets, enabled
accounts, active contacts and attachment storage; which organisations make
up each tenant; the databases' sizes; the server's disk and memory.

How the cost is split: 50 % by each tenant's share of new tickets, 25 % by
share of enabled accounts, 25 % by share of attachment storage. Change the
weights with `COST_WEIGHT_TICKETS`, `COST_WEIGHT_USERS` and
`COST_WEIGHT_STORAGE` (they must add up to 100), and say so in the review.

Code: `ops/capacity/arcus-capacity-report.sh`, template
`ops/capacity/capacity-review-template.md`, tests `ops/capacity/test.sh`.

## Completing the review

The report has *To fill in* sections. The reviewer (the operations lead)
adds, from CloudWatch:

1. The alarms that fired in the month (CloudWatch → Alarms → History):
   capacity, backups, synthetic checks, SLO burn.
2. The SLO dashboard's 28-day figures ([slo.md](slo.md)).
3. Peak CPU, memory, disk and database connections (the HA-13 metrics in
   `Arcus/Server`, Maximum, 1-hour period).

Then answers the findings questions and writes actions with an owner and a
date. Typical actions: a larger instance size or disk (a Terraform change,
approved and applied separately), the database buffer pool
(`MYSQL_INNODB_BUFFER_POOL_SIZE`, docs/performance-db-tuning.md), archiving a
tenant's old attachments, or a pricing conversation for a tenant whose share
is above its contract.

Thresholds that need an action: any capacity metric above 70 % at peak; the
disk on course to reach 70 % within three months; an SLO under target; a
tenant's cost share above what its contract covers.

## Keeping it

Save the finished review in the operations folder (one file per month,
`capacity-YYYY-MM.md`) and link it from the next month's. The figures are
counts and sizes per customer: internal, but not personal data.

## IRAOPS (Azure)

The script works the same on the Azure server (same compose project and
database); only the cost source differs.
