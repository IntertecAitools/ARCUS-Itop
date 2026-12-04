# Pre-flight checker (INS-03)

`deploy/preflight/arcus-preflight.sh` checks a cluster before Arcus Service Desk is installed and prints a PASS / WARN / FAIL / SKIP line per check, then a verdict. It changes nothing, except with `--in-cluster`, which runs one short-lived pod (deleted at the end).

Run it from a Linux or macOS admin machine (or WSL) with `kubectl` pointed at the target cluster. `openssl`, and the `aws` or `az` CLI for the object-lock check, are used when present.

```bash
deploy/preflight/arcus-preflight.sh --profile standard --namespace arcus \
  --host helpdesk.example.com --tls-secret arcus-tls \
  --db-host mysql.example.internal --smtp-host smtp.office365.com \
  --object-lock-azure backupsacct/arcus-backups \
  --in-cluster --report preflight-report.md
```

Exit status 0: no FAIL (WARN and SKIP allowed); 1: at least one FAIL; 2: bad options. Attach the `--report` Markdown file to the installation record.

## Checks

| Check | PASS when | On FAIL |
|---|---|---|
| `k8s-version` | Server minor is a supported one (1.36, 1.37) | Below 1.30: upgrade the cluster. 1.30–1.35 is a WARN (works, not supported) |
| `node-count` | Ready, schedulable nodes ≥ profile (eval 1, standard 3, ha 3) | Add nodes or uncordon them |
| `node-size` | Enough nodes with the profile's allocatable vCPU / memory (eval 2/8 GiB, standard 4/16, ha 8/32; 15 % tolerance for system reservations) | Bigger node pool |
| `zones` (ha) | Nodes in 3+ zones (2 is a WARN) | Spread the node pool over zones |
| `namespace` | Exists (WARN if not: Helm can create it) | — |
| `rights` | You can create every kind of object the chart makes | Ask the cluster admin for a namespace-admin role |
| `storage-class` | A default class exists, or the one given with `--storage-class` | Set a default class or pass `global.storageClass` |
| `rwx-storage` (ha) | The `--rwx-storage-class` exists and its provisioner is known to offer ReadWriteMany (Azure Files, EFS, NFS, CephFS, Longhorn, NetApp, Portworx, vSphere file, Nutanix Files); unknown provisioner is a WARN | Install a ReadWriteMany class |
| `snapshots` | A VolumeSnapshotClass exists (WARN otherwise: nightly dumps still work) | Install the CSI snapshot controller |
| `metrics-api` | `v1beta1.metrics.k8s.io` is Available | Install metrics-server: without it no autoscaler scales |
| `ingress-class` | An IngressClass exists, or OpenShift routes | Install an ingress controller |
| `tls-secret` | The Secret's certificate is valid 30+ days and covers `--host` (under 30 days is a WARN) | Renew or reissue the certificate |
| `dns` | `--host` resolves from the admin machine | Create the DNS record |
| `tls-endpoint` | `--host:443` presents a certificate valid 30+ days (nothing answering yet is a WARN) | Fix the certificate on the load balancer / ingress |
| `db-reachable` | `--db-host:--db-port` answers TCP from the admin machine (WARN if not: test from the cluster) | Firewall, private endpoint |
| `object-lock` | The S3 bucket has object lock, or the Azure container an immutability policy | Create a bucket with object lock enabled (cannot be added later on S3) |
| `ntp-local` | This machine's clock is NTP-synchronised (WARN otherwise) | Enable NTP |
| `clock-skew` | API server clock within `--max-clock-skew` (5 s) of this machine | Fix NTP on the control plane / this machine |
| `node-clock` (in-cluster) | A pod's clock within 5 s (+10 s for the round trip) | Fix NTP on the nodes |
| `dns-cluster` (in-cluster) | Cluster DNS resolves `kubernetes.default` | CoreDNS is broken |
| `dns-in-cluster` (in-cluster) | `--host` resolves from a pod (WARN otherwise) | Split-horizon DNS |
| `db-in-cluster` (in-cluster) | `--db-host:--db-port` answers from a pod | Firewall, network security group, private endpoint DNS |
| `smtp-port` | `--smtp-host:--smtp-port` answers (from a pod with `--in-cluster`) | Allow egress to the mail relay |

Air-gapped clusters: mirror `busybox:1.37` and pass `--pod-image registry.example.com/busybox:1.37`. Namespaces with restricted Pod Security admit the test pod (it runs as nobody, no privileges).

## What it does not check

- Load balancer and firewall rules in front of the ingress beyond port 443 answering.
- The database's version and settings (`max_allowed_packet`): check them with your DBA.
- Image pulls from your registry (the first install shows `ImagePullBackOff` if they fail).
- That a ReadWriteMany class really mounts on several nodes: the HA runbook has a test claim for that.

## Tested

`deploy/preflight/test.sh` runs the checker against a stubbed `kubectl` (a supported cluster, an HA cluster with too-small nodes, an old cluster with no storage, metrics or ingress, and no `kubectl` at all) in CI. It has not yet been run against a real cluster (to verify with the first live install).
