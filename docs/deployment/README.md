# Deploying Arcus Service Desk

Arcus Service Desk runs as containers. There are three ways to run it:

| Way | For | Guide |
|---|---|---|
| Kubernetes, one Helm chart | Customers with a Kubernetes platform (AKS, OpenShift, RKE2, upstream) | [kubernetes.md](kubernetes.md) |
| Docker Compose on one server | Small installations and our own hosted environments | [../deployment.md](../deployment.md) |
| Appliance (three VM images) | Customers without Kubernetes skills, on VMware / Hyper-V / Nutanix | [appliance-design.md](appliance-design.md) (design) |

| Document | What it covers | State |
|---|---|---|
| [platform-matrix.md](platform-matrix.md) | Supported Kubernetes versions, distributions, database, browsers, sizing | Published; cells marked "to verify" are not yet tested |
| [kubernetes.md](kubernetes.md) | Installing, upgrading and uninstalling with Helm | Chart linted and rendered in CI; not yet installed on a live cluster |
| [preflight.md](preflight.md) | The pre-flight checker: what it tests, how to read the report | Script tested against a stubbed cluster |
| [gitops.md](gitops.md) | Argo CD and Flux examples | Examples schema-checked; not run |
| [install-profiles.md](install-profiles.md) | Single-node (evaluation, non-production) and HA (production) profiles; what the HA profile depends on and what you bring | Profiles render and pass the guard rails in CI; not yet installed on a live cluster |
| [ha-install-runbook.md](ha-install-runbook.md) | A one-day highly available install | Runbook draft; not yet rehearsed |
| [ha-architecture.md](ha-architecture.md) | HA topology, supported database/storage options, single-point-of-failure review | Written; chart profile renders; failure tests not yet run |
| [proxy-and-ca.md](proxy-and-ca.md) | Outbound proxy and customer CA certificates on every component | Built; proxy/CA behaviour of the API tested locally; not on a live cluster |
| [air-gapped-install.md](air-gapped-install.md) | Installing and updating with no internet: image bundle, mirror, offline licence and AI, egress lock | Scripts written; outbound-address scan passes; no end-to-end air-gapped install yet |
| [hypervisor-test-plan.md](hypervisor-test-plan.md) | Test plan for VMware, Hyper-V, Nutanix, OpenShift Virtualization | Plan; not yet executed |
| [appliance-design.md](appliance-design.md) | The three-VM appliance option | Design |
| [operator-design.md](operator-design.md) | The day-2 operator: backup, restore, upgrade, scale | Design plus a skeleton |

Files: the chart is `deploy/helm/arcus/`, the pre-flight checker `deploy/preflight/`, the GitOps examples `deploy/gitops/`, the operator skeleton `deploy/operator/`, HA building blocks `deploy/helm/ha/`, failure tests `deploy/ha-tests/`, air-gap scripts `deploy/airgap/`.

Operations: [failure tests](../operations/failure-tests.md), [zero-downtime upgrades](../operations/zero-downtime-upgrades.md), [DR drill](../operations/dr-drill.md).
