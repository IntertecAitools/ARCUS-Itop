# HA building blocks for the stateful dependencies (ARC-04, HA-02..HA-05)

Examples for the pieces Arcus does not run itself. docs/deployment/ha-architecture.md
says which to choose; none of them has been installed by us yet (see "Tested" there).

| File | For | Installs with |
|---|---|---|
| `mysql-innodbcluster-values.yaml` | Database on a self-managed cluster: MySQL InnoDB Cluster, 3 servers + 2 routers, automatic failover | MySQL Operator for Kubernetes (`mysql-operator/mysql-innodbcluster` chart) |
| `storageclass-longhorn-rwx.yaml` | Engine files on-premises: ReadWriteMany with 3 replicas across zones | Longhorn 1.9+ |
| `ingress-controller-values.yaml` | Redundant ingress: 3 controller pods across zones, PDB, local traffic policy | Traefik chart (or the same settings on your controller) |

Managed services need no file here: Amazon RDS for MySQL Multi-AZ, Amazon EFS, Azure
Database for MySQL Flexible Server (zone-redundant HA), Azure Files ZRS. Their settings
are in ha-architecture.md.
