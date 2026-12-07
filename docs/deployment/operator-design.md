# Day-2 operator: design and skeleton (INS-16)

**State:** design plus a skeleton. The decision logic (`deploy/operator/controller/reconcile.mjs`) is unit-tested; the loop that carries it out (`main.mjs`) has **never run against a cluster**, and restore is not implemented. Nothing here is for production yet.

## Goal

Customers run Arcus Service Desk without knowing its internals. The operator turns the four day-2 tasks into fields on one Kubernetes object:

| Task | The customer does | The operator does |
|---|---|---|
| Install | Creates an `ArcusInstallation` | `helm install` of the chart with the object's values |
| Backup | Sets `spec.backup` (or nothing: nightly by default) | Keeps the chart's backup CronJob in line; reports `BackupFresh=False` when the newest backup is older than `maxAgeHours` |
| Upgrade | Changes `spec.version` | Takes a backup, waits for it, then `helm upgrade`s; never rolls back on its own |
| Restore | Sets `spec.restore: {requestId, backupId}` | Stops the product, restores the named backup, brings it back; once per `requestId` |
| Scale | Sets `spec.scale.{web,bff,engine}` | Raises the replica counts / HPA minimums |

## The resource

`deploy/operator/config/crd.yaml` (`arcus.intertec.io/v1alpha1`, kind `ArcusInstallation`, short name `arcus`) and an example in `example.yaml`:

```yaml
apiVersion: arcus.intertec.io/v1alpha1
kind: ArcusInstallation
metadata: { name: helpdesk, namespace: arcus }
spec:
  version: "1.0.0"
  values: { publicUrl: https://helpdesk.example.com, existingSecret: arcus-secrets, licence: { acceptEula: true, acceptedBy: "Name <name@example.com>" } }
  scale: { web: 2, bff: 3 }
  backup: { schedule: "0 2 * * *", keepDays: 14 }
  upgrade: { backupFirst: true }
```

`kubectl get arcus` shows version, phase (`Installing`, `Ready`, `BackingUp`, `Upgrading`, `Restoring`, `Degraded`, `Paused`) and last backup.

## How it decides

Each pass computes a plan from three inputs — the spec, the status and what it observes (the Helm release and its status, running Jobs, the backup list, ready replicas) — and carries it out. Rules, in priority order:

1. `paused` → do nothing.
2. A backup / restore / upgrade Job is running → wait.
3. Helm release pending → wait (another actor is changing it).
4. New restore request → refuse if the backup does not exist; otherwise scale to zero, run the restore Job, mark the request handled.
5. No release → install.
6. Version differs → backup first (unless `backupFirst: false`), record that the backup was for this version, then upgrade on a later pass.
7. Release failed → `Degraded`, no action. A human decides between fixing forward and restoring.
8. Replicas below `spec.scale` → re-apply values.
9. Report backup freshness and `Ready`.

**One data-changing step per pass.** After a backup, upgrade or restore the next pass looks again before doing more, so a crash between steps is safe: the plan is recomputed from what is really there.

**Never roll back automatically.** An upgrade may have migrated the database; the previous version cannot read it. The way back is restore.

## Skeleton (what exists)

| File | What | Tested |
|---|---|---|
| `config/crd.yaml` | The CRD with an OpenAPI schema and printer columns | Schema-validated in CI |
| `config/rbac.yaml` | ServiceAccount, namespaced Role and RoleBinding; Services, Ingresses and NetworkPolicies read-only | Schema-validated and security-scanned in CI |
| `config/example.yaml` | An example installation | — |
| `controller/reconcile.mjs` | `plan()` and `buildValues()`: the rules above as a pure function | 12 unit tests (`node --test deploy/operator/controller/reconcile.test.mjs`), in CI |
| `controller/main.mjs` | Poll loop: observe with `kubectl`/`helm`, act, patch status | **Never run** |

## What is missing before it is a product

| Gap | Plan |
|---|---|
| Restore Job | A Job template running the backup image's `restore.sh <stamp>` with the engine volume read-write; suspend the HPAs before scaling to zero |
| Backup index | The backup job writes a small index (ConfigMap or a JSON file in object storage) the operator lists |
| Status patching | `markRestoreHandled` / `setStatus` actions write `status` (stubbed now) |
| Watches | Replace polling with informers (or rewrite on controller-runtime / Kopf once the language is chosen) |
| Leader election | Lease-based, so two operator replicas never act together |
| Packaging | An operator image (node + helm + kubectl), a Deployment manifest, an OLM bundle for OpenShift OperatorHub |
| Off-cluster backups | Sync each backup to object storage with object lock (S3 / Azure Blob immutability) |
| Events and metrics | Kubernetes Events for every action; Prometheus metrics for backup age and phase |
| Network rights | The skeleton's Role cannot change Services, Ingresses or NetworkPolicies (that right allows traffic interception and lifting isolation; the security scan flags it as KSV-0056). So `helm upgrade` from the operator fails when a release changes one of them. Decide: (a) grant the right and record a security acceptance approved by the product owner, or (b) keep the operator out of network objects: a person (or GitOps) applies releases that change them, the operator does the rest. Recommendation: (b) |
| Language decision | Keep Node (team skills, shares code with the BFF) or move to Go + controller-runtime (ecosystem standard, OLM tooling). Recommendation: Go for the product, keep `reconcile.mjs`'s rules and tests as the specification |

Estimate to a supported v1: 6–8 weeks for one engineer, plus the hypervisor test plan's K-7 and K-8 run through the operator.
