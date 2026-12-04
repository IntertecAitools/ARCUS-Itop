# Autoscaling test plan (PRF-09)

**Status: plan and script ready, NOT RUN.** There was no Kubernetes cluster to
run it on (no kind/k3d on the test laptop, Docker Desktop not answering, and a
cloud cluster costs money and needs the owner's yes). The Helm chart it
targets is in PR #96 (`deploy/helm/arcus`), not yet merged when this was
written.

## What it proves

1. **Scale out under load:** the BFF's HorizontalPodAutoscaler (chart default:
   2–8 pods, 70 % CPU, 80 % memory) adds pods when load rises, and response
   times recover once they are up.
2. **Scale in without dropped sessions:** when load falls, pods are removed
   and nobody signed in is logged out or sees an error.

## Before running

| Need | Why |
| --- | --- |
| A staging cluster, the chart installed with `values-ha.yaml` or at least `bff.autoscaling.enabled=true` | |
| `SESSION_STORE=mysql` on the BFF (external or bundled DB) | Sessions in memory die with their pod: every scale-in would log people out. This is the main thing the test checks |
| metrics-server in the cluster | The HPA reads CPU from it |
| The `perf.*` accounts (perf-seed.mjs) on the staging engine | The load runner signs in as them |
| `kubectl` with read access to the namespace | The script only reads: it never scales anything itself |
| A readiness probe and a preStop delay on the BFF pods | So the ingress stops sending to a pod before it stops. Check the chart: if requests fail during scale-in, this is the first suspect (see "Expected findings") |

## Running it

```bash
cd backend
LOAD_PASSWORD=<perf.* password> node scripts/load/autoscale-test.mjs https://<staging ingress> \
  --namespace arcus --deployment <release>-arcus-bff --hpa <release>-arcus-bff \
  --base-agents 20 --peak-agents 300 --cohort 30 \
  --base 3m --peak 10m --cool 15m \
  --out ../docs/performance-data/<date>-autoscale
```

| Phase | Load | Expect |
| --- | --- | --- |
| base, 3 min | 20 agents + 8 portal | replicas = min (2) |
| peak, 10 min | 300 agents + 120 portal (Medium tier and a bit) | HPA scales out within ~1–3 min; p95 back under target in the last 3 min |
| cool, 15 min | back to 20 + 8 | after the HPA's 5-minute scale-down window, replicas fall back to min |

All the way through, a **cohort of 30 sessions** signed in at the start calls
`/api/auth/me` and a list every 10 s. Its calls land on old and new pods
alike, and on pods being removed.

## Pass criteria (the script prints PASS / FAIL for each)

| Check | Pass |
| --- | --- |
| Scaled out | replicas above min within 5 min of the peak starting |
| Recovered | cohort read p95 in the last 3 min of the peak ≤ 500 ms |
| Scaled in | replicas back to min at the end |
| Sessions kept | 0 cohort calls answered 401 |
| No dropped requests | cohort 5xx or connection resets < 0.1 % |

Output: `autoscale.md` (the checks), `autoscale.json` (replicas every 10 s,
every cohort call), and the three phases' load-test reports.

## Also worth a run on the same cluster

- **Engine scale-out** (values-ha: 2–4 engine pods on ReadWriteMany): same
  script with `--deployment <release>-arcus-engine --hpa <release>-arcus-engine`.
- **Event storm during the peak**: `scripts/load/events-load.mjs --bff <ingress>`
  alongside, to check the queue keeps agents unaffected with several pods
  (the worker runs on one pod only: `EVENTS_WORKER=off` on the others).
- **Pod kill**: `kubectl delete pod` one BFF pod during the peak; the cohort
  must see no 401 and at most a few retried errors.

## Expected findings (from reading the chart, to be confirmed)

- The licensing timers run in every BFF pod (noted in the chart's hand-over);
  harmless for this test.
- The worker is capped at one pod; scaling the BFF does not scale the event
  worker. Its throughput is the background lane's (docs/performance-events.md).
- If 502s show up during scale-in, add a `preStop: sleep 10` and make sure
  `terminationGracePeriodSeconds` covers the slowest call (exports: 30–60 s).
