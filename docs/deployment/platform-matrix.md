# Supported platform matrix (ARC-03)

Published 4 December 2026 for Arcus Service Desk 1.x. Reviewed at every Kubernetes minor release (about every four months).

**How to read it.** *Supported* means we test it and accept support cases on it. *To verify* means the chart is built to run there but we have not yet completed the test in [hypervisor-test-plan.md](hypervisor-test-plan.md) or a live install; it becomes *Supported* when that test passes. *Works, not supported* means nothing stops it, but we do not test it.

## Kubernetes

Policy: the **current and previous** upstream Kubernetes minor releases. A distribution is supported when the Kubernetes minor it ships is in that window, or is the newest the vendor ships.

| Kubernetes | Status | Notes |
|---|---|---|
| 1.37 (current) | Supported — to verify | Chart renders and schema-validates for it in CI |
| 1.36 (previous) | Supported — to verify | Chart renders and schema-validates for it in CI |
| 1.30 – 1.35 | Works, not supported | The chart needs only stable APIs (apps/v1, autoscaling/v2, policy/v1, batch/v1, networking.k8s.io/v1) |
| below 1.30 | Not supported | The chart refuses to install (`kubeVersion: >=1.30`) |

When 1.38 is released, it becomes *current*, 1.37 *previous*, and 1.36 moves to *works, not supported* after a 90-day overlap.

## Distributions

| Distribution | Versions | Status | Specifics |
|---|---|---|---|
| Upstream Kubernetes (kubeadm) | 1.36, 1.37 | Supported — to verify | Needs an ingress controller, metrics-server, a default storage class |
| Azure Kubernetes Service (AKS) | 1.36, 1.37 | Supported — to verify | Storage: `managed-csi` (disks), `azurefile-csi-premium` (ReadWriteMany for HA); database: Azure Database for MySQL Flexible Server 8.4 |
| Red Hat OpenShift | 4.21 (Kubernetes 1.34) and the next minor | Supported — to verify | `values-openshift.yaml` (a Route instead of an Ingress). The web, engine and bundled-database containers start as root and drop privileges: today they need the `anyuid` SCC. Removing that need is planned (see "Known limits") |
| SUSE Rancher RKE2 | 1.36, 1.37 lines | Supported — to verify | ingress-nginx is bundled; add a storage class (Longhorn or the vSphere CSI driver) |
| Amazon EKS | 1.36, 1.37 | Works, not supported | Our own hosted service runs on Docker Compose; EKS is not in the test plan yet |
| k3s, kind, Docker Desktop, minikube | any | Evaluation only | Fine for a demo with the `eval` profile; not for production |

OpenShift versions follow Red Hat's own Kubernetes base, which trails upstream by about two minors; we support the versions Red Hat supports that are 4.21 or newer.

## Cluster prerequisites

The [pre-flight checker](preflight.md) tests every line.

| Need | Why |
|---|---|
| metrics-server (or the platform's metrics API) | The autoscalers read CPU and memory from it |
| An ingress controller (or OpenShift routes) | Brings HTTPS traffic to the web component |
| A default storage class, ReadWriteOnce | Database, engine files, backups |
| A ReadWriteMany storage class (HA only) | Two or more engine pods share one volume |
| A TLS certificate for the public host name | cert-manager or your own certificate in a `kubernetes.io/tls` Secret |
| NTP on every node, clocks within 5 seconds | Sign-in codes (TOTP), session expiry, SLA timers |
| Outbound to your mail relay (port 587 or 465) | Notifications and password resets |
| Optional: object storage with object lock | Immutable copies of the nightly backups |

## Sizing

| Profile | Use | Nodes | Each node | Storage |
|---|---|---|---|---|
| `eval` | Demo, pilot, up to 25 agents | 1 | 2 vCPU, 8 GiB | 50 GiB |
| `standard` | Production up to ~200 agents | 3 | 4 vCPU, 16 GiB | 150 GiB (database 20, engine 20, backups 50, headroom) |
| `ha` | Production, no single point of failure | 3+ in 3 zones | 8 vCPU, 32 GiB | as `standard`, plus ReadWriteMany for the engine and an external HA database |

The chart's requests add up to about 0.9 vCPU and 2.7 GiB at the default replica counts; the limits allow bursts to about 9 vCPU. Large data sets need a bigger database buffer pool (`database.innodbBufferPoolSize`); see the performance targets for the tiers.

## Database

| Database | Status |
|---|---|
| MySQL 8.4 LTS, bundled in the chart (one pod) | Supported (`standard` profile) |
| MySQL 8.4 LTS, external: Azure Database for MySQL Flexible Server, Amazon RDS / Aurora MySQL 8.4-compatible, a MySQL operator (e.g. Percona, Oracle MySQL Operator) | Supported for `ha` — to verify per service |
| MySQL 8.0 | Works, not supported (end of life April 2026) |
| MariaDB 10.11 / 11.4 LTS | To verify — compatible at the SQL level the product uses, not yet tested |
| Others (PostgreSQL, SQL Server) | Not supported |

## Browsers

The web application is tested with Playwright on Chromium in every build.

| Browser | Versions | Status |
|---|---|---|
| Microsoft Edge | current and previous major | Supported |
| Google Chrome | current and previous major | Supported |
| Mozilla Firefox | current and ESR | Supported — to verify (not in the automated journeys yet) |
| Apple Safari (macOS, iOS) | current and previous major | Supported — to verify (not in the automated journeys yet) |
| Internet Explorer, legacy Edge | — | Not supported |

## Hypervisors (appliance and self-managed Kubernetes nodes)

| Platform | Status |
|---|---|
| VMware vSphere 8 | To verify ([hypervisor-test-plan.md](hypervisor-test-plan.md)) |
| Microsoft Hyper-V (Windows Server 2022 / 2025) | To verify |
| Nutanix AHV | To verify |
| OpenShift Virtualization | To verify |

## Known limits

- **One bundled database pod.** High availability needs an external highly available MySQL ([ha-install-runbook.md](ha-install-runbook.md)).
- **One worker pod.** Scheduled jobs (auto-close, mail intake, retention) are not yet leader-elected; the chart refuses more than one worker.
- **Root at start.** The web, engine and bundled database containers start as root and then drop to an unprivileged user, so restricted Pod Security (and OpenShift's `restricted-v2` SCC) does not admit them yet; the namespace needs the `baseline` level (OpenShift: `anyuid`).
- **No automatic rollback.** An upgrade migrates the database; going back means restoring the pre-upgrade backup.
