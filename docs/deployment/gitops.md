# GitOps: Argo CD and Flux (INS-11)

Arcus Service Desk deploys from Git like any Helm chart. Two examples:

| Tool | File | What it creates |
|---|---|---|
| Argo CD | `deploy/gitops/argocd/application.yaml` | An `Application` with two sources: the chart at a release tag, and your values from your own config repository |
| Flux | `deploy/gitops/flux/helmrelease.yaml` | A `GitRepository` for the chart at a release tag and a `HelmRelease` with inline values plus an optional ConfigMap |

Replace every `example.*` value. Then `kubectl apply -f` the file (Argo CD into the `argocd` namespace; Flux into `flux-system` and `arcus`).

## Rules that matter for Arcus

1. **No secrets in Git.** Point `existingSecret` at a Secret created by External Secrets Operator, Sealed Secrets, SOPS (Flux) or the Argo CD Vault plugin. The key names are in [kubernetes.md](kubernetes.md).
2. **Pin the chart to a release tag**, not a branch. An upgrade is then a reviewed commit that changes the tag.
3. **Back up before the commit that upgrades.** GitOps applies the upgrade as soon as it is merged; the engine migrates its data model on start. Take a backup first (`kubectl -n arcus create job --from=cronjob/arcus-backup pre-upgrade`), or let the day-2 operator do it ([operator-design.md](operator-design.md)).
4. **No automatic rollback.** The Flux example sets `upgrade.remediation.retries: 0` so a failed upgrade is not rolled back onto a migrated database. In Argo CD, do not revert the commit of a failed upgrade: restore the backup, then revert.
5. **Let the autoscalers own replicas.** The Argo CD example ignores `spec.replicas` differences on Deployments, so self-heal does not fight the HPAs. Flux does not need this (Helm leaves `replicas` out when autoscaling is on).
6. **Keep volumes.** The engine and backup volumes carry `helm.sh/resource-policy: keep`; a prune or an uninstall leaves them.
7. **Allow time.** The first install runs the engine setup (several minutes): the Flux example waits 20 minutes; give Argo CD's health check the same patience before alerting.

## Tested

Both files are validated in CI as YAML (their custom resources are skipped by the schema check, which has no Argo CD / Flux schemas). Neither has been applied to a cluster with Argo CD or Flux running: **to verify** with the first live install.
