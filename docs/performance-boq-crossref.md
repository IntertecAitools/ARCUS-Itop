# PRF-11: Sizing tiers — BOQ cross-reference

**Status: DRAFT.** Version 0.1, 2026-12-04. *Internal (Pre-sales, Delivery,
Performance).* Ties each sizing tier to the line items a bill of quantities
(BOQ) "Deployed" tab must carry, and to the evidence behind each number, so
a quote, the infrastructure readiness checklist (DEP-01) and the performance
targets never disagree.

**[OWNER: Pre-sales — the BOQ workbook's "Deployed" tab is not in this
repository. Fill the "BOQ line" column with that tab's line references, or
copy this table into it, and record the BOQ version here.]** BOQ version
checked: *none yet*.

## Sources

| Ref | Document |
|---|---|
| PT | [performance-targets.md](performance-targets.md), "Size tiers" |
| DEP | [DEP-01 infrastructure readiness](delivery/deployed/DEP-01-02-infrastructure-readiness.md), §1 |
| LT | [performance-load-test.md](performance-load-test.md) and `docs/performance-data/` |
| DB | [performance-db-tuning.md](performance-db-tuning.md) |
| HA | [deployment/ha-install-runbook.md](deployment/ha-install-runbook.md) |

## Cross-reference

| BOQ line | Item | Small (≤ 50 agents) | Medium (≤ 250) | Large (≤ 1,000) | Source | Evidence status |
|---|---|---|---|---|---|---|
| | Named agents (capacity) | 50 | 250 | 1,000 | PT, DEP | Small load-tested against a model of the engine; Medium/Large extrapolated |
| | Portal users | 2,000 | 10,000 | 50,000 | PT, DEP | Extrapolated |
| | Tickets a year | 50,000 | 250,000 | 1,000,000 | PT, DEP | Data-volume test at 50,000 tickets / 10,000 CIs |
| | Production application server(s) | 1 VM 4 vCPU / 8 GB | 1 VM 8 vCPU / 16 GB, **or** app 4 vCPU / 8 GB + DB VM | App 8 vCPU / 16 GB ×1 (DEP) — **PT says 2 × 8 vCPU behind a load balancer** | PT, DEP | **Conflict to resolve** (below) |
| | Database server | (same VM) | (same VM) or 4 vCPU / 16 GB / 300 GB SSD | 8 vCPU / 32 GB / 1 TB SSD, or managed MySQL 8.4 | DEP, DB | Estimate |
| | Production disk (SSD) | 150 GB | 300 GB | App 100 GB + DB 1 TB | DEP | Estimate: database + attachments + 14 days of local backups |
| | MySQL buffer pool setting | 1 GB from ~50,000 tickets | 4 GB (estimate) | 16–20 GB (estimate) | DB | Small measured; others to measure |
| | Non-production server | 1 VM as Small | 1 VM as Small | 1 VM as Small (performance testing: as production) | DEP | Policy |
| | Backup storage off-server | ≥ 30 × daily backup size (start 200 GB) | start 500 GB | start 2 TB | DEP F, SEC-22 §5 | Estimate; size from first month |
| | Load balancer / TLS proxy | Customer's, 1 VIP | Customer's, 1 VIP | Customer's, 1 VIP (2 back-ends only once HA is supported) | DEP C3, HA | — |
| | DR standby (DR-1) | Optional: 1 VM as production | Optional: as production | Recommended: as production | DEP-08 | — |
| | On-premises AI server (optional) | GPU per DEP-10 | GPU per DEP-10 | GPU per DEP-10 | DEP-10 | From public specifications |
| | Licences: named agents, CI packs, AI packs | per order | per order | per order | LEG-04 | Generated from `editions.ts` |

## Open points

1. **Large tier application layout.** `performance-targets.md` sizes Large
   with two application servers behind a load balancer; DEP-01 sizes it with
   one, because running two application servers is not supported yet. Until
   HA is supported and tested, quote DEP-01's layout (one 8 vCPU / 16 GB
   application server) and do not sell Large without the performance
   owner's sign-off. **[OWNER: Performance lead — align the two documents.]**
2. **Medium and Large are not measured.** The readiness item needs a load
   test of Medium and Large on a staging environment sized as above. That
   needs cloud resources (cost) and is **not done**: it needs approval
   before any environment is created. Once run, replace "Extrapolated" and
   "Estimate" above with the results and the run's folder in
   `docs/performance-data/`.
3. **BOQ line references** (Pre-sales, above).
