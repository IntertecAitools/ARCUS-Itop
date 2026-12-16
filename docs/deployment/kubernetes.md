# Installing Arcus Service Desk on Kubernetes (ARC-01, ARC-11)

One Helm chart, `deploy/helm/arcus`, installs the whole product.

> **State (4 Dec 2026):** the chart passes `helm lint`, renders for every example values file and validates against the Kubernetes schemas in CI. It has **not yet been installed on a live cluster**; the first live install is step 1 of [hypervisor-test-plan.md](hypervisor-test-plan.md). Treat this guide as a release candidate.

## What gets installed

```
browser --HTTPS--> Ingress / Route --> web (nginx) --/api--> bff --> engine (+ its cron)
                                                    worker ----^         |
                     bff, worker, engine, backup ----------------> database (MySQL 8.4)
```

| Component | Kind | Replicas (default) | Autoscaling | Disruption budget | Requests / limits (per pod) |
|---|---|---|---|---|---|
| `web` — serves the application, proxies `/api` | Deployment | 2 | HPA 2–6 on CPU 70 % | min 1 available | 50m / 64Mi → 500m / 256Mi |
| `bff` — the API | Deployment | 2 | HPA 2–8 on CPU 70 %, memory 80 % | min 1 available | 100m / 256Mi → 1 / 768Mi |
| `worker` — scheduled jobs (auto-close, mail intake, retention) | Deployment | 1 | HPA held at 1 (see below) | — | 50m / 192Mi → 500m / 512Mi |
| `engine` — system of record, plus its background-job container | Deployment | 1 | off; HPA 2–4 with ReadWriteMany storage | min 1 when 2+ | 250m / 512Mi → 2 / 2Gi, cron 50m / 256Mi → 1 / 1Gi |
| `database` — MySQL 8.4 (optional) | StatefulSet | 1 | — | — | 250m / 1Gi → 2 / 3Gi |
| `backup` — nightly dumps and engine files | CronJob | — | — | — | 100m / 256Mi → 1 / 1Gi |

Every container has requests and limits. Only `web` accepts traffic from outside the release; NetworkPolicies limit the rest the same way the Compose networks do.

**Why the worker stays at one.** The scheduled jobs are not yet leader-elected: two workers would close tickets and read the mailbox twice. With the worker on, the `bff` pods run none of these jobs, so the API scales freely. The worker's HPA is in place so a later release only has to raise `maxReplicas`; until then the chart refuses `worker.autoscaling.maxReplicas` above 1.

## Before you start

1. Run the [pre-flight checker](preflight.md) and fix every FAIL.
2. Have the images in a registry the cluster can pull from (`arcus-web`, `arcus-bff`, the engine image), tagged with the release.
3. Decide: bundled database (`standard`) or external MySQL 8.4 (`ha`, or your DBA's choice).
4. Have a TLS certificate for the public host name (cert-manager, or a `kubernetes.io/tls` Secret).

## Install

1. Create the namespace and the secrets. Keep them out of Git: create the Secret by hand, with External Secrets or with Sealed Secrets.

   ```powershell
   kubectl create namespace arcus
   ```

   ```powershell
   kubectl -n arcus create secret generic arcus-secrets --from-literal=service-account-password=<...> --from-literal=session-secret=<32+ random characters> --from-literal=session-db-password=<...> --from-literal=engine-db-password=<...> --from-literal=engine-admin-password=<...> --from-literal=database-root-password=<...>
   ```

   `service-account-password` and `engine-admin-password` become engine accounts: at least 12 characters with upper case, lower case, a digit and a symbol, or the engine's first-time setup fails. The chart checks this when it creates the Secret from values; with your own Secret, it cannot.

   Optional keys: `oidc-client-secret` (single sign-on), `smtp-password`, `engine-smtp-password`, `mail-graph-client-secret` (Microsoft 365 mailbox), `mail-relay-password` (with `bff.mailRelay.enabled`).

2. Write your values file (`my-values.yaml`):

   ```yaml
   publicUrl: https://helpdesk.example.com
   existingSecret: arcus-secrets
   licence:
     acceptEula: true                                   # see "Licence" below
     acceptedBy: "Name Surname <name@example.com>"
   global:
     imageRegistry: registry.example.com/arcus/
   web:
     image: { tag: "1.0.0" }
   bff:
     image: { tag: "1.0.0" }
     env:
       OIDC_ISSUER: https://login.microsoftonline.com/<tenant>/v2.0
       OIDC_CLIENT_ID: <client id>
   engine:
     image: { tag: "1.0.0" }
     config:
       timezone: Asia/Dubai
       smtp: { host: smtp.office365.com, user: helpdesk@example.com, fromAddress: helpdesk@example.com }
   ingress:
     className: nginx
     annotations:
       nginx.ingress.kubernetes.io/proxy-body-size: 33m
       cert-manager.io/cluster-issuer: letsencrypt
   ```

   Every value is described in `deploy/helm/arcus/values.yaml`. Any BFF setting from the Compose guide goes under `bff.env`.

3. Install:

   ```powershell
   helm upgrade --install arcus deploy/helm/arcus -n arcus -f my-values.yaml --wait --timeout 20m
   ```

   The first start installs the engine's database (5–10 minutes). Follow it with `kubectl -n arcus logs -f deploy/arcus-engine -c setup`.

4. Check the chain:

   ```powershell
   helm test arcus -n arcus
   ```

5. Sign in at the public address as the administrator (`engine.config.adminUser`, password `engine-admin-password`) and change that password.

## Licence

The chart refuses to install until the End User Licence Agreement has been accepted. The customer's authorised person reads it (it is in the delivery pack and in the product under Settings > Licence), then you set:

- `licence.acceptEula: true`
- `licence.acceptedBy`: that person's name and e-mail.

The acceptance is kept with the installation in the ConfigMap `<release>-eula` (who, which agreement version, which chart and app version). The product asks again, in its own screen, when the licence key is installed. `licence.mode` is `enforce` (default) or `warn`; `licence.activationUrl` is the online activation address from your order (empty: activate with a request and response file).

The chart also checks your values against `values.schema.json`: an unknown or misspelt key (for example `bff.replicas` instead of `bff.replicaCount`) stops the install with a message naming it, instead of being silently ignored.

## Example values files

| File | For |
|---|---|
| `values-external-db.yaml` | An existing MySQL 8.4. Create the two databases and users first (statements below) |
| `values-ha.yaml` | High availability: 3+ replicas, zone spread, PDBs, two+ engine pods on ReadWriteMany storage, external database |
| `values-openshift.yaml` | A Route instead of an Ingress |

Layer them: `-f my-values.yaml -f deploy/helm/arcus/values-ha.yaml`.

### External database

On the MySQL server, as an administrator:

```sql
CREATE DATABASE arcus_engine CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'arcus_engine'@'%' IDENTIFIED BY '<engine-db-password>';
GRANT ALL PRIVILEGES ON arcus_engine.* TO 'arcus_engine'@'%';
CREATE DATABASE arcus_bff CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'arcus_bff'@'%' IDENTIFIED BY '<session-db-password>';
GRANT ALL PRIVILEGES ON arcus_bff.* TO 'arcus_bff'@'%';
```

Then set `database.engineDatabase: arcus_engine`, `database.engineUser: arcus_engine` and `database.external.host`. Set `max_allowed_packet` to at least 64M on the server (attachments are stored in the database).

## Upgrade

```powershell
helm upgrade arcus deploy/helm/arcus -n arcus -f my-values.yaml --set web.image.tag=1.1.0 --set bff.image.tag=1.1.0 --set engine.image.tag=1.1.0 --wait --timeout 20m
```

1. Take a backup first: `kubectl -n arcus create job --from=cronjob/arcus-backup pre-upgrade`.
2. The engine pod stops, and the new one migrates the data model before it serves (`engine.setup.autoUpgrade`). Expect a few minutes during which the application answers "service unavailable".
3. **There is no rollback.** `helm rollback` puts the old images back on a migrated database. If an upgrade fails, restore the pre-upgrade backup (below).

## Backups and restore

The `backup` CronJob writes `<UTC stamp>/` folders into the backup volume each night: both database dumps and the engine's configuration and files (which include its encryption key). Copy them off the cluster: volume snapshots, or a sync job to object storage with object lock.

Restore (destructive, replaces everything since the backup):

1. Stop everything except the database: delete the autoscalers (`kubectl -n arcus delete hpa -l app.kubernetes.io/instance=arcus`; the next `helm upgrade` recreates them), then `kubectl -n arcus scale deploy -l app.kubernetes.io/instance=arcus --replicas=0`.
2. Run the restore script in a pod with the backup volume, the engine volume (read-write) and the database credentials: the script is `restore.sh` in the `arcus-scripts` ConfigMap, called as `restore.sh <stamp>`.
3. `helm upgrade` with the same values brings everything back.

The day-2 operator ([operator-design.md](operator-design.md)) is designed to do these steps for you.

## Uninstall

```powershell
helm uninstall arcus -n arcus
```

The engine volume, the backup volume and the database volume stay (`helm.sh/resource-policy: keep` and the StatefulSet's claim). Delete them by hand only when the data is no longer needed: `kubectl -n arcus delete pvc -l app.kubernetes.io/instance=arcus`.

## High availability hooks

The chart already carries what the HA work needs: replica counts and HPA minimums per component, PodDisruptionBudgets (created whenever two or more pods can run), `topologySpreadConstraints`, `affinity`, `nodeSelector`, `tolerations` and `priorityClassName` per component, rolling updates with no unavailable pod for `web` and `bff`, and a ReadWriteMany path for the engine with a setup lock so only one pod migrates at a time. [ha-install-runbook.md](ha-install-runbook.md) puts them together; [ha-architecture.md](ha-architecture.md) has the topology, the supported database and storage options and the single-point-of-failure review.

## Proxy, CA certificates and air-gapped sites

`outbound.proxy` and `outbound.caBundle` ([proxy-and-ca.md](proxy-and-ca.md)); `networkPolicy.egress.restrict` and `values-airgap.yaml` ([air-gapped-install.md](air-gapped-install.md)).
