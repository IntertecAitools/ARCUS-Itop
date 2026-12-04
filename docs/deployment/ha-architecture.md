# High availability: architecture and single-point-of-failure review

Covers ARC-04 (HA topology, supported operator or managed service for every stateful dependency), HA-01 to HA-05 and the architecture review. The install steps are in [ha-install-runbook.md](ha-install-runbook.md); the failure tests that prove it are in [../operations/failure-tests.md](../operations/failure-tests.md).

> **Tested so far:** the chart renders and validates with the HA profile (`helm lint`, `helm template`, CI's kubeconform). **Not yet run on a live cluster**: no failure test, no DB failover, no storage-node loss. Every "measured" cell below says *not measured* until [failure-tests.md](../operations/failure-tests.md) has been run and its results recorded.

## 1. Topology

```
                     clients
                        |
         load balancer (cloud LB across zones, or MetalLB / VIP on-premises)
                        |
       ingress controller x3  (one per zone, PDB min 2)            zone A | zone B | zone C
                        |
               web x3..10   (nginx, stateless, PDB min 2)
                        |
               bff x3..12   (API, stateless: sessions in the database, PDB min 2)
               worker x1    (scheduled jobs; restarted elsewhere within ~1 min)
                        |
               engine x2..4 (system of record, PDB min 1) ---- shared files: ReadWriteMany volume (3 replicas)
                        |
               MySQL 8.4: primary + 2 replicas in 3 zones, automatic failover
                        |
               backups: nightly dump -> object storage with object lock (copied off-site)
```

Every stateless tier runs at least 3 pods (HPA minimum), spread one per zone (`topology.kubernetes.io/zone`, maxSkew 1) and never two on one node (`kubernetes.io/hostname`, DoNotSchedule). Rolling updates keep every pod until its replacement is Ready (`maxUnavailable: 0`). All of this is `deploy/helm/arcus/values-ha.yaml`.

## 2. Stateful dependencies (ARC-04, HA-02 to HA-04)

Arcus has **two** stateful dependencies: the MySQL database and the engine's shared files. There is no separate search engine, cache or message queue:

| Usual dependency | In Arcus | HA comes from |
|---|---|---|
| Database | MySQL 8.4: the engine's data, the BFF's sessions and settings | the database HA options below |
| Object / file storage | The engine's files (configuration, compiled data model, attachments' cache, logs) on one ReadWriteMany volume; backups on a volume and in object storage | the storage options below |
| Search | List filters and quick search run as database queries; no separate index | the database |
| Cache | None shared: each BFF pod keeps a small in-memory schema cache rebuilt at start | nothing to make HA |
| Queue | Outgoing mail waits in a database table and is sent by the engine's background job | the database |

So "search/cache/queue HA mode" is met by the database's HA; there is nothing else to cluster.

### 2.1 Database: supported options

| Where | Supported option | Replication | Failover | Our settings |
|---|---|---|---|---|
| AWS | **Amazon RDS for MySQL 8.4, Multi-AZ DB instance** (or Multi-AZ DB cluster: 1 writer + 2 readable standbys) | synchronous to the standby in another AZ | automatic, typically 60-120 s (DB cluster: typically under 35 s) | `max_allowed_packet=67108864`, parameter group from `docs/performance-db-tuning.md`, TLS required |
| Azure | **Azure Database for MySQL Flexible Server 8.4, zone-redundant HA** | synchronous to the standby in another zone | automatic, typically 60-120 s | the same parameters; `require_secure_transport=ON` |
| Any Kubernetes (on-premises, OpenShift, Rancher) | **MySQL Operator for Kubernetes** (Oracle), InnoDB Cluster: 3 servers + 2 routers: `deploy/helm/ha/mysql-innodbcluster-values.yaml` | Group Replication: a commit needs a majority of the 3 servers to accept it (no committed transaction is lost when one server fails) | automatic: the group elects a new primary in seconds; the routers follow it | `group_replication_consistency=BEFORE_ON_PRIMARY_FAILOVER` (no stale reads after failover), servers spread across 3 zones |
| Alternative on Kubernetes | Percona Operator for MySQL (Percona XtraDB Cluster, Galera) | synchronous, certification-based | automatic (HAProxy/ProxySQL in front) | supported on request; not in our examples |

Not supported for production: the chart's bundled MySQL (`database.bundled: true`), which is a single pod. It restarts automatically but is a single point of failure and is meant for test and small single-node installs.

**Before moving to Group Replication or Galera**, check that every table has a primary key (both refuse writes to tables without one). Run on the current database:

```sql
SELECT t.table_schema, t.table_name
FROM information_schema.tables t
LEFT JOIN information_schema.table_constraints c
  ON c.table_schema = t.table_schema AND c.table_name = t.table_name AND c.constraint_type = 'PRIMARY KEY'
WHERE t.table_type = 'BASE TABLE' AND c.constraint_name IS NULL
  AND t.table_schema IN ('<engine database>', '<session database>');   -- database.engineDatabase / sessionDatabase
```

An empty result is required. **Not yet run against a full production-size engine database**; if it lists tables, the managed-service options (RDS, Azure) still work, since they replicate at the storage level.

What the application is expected to do during a failover (expected from the design, **not yet observed**): open connections fail, the BFF's database pool and the engine open new connections on the next request without pod restarts, and users see errors for the failover time. Sign-in sessions survive (they are in the database). Measured failover time: **not measured** (test: `deploy/ha-tests/db-failover.sh`).

### 2.2 Engine files: supported options (HA-03)

| Where | Supported option | Redundancy |
|---|---|---|
| AWS | Amazon EFS (Regional), `efs-sc` storage class | stored redundantly across 3+ AZs |
| Azure | Azure Files Premium **ZRS**, `azurefile-csi-premium` with `skuName: Premium_ZRS` | 3 copies in 3 zones |
| OpenShift | OpenShift Data Foundation, `ocs-storagecluster-cephfs` | Ceph, 3 replicas (or erasure coding on the data pool) |
| On-premises | Longhorn RWX with 3 replicas (`deploy/helm/ha/storageclass-longhorn-rwx.yaml`), CephFS (Rook), or a NetApp / enterprise NAS export | 3 replicas across zones, or the array's own RAID / erasure coding |

Backups go to object storage with object lock: S3 with Object Lock (AWS, replicated by S3 across AZs), Azure Blob with immutability (ZRS), or an S3-compatible on-premises store (MinIO with erasure coding EC:4 or more, across 4+ nodes). See [../operations/backup-immutable.md](../operations/backup-immutable.md).

### 2.3 Search index rebuild (HA-04)

There is no separate search index to rebuild: search reads the database's own tables and indexes, which are copied by replication and restored with the database. The procedures that matter:

| Situation | Procedure | Downtime |
|---|---|---|
| After restoring a backup (dump) | Nothing: the import rebuilds every index | included in the restore time |
| Slow lists / suspected index damage on one table | `ANALYZE TABLE <table>;` then, if still slow, `ALTER TABLE <table> FORCE;` (online rebuild, MySQL 8.4 InnoDB, `LOCK=NONE`) | none (writes continue; brief metadata lock at start and end) |
| Whole database after storage trouble | `mysqlcheck --all-databases --check`, then `ALTER TABLE ... FORCE` on any table it reports | none per table |
| Engine data model rebuilt (upgrade) | The engine's setup step re-creates its own indexes; it runs in the setup init container | the rolling upgrade (one engine pod at a time) |

**Rebuild time (synthetic measurement, 2026-12-04):** 134 s for a 1.2 GB table, about 110 s per GB (section 6). Measured on a developer laptop with MySQL 8.0, on one synthetic ticket table; a production database server is usually faster. Estimate for a real database: about the measured seconds per GB × the size of the largest tables (`SELECT table_name, ROUND((data_length+index_length)/1024/1024) AS mb FROM information_schema.tables WHERE table_schema='<engine database>' ORDER BY mb DESC LIMIT 10;`).

## 3. Redundant ingress and load balancer (HA-05)

| Layer | Requirement | Where it is set |
|---|---|---|
| Load balancer | Spans all zones and health-checks the nodes: AWS NLB/ALB across 3 subnets, Azure Standard Load Balancer (zone-redundant frontend), on-premises MetalLB (BGP, or L2 with 3 speakers) or an F5/keepalived VIP | the platform |
| Ingress controller | 3 replicas across zones and nodes, PDB min 2, `externalTrafficPolicy: Local` | `deploy/helm/ha/ingress-controller-values.yaml` (Traefik; the same four settings for any controller) |
| OpenShift | The default IngressController with `replicas: 3` and `nodePlacement` across zones | the cluster's ingress operator |
| DNS | One name pointing at the load balancer (no client-side failover needed) | the customer's DNS |
| TLS certificate | cert-manager renews it (or a certificate on the load balancer) | the platform |

## 4. Single points of failure: review

Every component, what fails, and how it is removed. "Residual" lists what is still not redundant and why that is accepted.

| # | Component | Failure | Removed by | Residual | Proven by |
|---|---|---|---|---|---|
| 1 | Load balancer | LB node / zone | cloud LB across zones; MetalLB/VIP with 3 speakers | none in cloud; on-premises the VIP failover takes a few seconds | zone-loss test (on-premises) |
| 2 | Ingress controller | pod / node | 3 replicas, PDB, spread | none | node-loss test |
| 3 | web | pod / node / zone | 3+ pods, spread, PDB min 2, rolling update with no unavailable pod | none | pod-kill, node-loss, zone-loss |
| 4 | bff | pod / node / zone | 3+ pods, spread, PDB min 2; sessions in the database, so any pod serves any user | a request in flight on a dying pod fails once (the browser retries the screen) | pod-kill, node-loss, zone-loss |
| 5 | worker (scheduled jobs: auto-close, mail intake, retention) | pod / node | Kubernetes restarts it on another node (about 1 minute); jobs are idempotent and catch up on the next run | **one replica by design**: the jobs are not leader-elected, so two would run each job twice. Users see no error; jobs run up to ~1-2 minutes late. Follow-up: leader election (a database lock) to allow 2 | node-loss test (check the worker comes back) |
| 6 | engine | pod / node / zone | 2+ pods on ReadWriteMany storage, PDB min 1; its background job runs in every pod with a lock, so one pod's loss does not stop it | with ReadWriteOnce storage (single node) the engine is one pod: **not HA**, use RWX | pod-kill, node-loss, storage-node-loss |
| 7 | engine files (volume) | storage node / disk / zone | RWX storage with 3 replicas or erasure coding (2.2) | Longhorn's share manager is one pod per volume: up to ~1 minute of engine errors if its node dies (choose CephFS/EFS/Azure Files to avoid) | storage-node-loss test |
| 8 | database | server / zone | managed HA or InnoDB Cluster (2.1), automatic failover | errors for the failover time (seconds to 2 minutes) | db-failover test |
| 9 | backups | backup volume / CronJob | copy to object storage with object lock in another zone/region; a missed run alerts (backup age > 26 h) | the in-cluster backup volume itself is single-zone; the object-storage copy is the durable one | DR drill |
| 10 | DNS / certificates | expiry, DNS outage | cert-manager renewal + expiry alert at 30 days; customer DNS is redundant by nature | none | monitoring |
| 11 | Kubernetes control plane | API server down | managed control planes are multi-zone (EKS, AKS, OpenShift with 3 masters); running pods keep serving if the API is down | a single-master kubeadm cluster is a SPOF for changes (not for serving) | platform choice |
| 12 | Outside services: mail relay, identity provider, AI service, licence server | outage | Arcus keeps working without them: mail waits in the queue; local sign-in still works if SSO is down; AI drafting reports an error and the manual form stays; the licence is checked offline from the signed file | sign-in for SSO-only users needs the identity provider | llm-down, email-down tests |
| 13 | A whole region | region outage | not HA: disaster recovery to a standby region ([../operations/disaster-recovery.md](../operations/disaster-recovery.md)) | RPO/RTO of the DR tier | DR drill ([../operations/dr-drill.md](../operations/dr-drill.md)) |

Known gaps (to close in later releases, tracked as follow-ups):

- The licence timers (usage snapshot, revocation fetch) run in every BFF pod, not only one: harmless (idempotent) but wasteful.
- The worker is a single replica (row 5).
- web, engine and the bundled database start as root (PSS "baseline", not "restricted"; OpenShift needs `anyuid` for them).

## 5. The HA profile (HA-01)

`deploy/helm/arcus/values-ha.yaml` sets, on top of the defaults:

| Component | Replicas (HPA min-max) | PDB | Spread |
|---|---|---|---|
| web | 3-10 | min 2 | zone (ScheduleAnyway) + node (DoNotSchedule) |
| bff | 3-12 | min 2 | zone + node |
| engine | 2-4, ReadWriteMany | min 1 | zone + node |
| worker | 1 (see row 5) | none | Recreate |
| database | external (2.1) | n/a | n/a |

Zone spread is `ScheduleAnyway` so a cluster that has temporarily lost a zone can still schedule all pods; node spread is strict.

## 6. Measurements

| What | Result | How / when |
|---|---|---|
| Index rebuild, 1 M-row synthetic ticket table (1.2 GB with 8 secondary indexes) | **134 s** for `ALTER TABLE ... FORCE` (every index), about **110 s per GB**; `ANALYZE TABLE` 0.2 s | MySQL 8.0.46 on a developer laptop (Windows, 1 GB buffer pool), 2026-12-04. Synthetic data, not a copy of a real engine database; a FULLTEXT build was stopped after 20 min (Arcus uses no FULLTEXT index) |
| Failure tests (pod, node, zone, DB, storage, AI, mail) | **not measured** | needs a cluster: [../operations/failure-tests.md](../operations/failure-tests.md) |
| Rolling upgrade under load | **not measured** | `deploy/ha-tests/rolling-upgrade.sh` |
