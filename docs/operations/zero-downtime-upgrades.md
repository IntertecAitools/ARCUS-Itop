# Zero-downtime upgrades (HA-07, ARC-13)

How an upgrade runs without users noticing, what it relies on, and how it is verified.

> **State (2026-12-04):** mechanism in the chart; the database-change rule is written and checked in CI. **Not yet verified under load on a cluster** (`deploy/ha-tests/rolling-upgrade.sh` is ready; no cluster was available).

## How it works

`helm upgrade` with new image tags:

| Component | Strategy | Why no downtime |
|---|---|---|
| web | RollingUpdate, maxUnavailable 0, maxSurge 1 | a new pod takes traffic only once Ready; the old one keeps serving until then; PDB min 2 |
| bff | the same | sessions are in the database, so a user's next request can land on any pod |
| engine (ReadWriteMany, 2+ pods) | the same; the first new pod's setup step takes a lock on the shared volume and upgrades the data model once; the others wait | the old pods keep serving meanwhile, which is safe because the new data model only adds (rule below) |
| engine (ReadWriteOnce, 1 pod) | Recreate | **not zero-downtime**: the engine is down while the new pod runs its setup (minutes). Use RWX for HA |
| worker | Recreate | scheduled jobs pause for under a minute; users see nothing |

A stopping web or bff pod first waits `preStopSleepSeconds` (5 s) while still serving, so the Service and the ingress controller stop sending to it, then gets SIGTERM; the BFF finishes requests in flight before it exits. The whole stop has 30 s (engine 60 s).

## What it relies on: the expand/contract rule

During the roll, old and new pods share one database, and `helm rollback` must work afterwards. So releases only **add** to the database; removing or renaming waits for a later release. The full rule, examples and the CI check: [../contributing/database-changes.md](../contributing/database-changes.md).

A release that contains a marked contract step is still rolled the same way (the old release no longer uses what is removed), but rollback past it needs the pre-upgrade backup; its release notes say so.

## Procedure

1. Backup: `kubectl -n arcus create job --from=cronjob/arcus-backup pre-upgrade` and wait for it.
2. `helm upgrade arcus <chart> -n arcus --reuse-values --set web.image.tag=<v> --set bff.image.tag=<v> --set engine.image.tag=<v> --wait --timeout 30m`
3. `helm test arcus -n arcus`
4. Rollback if needed: `helm rollback arcus -n arcus` (expand-only releases).

Air-gapped sites: the same steps from the offline update bundle ([../deployment/air-gapped-install.md](../deployment/air-gapped-install.md)).

## Verification under load

`deploy/ha-tests/rolling-upgrade.sh` runs the prober (two calls a second through the web Service) and, with `LOAD_PASSWORD`, the load test from `backend/scripts/load/load-test.mjs` (small tier) through a port-forward, then upgrades. Pass: no failed prober call, load-test error rate below 0.1 %.

| Run | Cluster | From → to | Prober outage | Load errors | Result |
|---|---|---|---|---|---|
| — | — | — | not run | not run | **untested** |
