# Install profiles and their dependencies (INS-04, INS-05)

Arcus installs in two profiles. Choose by what the installation is for, not
by its size.

| | **Single-node** | **Highly available (HA)** |
|---|---|---|
| For | Evaluation, demos, training, test and staging | **Production** |
| Not for | Production | — |
| How | Helm chart with its defaults (`deploy/helm/arcus/values.yaml`), or Docker Compose (`docker/docker-compose.prod.yml`, [docs/deployment.md](../deployment.md)) | Helm chart with `values-ha.yaml` and an external database ([ha-install-runbook.md](ha-install-runbook.md)) |
| Web, API | 2 pods each (Compose: one container each) | 3+ pods each, across zones and nodes, PDB min 2, autoscaled |
| Engine | 1 pod, ReadWriteOnce volume | 2+ pods, ReadWriteMany volume |
| Database | Bundled MySQL 8.4 (one pod / container) | External HA MySQL 8.4 (below) |
| Backups | Nightly to a volume | Nightly to a volume **and** copied off the cluster to object storage with object lock |
| Survives | a pod restart | a node or a zone failing; a rolling upgrade without downtime |
| Sizing | 4 vCPU, 16 GiB, 100 GiB disk | [platform-matrix.md, "Sizing"](platform-matrix.md) |

**Single-node is for evaluation and non-production only.** It has single
points of failure (one database, one engine) and no protection against a node
or disk loss beyond the nightly backup. A customer who nevertheless runs
single-node in production accepts the risk in writing (order form or
implementation sign-off), and service levels that need HA do not apply.

> **Intertec's own SaaS today:** production runs one AWS server with Compose
> (`deploy/aws/terraform`), protected by daily backups, EBS snapshots, a warm
> standby plan ([disaster-recovery.md](../operations/disaster-recovery.md)) and
> RPO 1 h / RTO 4 h. This is a recorded exception, not the model for
> customers; moving SaaS production to the HA profile is on the roadmap.

## What the HA profile depends on

Arcus needs fewer moving parts than many platforms: **no search engine, no
cache server and no message queue**. Sessions, the job state and the
engine's data are in MySQL; search runs in the engine's database; scheduled
jobs run in the worker pod. Requirements for what it does need:

| Dependency | Requirement | Bundled? | Bring your own: tested / accepted |
|---|---|---|---|
| **Database** | MySQL 8.4 LTS, InnoDB, `utf8mb4`, `max_allowed_packet` ≥ 64M, `sql_mode` default, zone-redundant HA with automatic failover, point-in-time recovery ≥ 7 days, TLS | Single pod only (not HA) | Amazon RDS / Aurora MySQL 8.4 Multi-AZ; Azure Database for MySQL Flexible Server (zone-redundant HA); a MySQL operator with 3 instances (Percona, Oracle MySQL Operator) |
| **Shared file storage** | ReadWriteMany volume for the engine's files (attachments, configuration), ≥ 20 GiB, POSIX permissions | No | EFS, Azure Files Premium (NFS), CephFS, NetApp, Longhorn RWX |
| **Block storage** | A ReadWriteOnce class for the backup volume | No (cluster default) | Any CSI class |
| **Object storage with object lock** | For off-cluster backup copies: S3-compatible API, object lock in compliance (or governance) mode, retention ≥ the backup retention (default 14 days), versioning | No | Amazon S3 Object Lock, Azure Blob immutability policies, MinIO with object lock, NetApp StorageGRID |
| **Ingress** | An ingress controller with 2+ replicas, or OpenShift routes; TLS 1.2+; 33 MB request bodies | No | ingress-nginx, OpenShift router, AWS Load Balancer Controller, Azure Application Gateway |
| **Certificates** | A certificate for the public name, renewed before expiry | No | cert-manager, or the customer's PKI |
| **Mail relay** | SMTP with STARTTLS (587) or TLS (465), an account | No | Microsoft 365, any relay |
| **Identity provider** (optional) | OpenID Connect | No | Entra ID, Okta, Keycloak, ADFS (OIDC) |

### The off-cluster backup copy

The chart's backup CronJob writes each night's folder to its volume. The
copy to object storage is the platform's job (most clusters already have a
backup tool). Either:

- your cluster backup tool (Velero, Kasten, the cloud's backup service)
  backs up the `<release>-backup` volume to a locked bucket; or
- a small sync job of your own, for example rclone:

  ```yaml
  # After the nightly backup (02:00): copy new folders to the locked bucket.
  apiVersion: batch/v1
  kind: CronJob
  metadata: { name: arcus-backup-offsite, namespace: arcus }
  spec:
    schedule: "0 4 * * *"
    jobTemplate:
      spec:
        template:
          spec:
            restartPolicy: OnFailure
            containers:
              - name: rclone
                image: rclone/rclone:1.68
                args: ["copy", "/backups", "offsite:arcus-backups/$(SITE)", "--immutable"]
                env: [{ name: SITE, value: customer-prod }]
                envFrom: [{ secretRef: { name: arcus-offsite-rclone } }]   # RCLONE_CONFIG_OFFSITE_* settings
                volumeMounts: [{ name: backups, mountPath: /backups, readOnly: true }]
            volumes:
              - name: backups
                persistentVolumeClaim: { claimName: arcus-backup }
  ```

  `--immutable` never overwrites or deletes; the bucket's object lock keeps
  each copy for its retention.

Restore drills read from the bucket, not the volume
([kubernetes.md, "Backups and restore"](kubernetes.md)).

## Checking a profile

| Check | Single-node | HA |
|---|---|---|
| `helm template` with the profile's values renders and passes kubeconform | CI, every pull request | CI, every pull request |
| Guard rails refuse an unsafe combination (two engines on RWO, two workers, missing secrets, no EULA acceptance) | CI | CI |
| Installed on a cluster, `helm test` passes | before each release | before each release, plus the failure drills in [ha-install-runbook.md](ha-install-runbook.md) |

Install test records go in `docs/testing/TEST_LOG.md`.
