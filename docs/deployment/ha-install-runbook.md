# One-day highly available install (INS-15)

A runbook for installing Arcus Service Desk with no single point of failure in one working day, on a customer's Kubernetes cluster. One Arcus engineer drives; the customer's platform engineer and DBA are on call.

> **State:** draft, **not yet rehearsed**. It becomes the standard runbook after one timed rehearsal on AKS (hypervisor-test-plan.md, test K-3). Times are estimates.

## What "highly available" means here

| Layer | How |
|---|---|
| Web and API | 3+ pods each, spread across zones and nodes, PodDisruptionBudget min 2, autoscaled |
| Engine | 2+ pods on ReadWriteMany storage, PDB min 1; setup and upgrades serialised by a lock |
| Scheduled jobs | One worker pod, restarted by Kubernetes within a minute if its node fails (jobs are idempotent and catch up) |
| Database | External highly available MySQL 8.4: Azure Database for MySQL Flexible Server with zone-redundant HA, Amazon RDS Multi-AZ, or a MySQL operator with 3 instances |
| Ingress | The platform's load balancer and 2+ ingress controller replicas |
| Backups | Nightly CronJob, copied to object storage with object lock |

Not covered by this runbook: a second region (disaster recovery: docs/operations/disaster-recovery.md).

## Prerequisites (agreed before the day; checklist sent 5 working days ahead)

- [ ] Cluster: Kubernetes 1.36 or 1.37, 3+ nodes of 8 vCPU / 32 GiB in 3 zones, metrics-server, an ingress controller with 2+ replicas.
- [ ] Storage: a default ReadWriteOnce class and a ReadWriteMany class (Azure Files Premium, EFS, CephFS, NetApp, Longhorn RWX).
- [ ] The ReadWriteMany volume's root is writable by uid/gid 33 (the engine runs as www-data). Many RWX drivers ignore `fsGroup`: on EFS use an access point with PosixUser 33:33 and root directory owner 33:33; on Azure Files NFS or any NFS export, `chown 33:33` the export root; on Azure Files SMB, mount options `uid=33,gid=33`.
- [ ] Database: a MySQL 8.4 HA instance, `max_allowed_packet` ≥ 64M, reachable from the cluster; an admin login for the DBA to run the CREATE statements.
- [ ] DNS name and TLS certificate (or cert-manager with an issuer).
- [ ] Mail relay host, port, account; outbound allowed.
- [ ] Single sign-on: an app registration (client ID, secret, tenant) if used.
- [ ] Registry: the Arcus images mirrored, or pull access granted.
- [ ] Object storage bucket/container with object lock for backup copies.
- [ ] A namespace-admin login for the Arcus engineer.

## Timeline

| Time | Step | Who | Done when |
|---|---|---|---|
| 09:00 | 1. Kick-off: confirm prerequisites, change window, contacts | Both | Checklist all ticked |
| 09:30 | 2. Pre-flight: `arcus-preflight.sh --profile ha --rwx-storage-class <class> --db-host <db> --smtp-host <relay> --host <name> --object-lock-… --in-cluster --report preflight.md` | Arcus | No FAIL; WARNs accepted in writing |
| 10:00 | 3. ReadWriteMany proof: create a test RWX claim and two pods on different nodes writing to it; delete them | Arcus | Both pods see each other's file |
| 10:15 | 4. Database: DBA runs the CREATE statements ([kubernetes.md](kubernetes.md), "External database") | DBA | Both users can log in from a pod |
| 10:45 | 5. Secrets: create `arcus-secrets` (or the ExternalSecret) | Customer | `kubectl get secret` shows every required key |
| 11:00 | 6. Values: `my-values.yaml` (public URL, registry, tags, SSO, mail, ingress class) + `values-ha.yaml` with the RWX class and DB host | Arcus | Reviewed by the customer |
| 11:30 | 7. Install: `helm upgrade --install arcus deploy/helm/arcus -n arcus -f my-values.yaml -f values-ha.yaml --wait --timeout 30m` | Arcus | All pods Ready; `helm test` passes |
| 12:30 | Lunch (the first install's setup runs in the meantime if slow) | | |
| 13:30 | 8. Sign-in: administrator signs in, changes the password, enables MFA; SSO test user signs in | Both | Both sign-ins work |
| 14:00 | 9. Smoke test: create, assign, comment, resolve a ticket; attachment upload; notification email arrives | Customer | All five work |
| 14:30 | 10. Failure drills (below) | Arcus | Each passes |
| 15:30 | 11. Backup: run the CronJob by hand; check the dump; confirm the copy lands in the object-lock bucket | Arcus | Backup folder and object copy present |
| 16:00 | 12. Monitoring: alerts on pod restarts, HPA at max, backup age > 26 h, certificate < 30 days | Customer | Test alert received |
| 16:30 | 13. Hand-over: values file and pre-flight report stored in the customer's repo; runbook signed | Both | Sign-off |

## Failure drills (step 10)

| Drill | How | Expected |
|---|---|---|
| Lose a web/API pod | `kubectl delete pod` one `web` and one `bff` pod | No error seen by a signed-in user (refresh works) |
| Drain a node | `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data` | PDBs hold: at least 2 web/bff and 1 engine pod stay Ready; drain completes; uncordon |
| Lose an engine pod | `kubectl delete pod` one engine pod | Requests continue on the other; new pod Ready in < 3 min |
| Database fail-over | DBA triggers a manual fail-over | API errors for < 2 min, then recovers without restarts |
| Scale-out | Load the API with k6 (sign-in, ticket list, ticket view) until CPU > 70 % | HPA adds bff pods; they become Ready and take traffic |

## If something goes wrong

- Install stuck: `kubectl -n arcus logs deploy/arcus-engine -c setup` (engine setup), `kubectl -n arcus describe pod` (scheduling, image pulls, volume mounts).
- RWX volume not mounting on a second node: the class is not really ReadWriteMany; fall back to `engine.replicaCount: 1` with ReadWriteOnce and record a deviation.
- Database refused: check the user host (`'%'`), TLS requirement (`database.external.tls`), and the firewall.
- Stop and roll back the day: `helm uninstall arcus -n arcus`, drop the two databases; nothing else is touched.
