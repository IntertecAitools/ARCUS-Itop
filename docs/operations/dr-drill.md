# Disaster-recovery drill: procedure and results template (HA-12)

How to rehearse recovery from the loss of an installation, and how to record it. The design, targets and the failover runbook are in [disaster-recovery.md](disaster-recovery.md); the clean-restore tooling is `deploy/dr/restore-clean.sh`. This page is the drill.

> **State (2026-12-04):** procedure and template written. **No drill has been run yet.**

## When

| Drill | How often | Who |
|---|---|---|
| A. Restore drill: last backup into a clean, isolated environment | quarterly, and after every engine upgrade | operations engineer |
| B. Regional failover to the standby (when a standby exists, disaster-recovery.md section 4) | yearly, in a maintenance window | operations lead + customer contact |
| C. Tabletop: ransomware / total loss ([ransomware-recovery.md](ransomware-recovery.md)) | yearly | operations lead, security, management |

## Procedure A: restore drill

Nothing in production is touched. The restored copy runs isolated (no mail out, no single sign-on callback to production).

1. **Plan** (day before): pick the backup (normally last night's), the target (a scratch namespace / resource group / VM, never production's), and the observer. Open a change ticket marked "drill".
2. **Start the clock** (T0 = the moment you declare "production is lost"). Note it.
3. **Fetch the backup** from the immutable copy (object storage with object lock), not from the production volume. Note the backup's timestamp: RPO = T0 − backup time.
4. **Restore**: `deploy/dr/restore-clean.sh` (single server) or, on Kubernetes: install the chart into a new namespace with `engine.setup.autoUpgrade=false`, mail off (`engine.config.smtp.host=""`, no `SMTP_HOST`), then run the restore job from the chart's `files/restore.sh` against the fetched dump and files.
5. **Verify** (each with a screenshot or command output in the record):
   - sign in as a test agent;
   - the newest ticket before the backup time is present, with its attachments;
   - counts match the backup's manifest (tickets, users, CIs), within what was created after the backup;
   - a ticket can be created and updated;
   - the engine's background job runs (an SLA timer moves);
   - the licence screen shows a valid licence (or the expected standby/evaluation state).
6. **Stop the clock** when every check passes: RTO = that time − T0.
7. **Tear down** the restored copy (it holds real data): delete the namespace / resource group, and record that.
8. **Record** with the template below, in `docs/testing/TEST_LOG.md` (session entry) and in the customer's DR register if they keep one. Anything that failed or slowed the drill becomes a ticket.

## Procedure B: regional failover

Follow disaster-recovery.md section 5 step by step in the window, with the same clock and checks as A (T0 = the decision to fail over), then fail back per that runbook. Users are told in advance (maintenance-windows.md).

## Results template

Copy this block for each drill.

```markdown
### DR drill <A|B|C> — <YYYY-MM-DD>, <installation>

| Field | Value |
|---|---|
| Drill type | A restore / B regional failover / C tabletop |
| Change ticket | |
| Run by / observer | |
| Release (web/bff/engine tags) | |
| Backup used | <location>, taken <timestamp UTC> |
| Target environment | <namespace / RG / VM>, isolated: yes/no |
| T0 (declared loss) | |
| Restore finished | |
| All checks passed | |
| **RPO achieved** (T0 − backup time) | <h:mm>  target: <1 h / 24 h> |
| **RTO achieved** (checks passed − T0) | <h:mm>  target: <4 h> |
| Result | PASS / FAIL |

Checks:

| Check | Result | Evidence |
|---|---|---|
| Sign-in as test agent | | |
| Newest ticket before backup present, with attachments | | |
| Counts match manifest (tickets / users / CIs) | | |
| Create and update a ticket | | |
| Background job runs (SLA timer moves) | | |
| Licence state as expected | | |
| Restored copy torn down | | |

Timeline (UTC): <time — step — note>

Problems found and follow-up tickets:

- 

Runbook changes made after this drill:

- 
```

## Results so far

| Date | Drill | Installation | RPO | RTO | Result |
|---|---|---|---|---|---|
| — | — | — | — | — | no drill run yet |
