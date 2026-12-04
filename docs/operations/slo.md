# Internal service level objectives

Readiness **HA-10**. **Internal: not published to customers.** The customer
status page (`/status`, [status-page.md](status-page.md)) shows incidents
and maintenance, never these figures. Contractual service levels, if any,
are in each customer's agreement and are a separate matter.

## The objectives

Measured over a rolling **28 days**, from launch.

| SLO | Target | Measured by | Error budget (28 days) |
|---|---|---|---|
| **Availability** | **99.5 %** of minutes with the whole chain up | the server's probe every minute: the page through nginx, then the BFF signing in to the system of record (`Arcus/SLO Availability`, 100 or 0) | about 3 h 21 min |
| **Response time** | **95 %** of API requests answered within **1 s** | the BFF times every `/api/` request (`Arcus/SLO Within1sPercent`) | 5 % of requests |
| | **99 %** within **3 s** | the same (`Within3sPercent`) | 1 % of requests |

Cross-check: the outside synthetic check through CloudFront every 5 minutes
(`Arcus/Synthetic CheckSuccess`, `monitoring.tf`) sees what a visitor sees;
the server probe sees the chain behind it every minute.

Planned maintenance announced on the status page at least five days ahead
([maintenance-windows.md](maintenance-windows.md)) counts against the
budget too: the objective is internal and should show the real experience.

Not counted in response time: health checks, and the bulk export and import
routes (they run for minutes by design). 5xx answers count against
availability of requests (`Errors5xx`) but the availability SLO itself is
the probe.

## Where the figures are

- **Dashboard** `arcus-servicedesk-slo` (CloudWatch → Dashboards): the 28-day
  figures at the top, then per-hour availability, p95/p99 response time,
  requests and 5xx, and the share within 1 s / 3 s.
  Terraform: `deploy/aws/terraform/slo.tf`, with `monitoring_enabled`.
- **Readings:** the server's `arcus-slo` job (`deploy/aws/server/monitoring/arcus-slo.sh`),
  every minute, into the namespace `Arcus/SLO`. Its input for traffic is the
  BFF's `GET /health/slo?minutes=N` (not published to the internet; read
  inside the container). By hand on the server:

  ```powershell
  sudo /usr/local/bin/arcus-slo --print
  ```

- **Query** (CloudWatch → Metrics → Source), availability over 28 days:

  ```
  SELECT AVG(Availability) FROM SCHEMA("Arcus/SLO", Server) WHERE Server = 'arcus-servicedesk'
  ```

## Alarms

Two fast-burn alarms email the SNS topic (`slo.tf`):

| Alarm | Fires when | Meaning |
|---|---|---|
| `slo-availability-burn` | availability below 93 % over an hour | at this rate the month's budget is gone in about two days |
| `slo-latency-burn` | under 80 % of requests within 1 s for 30 minutes | responses are slow for a sustained period |

What to do: [incident-process.md](incident-process.md). A slow-burn breach
(the 28-day figure under target with no alarm) is picked up in the monthly
[capacity review](capacity-review.md).

## Reading the figures

- The 28-day response-time figure on the dashboard is the average of the
  per-minute shares: a quiet minute weighs as much as a busy one. When the
  exact figure matters, weight by `Requests` (CloudWatch metric math,
  `SUM(Within1sPercent * Requests) / SUM(Requests)` over 1-minute data).
- Percentiles come from fixed buckets (100, 250, 500 ms, 1, 2, 3, 5, 10,
  30 s) and are interpolated inside a bucket: accurate to the bucket.
- The BFF keeps one hour of traffic figures in memory; a restart starts it
  again (the minute of the restart may be missing in CloudWatch).
- No readings at all for a period means the server or its job was down: the
  capacity and synthetic alarms cover that, and the dashboard shows a gap.

## Reviewing the objectives

Each monthly capacity review records the 28-day figures. After the first
three months, compare them with the targets and with what customers report;
raise or lower a target only with a written reason in the review.

## IRAOPS (Azure)

Not built. The same `arcus-slo.sh` readings can go to Azure Monitor custom
metrics with a different sender, and a workbook can replace the dashboard
([monitoring-azure.md](monitoring-azure.md)).
