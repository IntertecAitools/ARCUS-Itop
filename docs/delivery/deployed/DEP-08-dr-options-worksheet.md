# DEP-08: Disaster recovery options and pricing worksheet (deployed)

**Status: DRAFT — needs approval by the Cloud Operations lead and Finance.**
Prices are placeholders (`TBD`). Recovery targets are design targets until a
drill on a customer-like installation has measured them.

*§1–3 customer-facing once approved (used in the proposal, filled with the
customer). §4 internal.* Version 0.1, 2026-12-04. The design follows
Intertec's own DR design for the SaaS (`docs/operations/disaster-recovery.md`,
HA-11), adapted to a customer's two sites.

---

## 1. What a disaster is, and what is in scope

A disaster is the loss of the production server, its storage or its site
(data centre or cloud region), a ransomware attack, or a change that cannot
be rolled back. A failed upgrade is not a disaster: the upgrade procedure
restores the backup taken just before it (PAT-09 §5).

The service has one database (all records, attachments and settings), a
small set of application files and the application's configuration. All
of it is in the daily backup. The software itself can always be reinstalled
from the release.

**Recovery point (RPO):** how much recent work may be lost. **Recovery time
(RTO):** how long until users can work again, counted from the decision to
recover.

## 2. The options

| | **DR-0: Backup and rebuild** | **DR-1: Cold standby** | **DR-2: Warm standby** | DR-3: Automatic failover |
|---|---|---|---|---|
| What it is | Daily backups kept off-server and immutable (DEP-01 F2–F3). On disaster, a new server is built and the backup restored. | A second server at a second site, software installed and tested, kept stopped or idle. Backups copied to the second site. On disaster, restore the newest backup there and switch DNS. | As DR-1, plus **frequent database copies** (every 15–60 minutes) to the second site, and the standby kept running. On disaster, load the newest copy and switch. | Two sites serving at once, or a load balancer switching automatically. |
| RPO (design) | ≤ 24 hours | ≤ 24 hours, or ≤ 4 hours with backups every 4 hours | ≤ 1 hour (≤ 15 minutes with database replication) | — |
| RTO (design) | 1–2 working days (most of it is building the server) | ≤ 8 hours | ≤ 2 hours | — |
| Second site needed | No (somewhere to build a server) | Yes | Yes | — |
| Standby licence | No | Yes (`standby`) | Yes (`standby`) | — |
| Drill | Restore test (quarterly) | Yearly failover drill | Twice-yearly failover drill | — |
| Available | **Yes, standard** | **Yes** | **On request, needs design work** *[Internal: frequent dumps and replication are not in the release yet; §4.3]* | **Not available** *[the platform runs one application server and one database writer: `docs/operations/disaster-recovery.md` §4.2]* |

Every option needs the customer's backup storage to be **immutable** (object
lock), so a ransomware attack on the production site cannot delete the
backups.

## 3. Worksheet (filled with the customer)

### 3.1 Requirements

| Question | Answer |
|---|---|
| How long can the service desk be down before the business is seriously affected? | `<hours>` → RTO needed |
| How much ticket activity can be re-entered by hand after a disaster? | `<hours of work>` → RPO needed |
| Does a regulator or contract set DR requirements (for example annual DR test, second site in-country)? | |
| Is there a second data centre or cloud region? Distance from the first? Same country? | |
| Network between the sites (bandwidth, latency) | |
| Who decides to invoke DR, and who carries out the steps (customer, Intertec under managed operations, partner)? | |
| Can DNS for the service name be changed within 15 minutes? (TTL of the record) | |
| Will identity (SSO), email and the AI service also be available at the second site? | |

### 3.2 Choice

| | |
|---|---|
| Option chosen | DR-0 / DR-1 / DR-2 |
| Target RPO / RTO agreed | `<RPO>` / `<RTO>` |
| Second site | `<name, location>` |
| Drills per year | `<1 / 2>` |
| Run by | Customer / Intertec (managed operations) / partner |

### 3.3 What the customer provides

| Item | DR-0 | DR-1 | DR-2 |
|---|---|---|---|
| Immutable off-server backup storage | ✓ | ✓ (reachable from the second site) | ✓ |
| Standby VM(s) sized as production (DEP-01 §1) | — | ✓ (may be stopped) | ✓ (running) |
| Network path for backups / database copies to the second site | — | ✓ daily | ✓ continuous |
| DNS change procedure, low TTL | ✓ | ✓ | ✓ |
| Second-site load balancer and certificate for the same host name | — | ✓ | ✓ |

### 3.4 Price summary (per year)

| Line | DR-0 | DR-1 | DR-2 |
|---|---|---|---|
| Standby licence (`ARC-DEP-STBY`) | — | TBD | TBD |
| DR set-up (professional services, one-off) | included in implementation | TBD (about `<4>` days) | TBD (about `<10>` days) |
| DR operations, managed operations add-on (`ARC-MO-DR`, per month × 12) | included | TBD | TBD |
| Additional drill (each, beyond those included) | TBD | TBD | TBD |
| Customer's own infrastructure (second site) | customer's cost | customer's cost | customer's cost |
| **Total Intertec, year 1** | TBD | TBD | TBD |
| **Total Intertec, following years** | TBD | TBD | TBD |

---

## 4. Internal notes (Intertec)

### 4.1 Effort basis for the prices

| Item | DR-1 | DR-2 |
|---|---:|---:|
| Set-up: install standby, copy schedule, runbook, first drill | 4 days | 10 days (includes building the frequent copy or replication) |
| Drill (prepare, run with the customer, report) | 1.5 days each | 2 days each |
| Monthly: check the standby is healthy, copies arrive, licence valid | 2 h | 4 h |

`ARC-MO-DR` monthly = (monthly hours + drills × days × 8 ÷ 12) × the managed
operations hourly rate (DEP-03 §4.2).

### 4.2 How each option uses what exists

* **Restore** is `restore` in the backup container (`docs/deployment.md`,
  "Restore"), or `deploy/dr/restore-clean.sh` where the clean-rebuild steps
  apply. The standby needs the same `prod.env` and engine settings file as
  production, kept in the customer's password vault.
* **Standby licence:** `LICENCE_INSTALLATION_KIND=standby` on the standby;
  the licence counts it in `instances.standby` (LIC-16 §4.5). Check before
  selling that a standby can be promoted to serve users under that licence
  during a disaster without a new activation (*[Licensing: confirm the
  behaviour and the allowed duration]*).
* **Backups every 4 hours (DR-1 option):** the backup container runs at one
  `BACKUP_TIME` a day. More frequent dumps need a scheduled
  `docker compose run --rm backup backup` (cron or systemd timer); keep the
  local retention in step.

### 4.3 What DR-2 needs before it can be sold

1. Hourly (or 15-minute) database-only dumps, or MySQL asynchronous
   replication to the standby's database. Replication is not in the release
   compose file; decide whether we support it (and with the customer's own
   managed MySQL service, it may be the customer's DBAs who run it).
2. A copy of the engine's file volumes (configuration, data) when they
   change; they change on upgrades and some administration actions.
3. A tested promotion procedure: stop replication, start the application
   containers against the promoted database, check the licence, switch DNS.
4. A drill on a customer-like pair of servers to measure the real RPO/RTO.

### 4.4 Risks to state in the proposal

* The RTO assumes the customer's people (DNS, network, load balancer) are
  available during the event. Write their availability into the plan.
* If SSO or email is down at the second site too, users cannot sign in or
  receive mail: the break-glass accounts (DEP-01 E5) still work.
