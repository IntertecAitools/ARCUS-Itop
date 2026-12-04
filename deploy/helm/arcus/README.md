# arcus Helm chart

The whole Arcus Service Desk product in one chart: web, BFF, worker, engine (with its cron), MySQL 8.4 (optional), nightly backups, Ingress or OpenShift Route, NetworkPolicies, HPAs and PDBs.

- Install guide: `docs/deployment/kubernetes.md`
- Every value: `values.yaml`
- Examples: `values-ha.yaml`, `values-openshift.yaml`, `values-external-db.yaml`
- CI values (placeholders only): `ci/ci-values.yaml`

```powershell
helm upgrade --install arcus deploy/helm/arcus -n arcus --create-namespace -f my-values.yaml --wait --timeout 20m
```

`files/01-databases.sh`, `files/backup.sh`, `files/loop.sh` and `files/restore.sh` are copies of `docker/mysql-init/` and `docker/backup/` (Helm reads files only from inside the chart). CI fails when they differ: change the originals and copy them here.

Checks run in CI (`.github/workflows/ci.yml`, job "Kubernetes chart"): `helm lint`, `helm template` for every example values file, kubeconform (strict) on the output, the pre-flight checker's tests and the operator's unit tests.
