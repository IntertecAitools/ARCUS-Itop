# Tracing and dashboards (OPS-01)

Three signals, all off the critical path of a request:

| Signal | What | Where it goes |
|---|---|---|
| Logs | Structured JSON, one line per request and per event, with the request id and (when tracing is on) the trace id | Container log → CloudWatch Logs (SaaS), the customer's log stack (deployed), SIEM export for audit events |
| Metrics | Server CPU, memory, disk, database connections, backups, SLO figures, outside checks | CloudWatch (`monitoring_enabled`): the **operations** and **SLO** dashboards |
| Traces | One span per API request and one per engine call under it (OpenTelemetry, OTLP) | Any OpenTelemetry collector, then Tempo, Jaeger, X-Ray, Azure Monitor or a vendor |

## Dashboards

- **`<project>-operations`** (CloudWatch, `deploy/aws/terraform/dashboard.tf`):
  requests and 5xx per minute, p95 and the share within 1 s, availability,
  CPU/memory/disk, database connections, backup age and failures, each
  outside check, and the state of every alarm. The day-to-day view.
- **`<project>-slo`** (`slo.tf`): the 28-day SLO figures and error budget
  ([slo.md](slo.md)).
- **Arcus API (traces)** (Grafana, `deploy/monitoring/grafana/arcus-bff.json`):
  request rate, error rate and p50/p95/p99 per route, from the collector's
  span metrics, and a link to the slowest traces.

Both CloudWatch dashboards exist once `monitoring_enabled = true` is applied
(USD 3 a month each beyond the account's first three).

## Turning tracing on

Tracing is in the API server (BFF) and needs no extra package. Settings
(`prod-env` on AWS with `set-setting.ps1`; `bff.env` in the Helm chart;
`prod.env` with Compose):

| Setting | Default | Meaning |
|---|---|---|
| `TRACING` | `off` | `on` sends spans |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` | The collector; `/v1/traces` is added |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | — | The full traces URL instead |
| `OTEL_EXPORTER_OTLP_HEADERS` | — | `key=value,key2=value2` (e.g. an API key for a vendor) |
| `OTEL_SERVICE_NAME` | `arcus-bff` | |
| `OTEL_TRACES_SAMPLER_ARG` | `1` | Share of new traces kept, 0 to 1 (a parent's decision is followed) |
| `OTEL_DEPLOYMENT_ENVIRONMENT` | — | e.g. `production`, `staging` |

Then deploy. Every answer carries `x-trace-id`: support asks for it (browser
developer tools, Network tab, the response headers) to find a slow or failed
request.

**What spans contain:** the route template (`GET /api/objects/:class/:id`),
status code, duration, the engine operation and its duration. **Never**
URLs with values, query strings, bodies, user names or ticket content.
A W3C `traceparent` header from the load balancer is continued.

**If the collector is down** spans are dropped (and counted in the log);
requests are never slowed.

## A collector

`deploy/monitoring/otel-collector.yaml` is a working starting point: it
receives OTLP, sends traces to Tempo, and turns spans into request metrics
(the `spanmetrics` connector) for Prometheus, which the Grafana dashboard
reads. Run it next to the BFF:

```powershell
docker run -d --name otel-collector -p 4318:4318 -p 8889:8889 -v ${PWD}/deploy/monitoring/otel-collector.yaml:/etc/otelcol-contrib/config.yaml otel/opentelemetry-collector-contrib:0.115.1
```

and set `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`. On AWS,
the AWS Distro for OpenTelemetry can send to X-Ray instead; on Azure, the
Azure Monitor exporter. Metric names in the dashboard follow the collector
file's `namespace: arcus`; if you change it, change the dashboard queries too.
