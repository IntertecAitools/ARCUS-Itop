# HA failure tests (HA-06)

A runnable suite plus a checklist. Run it on a new HA install before go-live, after any change to the platform (cluster, storage, database), and yearly. Record every run in `docs/testing/TEST_LOG.md`.

> **State (2026-12-04):** scripts written and syntax-checked; the chart they install renders. **Not yet run against any cluster** (no kind or live cluster was available when they were written). Every result below is still to be filled in.

## The suite

`deploy/ha-tests/`, bash + kubectl + helm. Each script starts a **prober** pod in the cluster that calls the app twice a second through the web Service (`/api/auth/options`, and, with `PROBE_USER`/`PROBE_PASSWORD`, a signed-in incident list that goes through every tier down to the database), injects one failure, waits, restores, and appends a row to `results.md`: calls, failed calls, the longest outage in seconds, container restarts, PASS/FAIL against the allowed outage.

| Script | Failure | Pass (HA profile, RWX storage, HA database) | On kind |
|---|---|---|---|
| `pod-kill.sh` | deletes a web and a bff pod every 20 s, 5 rounds | longest outage ≤ 2 s | same |
| `node-loss.sh` | stops a node running a bff pod for 3 min | ≤ 5 s | same (picks a node without the single engine pod) |
| `zone-loss.sh` | stops every node of one zone for 5 min | ≤ 10 s | `ZONE=zone-b` or `zone-c` avoids the engine's zone |
| `db-failover.sh` | `MODE=operator`: deletes the InnoDB Cluster primary; `MODE=managed`: you trigger the RDS / Azure failover; `MODE=bundled`: restarts the single bundled database | operator ≤ 30 s, managed ≤ 120 s, no app restarts | `bundled` only: shows reconnection, allowed 180 s |
| `storage-node-loss.sh` | stops the node holding the engine's volume (or `STORAGE_NODE`) for 5 min | ≤ 10 s | expected FAIL (node-local storage): documents why RWX is required |
| `llm-down.sh` | points AI drafting at an address that never answers | no outage, no restarts; draft call (with `PROBLEM_ID`) fails cleanly with 502/504 | same |
| `email-down.sh` | points the engine's and BFF's mail relay at an address that never answers | no outage, no restarts | same |
| `rolling-upgrade.sh` | rolls web and bff (or all, with `NEW_TAG`) under the load test | no outage; load-test errors < 0.1 % | same |
| `check-no-egress.sh` | with `values-airgap.yaml`: tries to reach the internet from bff and engine pods | both refused; bff still reaches the engine | needs kind 0.24+ (kindnet NetworkPolicy) |

On kind: `deploy/ha-tests/kind-up.sh` creates a 5-node cluster (control plane + 4 workers in 3 zones), loads the locally built images and installs with `values-ha.yaml` + `values-kind.yaml` (bundled database, one engine pod, since kind has only node-local storage). Then:

```powershell
bash deploy/ha-tests/run-all.sh
```

On a real cluster set `CLUSTER=real`: the node and zone tests then ask you to power the nodes off and on. Never run the suite against production without a change ticket and the customer's agreement: it stops nodes and writes test tickets.

## Checklist (manual parts, and what the scripts cannot see)

| # | Check | How | Result |
|---|---|---|---|
| 1 | Pod kill | `pod-kill.sh` | not run |
| 2 | Node loss | `node-loss.sh`; also: the worker pod comes back on another node within 2 min (`kubectl get pods -l app.kubernetes.io/component=worker -o wide`) | not run |
| 3 | Zone loss | `zone-loss.sh`; also: HPA does not scale to max in panic; pods return to balance after the zone is back | not run |
| 4 | Database failover | `db-failover.sh`; also: no data lost (the last ticket created before the failover is still there) | not run |
| 5 | Storage node loss | `storage-node-loss.sh`; also: the storage system rebuilds its third replica (Longhorn/Ceph dashboard) | not run |
| 6 | AI service down | `llm-down.sh`; also: the problem screen shows the AI error and the manual form still saves | not run |
| 7 | Mail relay down | `email-down.sh`; also: after restore, the queued notification arrives (create a ticket during the outage, check the inbox afterwards) | not run |
| 8 | Identity provider down | block the IdP host in the egress policy / proxy: SSO users get a clear error; a local administrator can still sign in | not run |
| 9 | Rolling upgrade under load | `rolling-upgrade.sh` with `LOAD_PASSWORD` | not run |
| 10 | No internet at run time | `check-no-egress.sh` with `values-airgap.yaml` | not run |
| 11 | Backup during load | run the backup job during `rolling-upgrade.sh`; the dump restores ([dr-drill.md](dr-drill.md)) | not run |

## Recording

Copy `results.md` into the `TEST_LOG.md` session entry with the cluster (platform, version, nodes, storage class, database option), the release tested, and the person who ran it.
