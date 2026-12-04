# Capacity and cost review: {{MONTH}}

Internal. Generated {{GENERATED}} on `{{HOST}}` by `ops/capacity/arcus-capacity-report.sh`;
the sections marked *To fill in* are completed by the reviewer
(docs/operations/capacity-review.md).

## Per tenant

New tickets are those opened in {{MONTH}}; the other columns are as of today.
The month's hosting cost ({{COST}} {{CURRENCY}}) is split by share of load:
{{WEIGHTS}}.

{{TABLE}}

## The installation

- Server disk: {{DISK}}
- Server memory: {{MEMORY}}
{{DATABASES}}
- CloudWatch alarms this month (capacity, backups, synthetic, SLO): *to fill in from CloudWatch → Alarms → History*
- SLO dashboard (`<project>-slo`), last 28 days: availability ____ %, within 1 s ____ %, within 3 s ____ %

## Findings — *to fill in*

| Question | Answer |
|---|---|
| Is any tenant growing faster than planned (new tickets, accounts, storage)? | |
| Is the server above 70 % on CPU, memory, disk or database connections at peak? | |
| Will the disk reach 70 % within three months at this month's growth? | |
| Is any tenant's share of cost above what its contract covers? | |
| Did any capacity, SLO or backup alarm fire? Why? | |

## Actions — *to fill in*

| Action | Owner | Due |
|---|---|---|
| | | |

## Sign-off

Reviewed by ____________________ on ____________ .
