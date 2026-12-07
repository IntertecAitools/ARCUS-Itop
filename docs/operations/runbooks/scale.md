# Runbook: scaling (OPS-04)

**Who:** the Cloud Operations lead (SaaS) or the customer's platform team
with Intertec support (deployed). **When:** a capacity alarm at 70 % ("plan
capacity") calls for this within two weeks; at 85 % ("act now") the same day
([../capacity-review.md](../capacity-review.md)).

## 1. Find what is short

| Signal | Where | What it means |
|---|---|---|
| CPU above the threshold for 15 min | alarm `<project>-cpu-*`, operations dashboard | More vCPUs (a larger instance) |
| Memory above 85 % for 10 min | `<project>-memory-*` | More memory, or the MySQL buffer pool is too large for the server |
| Root disk above 85 % | `<project>-disk-*` | Grow the volume (below), then find what grew (`ops/capacity`) |
| Database connections above 85 % of the maximum | `<project>-db-connections-*` | Raise `max_connections` only if memory allows; first look for a stuck job |
| p95 response time rising, CPU low | SLO dashboard, traces (`x-trace-id`) | Usually the engine or a slow query, not size: [docs/performance-db-tuning.md](../../performance-db-tuning.md) |

Run `bash ops/capacity/arcus-capacity-report.sh` on the server (Session Manager,
[SEC-20](../../policies/SEC-20-server-access.md)) for the per-container picture first.

## 2. SaaS (AWS, one server)

The server is `aws_instance.server` in `deploy/aws/terraform`; size and disk
are the variables `instance_type` and `disk_gb`.

### Larger instance (vertical)

A resize **stops and starts** the server: about 3–5 minutes of downtime, and
the public address changes (CloudFront follows on the same apply).

1. Announce a maintenance window on the status page.
2. Take a backup: on the server, with the `dc` alias from
   [deploy/aws/README.md, "Restoring a backup"](../../../deploy/aws/README.md),
   `dc exec backup /scripts/backup.sh`; check `BackupAgeHours` drops to 0.
3. Set `instance_type` (e.g. `t3.xlarge` → `m6i.xlarge`) in your tfvars,
   `terraform plan` (expect one in-place change to the instance and one to the
   CloudFront origin), then `terraform apply`.
4. Check: the site loads through CloudFront; `run-smoke.sh` passes
   (`SMOKE_URL=https://<cloudfront> bash deploy/aws/pipeline/run-smoke.sh`);
   the CPU alarm clears within 15 minutes.
5. Raise `innodbBufferPoolSize` (MySQL) to about half of the new memory if
   the data set grew ([docs/performance-db-tuning.md](../../performance-db-tuning.md)).

**Back out:** set the previous `instance_type` and apply again (same downtime).

### More disk

No downtime; the volume grows in place.

1. Raise `disk_gb` and `terraform apply` (one in-place change to the root volume).
2. On the server: `sudo growpart /dev/nvme0n1 1 && sudo resize2fs /dev/nvme0n1p1`
   (check the device with `lsblk` first).
3. Check `df -h /` and that `DiskUsedPercent` drops.

A volume can only grow. Shrinking means a new server and a restore.

### Beyond one server

When the largest sensible instance is not enough, move to the Kubernetes
profile (several web and BFF replicas, external MySQL): see
[docs/deployment/install-profiles.md](../../deployment/install-profiles.md). That is a
project, not a runbook step.

## 3. Kubernetes (deployed installations and the HA profile)

Autoscaling is on for web and BFF by default (`<component>.autoscaling` in
the chart). To scale:

| Need | Change | Notes |
|---|---|---|
| More web or BFF capacity | raise `web.autoscaling.maxReplicas` / `bff.autoscaling.maxReplicas` | The HPA adds pods at 70 % CPU |
| A higher floor (busy hours, launch) | raise `minReplicas` | `values-ha.yaml` starts at 3 |
| More per pod | raise `resources.limits` and `requests` together | Keep requests at what a pod really uses, or the scheduler packs too many |
| Engine | `engine.autoscaling` with `persistence.accessMode: ReadWriteMany` | The chart refuses more than one engine replica on a ReadWriteOnce volume |
| Worker | keep **one** replica | The scheduled jobs are not leader-elected; the chart refuses more |
| Database | the external database's own scaling, or `database.resources` for the bundled one | The bundled MySQL is one pod: for HA use an external, replicated database |

Apply with `helm upgrade arcus deploy/helm/arcus -n arcus -f my-values.yaml --wait`,
then `helm test arcus -n arcus`. With the operator, change `spec.scale` in the
`ArcusInstallation` instead.

**Check:** `kubectl -n arcus get hpa` shows the new limits; `kubectl top pods`
under the limits; the application's own `/health/slo` p95 back under 1 s.

## 4. Record it

Note in the change ticket: the alarm or reason, old and new size, the
downtime seen, and the result. The quarterly capacity review
([../capacity-review.md](../capacity-review.md)) reads these.
