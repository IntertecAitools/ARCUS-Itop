# Arcus Service Desk — Disaster recovery runbook for deployed installations

**Readiness item:** DOC-05 · **Version:** 0.1 draft, 2026-12-04 · **Status:
DRAFT — needs approval by the Intertec Cloud Operations lead and Delivery
lead.** **Not yet walked through:** the local restore test of 2026-12-04 stopped while building the images (§8); the walk-through is still to do.

*Customer-facing.* For the customer's (or Intertec managed operations')
on-call engineers who must bring Arcus Service Desk back after losing the
production server or its data. It covers the two recovery options most
customers choose in the DR options worksheet (DEP-08):

- **DR-0 — Backup and rebuild:** build a new server and restore the newest
  backup.
- **DR-1 — Cold standby:** restore the newest backup on a standby server
  that is already installed at a second site, then switch users to it.

Print this runbook, keep it with the sealed settings, and practise it every
quarter (§7). The steps are the same as Intertec's own scripted clean-server
restore, written out so they can be followed by hand on any Linux server.

---

## 1. Before a disaster: what must already be true

| # | Item | Why |
|---|---|---|
| P1 | Daily backups are copied **off the production server** to storage it cannot delete (immutable or write-once if available) — see the hardening guide (SEC-22 §5) | A backup on the lost server cannot be restored |
| P2 | A sealed copy of the two **settings files** (`docker/*.env` in the installation folder) is in your vault, updated on every settings change | The backup holds the records; the settings files hold the passwords and secrets needed to open them |
| P3 | The **release bundle** (or access to the signed images) for the version you run is available outside the production server, plus the image-signing public key | You must restore onto the same version that made the backup |
| P4 | DNS for the service address has a short TTL (300 s) and you know who can change it; or your load balancer can be re-pointed | To move users to the new server |
| P5 | The TLS certificate and key for the service address are in your vault | The new server's proxy needs them |
| P6 | DR-1 only: the standby server is installed (DEP-01 checklist), patched, and stopped or idle; backups are copied to its site | |
| P7 | Named people: recovery lead, Linux administrator, DNS/network contact, Intertec support contact; their phone numbers in this printout | |

## 2. Decide

| Situation | Action |
|---|---|
| The application is down but the server and its disks are fine | Not a disaster: restart (`docker compose … up -d`), check health, call Intertec support |
| Data was damaged or deleted by mistake, server fine | Restore the last good backup onto the **same** server (§5 from step R1, skip §3–§4) after agreeing the data loss with the service owner |
| Server, disks or site lost; or ransomware on the server | **DR-0** (§3) or **DR-1** (§4). For ransomware, never restore onto the infected server, and pick a backup from before the infection |

Declare the disaster in your incident process; notify Intertec support
(Severity 1). Record the time of the decision: it is the start of the
recovery time (RTO).

## 3. DR-0: build a new server

1. **Server:** a VM sized as the production one (DEP-01 §1), supported
   Linux, patched; disks encrypted (SEC-22 §5).
2. **Docker:** Docker Engine and Compose 2.24 or later
   (`docker compose version`).
3. **Folders:** `sudo mkdir -p /opt/arcus /opt/arcus/backups && sudo chmod 700 /opt/arcus/backups`.
4. **Release:** unpack the release bundle of the **same version** as the
   backup into `/opt/arcus` (so `/opt/arcus/docker/docker-compose.prod.yml`
   exists). If you pull signed images instead, verify them first
   (`cosign verify`).
5. **Settings:** copy the two sealed settings files into `/opt/arcus/docker/`,
   owned by root, mode `0600`.
6. Continue with §5.

## 4. DR-1: activate the standby

1. Confirm the production server is really unavailable (and stays off: two
   servers sending email and running jobs on the same data must not happen).
2. On the standby: check the installed version matches the backup's version
   (upgrade or downgrade the standby first if not); settings files present.
3. Continue with §5.

## 5. Restore

All commands run in `/opt/arcus` as root. `dc` below stands for:

```bash
dc() { docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env "$@"; }
```

(the application settings file is the one named in your installation notes;
`prod.env` by default.)

**R1. Choose the backup.** The newest complete backup from before the
incident. Each backup is a folder named by its UTC time, for example
`20261203T020000Z`, holding three files: the records database dump, the
sessions database dump and the engine files archive.

**R2. Copy it into the backup folder** (`/opt/arcus/backups/<stamp>/`)
from your off-server copy.

**R3. Check it before starting anything** (a damaged backup found now saves
an hour later):

```bash
B=/opt/arcus/backups/20261203T020000Z
ls -l "$B"                                   # three files, none empty
for f in "$B"/*.gz; do gzip -t "$f" && echo "ok $f"; done
tar -tzf "$B"/*files*.tar.gz > /dev/null && echo "ok files archive"
for f in "$B"/*.sql.gz; do gunzip -c "$f" | tail -c 200 | grep -q "Dump completed" && echo "complete $f"; done
```

If any check fails, take the previous backup.

**R4. Start the database alone** and wait until it is healthy:

```bash
dc up -d db
dc ps db            # repeat until STATUS shows (healthy), up to 5 minutes on first start
```

(With your own MySQL instead of the bundled one, check it is reachable and
the two databases exist.)

**R5. Restore** (drops and reloads both databases, replaces the engine
files):

```bash
# stop everything except the database (on a fresh server nothing else is running yet)
dc stop $(dc config --services | grep -vx -e db -e backup)
dc run --rm backup restore 20261203T020000Z
```

The output ends with `done`. Note the time.

**R6. Start everything and wait for health:**

```bash
dc up -d
dc ps               # every service (healthy) within about 5 minutes
curl -fsS http://127.0.0.1:8088/healthz && echo web-ok
```

`web` turns healthy only when the application has signed in to the
restored records; if `web` stays unhealthy while the others are healthy,
the settings files do not match the backup (wrong service-account
password): see §6.

**R7. Switch users to the server.** Put the TLS certificate on the proxy
(SEC-22 §4), then point DNS (or the load balancer) at the new server. Wait
for the TTL.

**R8. Check (with the service owner):**

- [ ] Sign in as an administrator (break-glass account if single sign-on is
      not yet reachable from the new server).
- [ ] Open the newest tickets: the last ones before the backup time are
      there. Note the last ticket reference and time: this is the data
      restored to (RPO).
- [ ] Raise a test ticket in the portal; check the notification email
      arrives.
- [ ] Email to ticket (if used): send a test email to the support mailbox.
- [ ] Single sign-on works for a normal user.
- [ ] The next scheduled backup runs (next morning), and its off-server copy
      arrives.

**R9. Tell users** which period of work was lost (between the backup time
and the incident) and must be re-entered.

**R10. Record** the times in §8's table and raise a problem record for the
root cause.

## 6. If something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| `restore` says the backup is missing and lists others | Folder name or location wrong | Check `/opt/arcus/backups/<stamp>/` |
| Restore stops with a MySQL error | Damaged dump, or not enough disk | Check disk space (`df -h`); take the previous backup |
| `web` unhealthy, application healthy | Settings files do not belong to this backup (service-account password, database passwords) | Use the sealed settings copy from the same period as the backup; call Intertec support |
| Everyone must sign in again | The sessions dump was absent or the session secret differs | Expected after a disaster; nothing to fix |
| Emails not sent | Mail relay does not accept the new server's address | Allow the new server's IP on the relay |
| Licence warning after restore | The licence is bound to the old installation | Intertec support re-issues or re-binds the licence (same day) |

## 7. Practise every quarter

Run §5 on a test server (or the DR-1 standby, kept stopped afterwards) from
the newest off-server backup, with a different port and without switching
DNS. Record the results in §8. A practice that fails is a finding to fix
before the next real disaster. Intertec's scripted clean-server restore
(available to managed-operations customers) runs the same steps
unattended, times each one and prints the data age (RPO) and restore time
(RTO); it can also take backups from S3-compatible object storage.

## 8. Record of tests

| Date | Who | Where | Backup used | Backup age at start (RPO) | Start → healthy (RTO part) | Checks R8 | Result / findings |
|---|---|---|---|---|---|---|---|
| 2026-12-04 | Intertec engineering | Local workstation, separate compose project and port | — | — | — | — | **Not completed**: the image build failed on an overloaded workstation (`failed to fetch metadata: exit status 0xc0000142`) and the workstation disk then filled; no restore was run. Repeat on a clean test server (TEST_LOG 2026-12-04) |
| | | First customer installation | | | | | **[pending: Delivery, at go-live]** |

## Review

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First draft from the clean-server restore procedure | **[pending: Cloud Operations lead, Delivery lead]** |
