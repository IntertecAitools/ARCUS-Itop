# Engine time zone: UTC for new installs (ARC-16)

> **Status: the install templates changed; existing installs must pin their
> zone before taking this release.** Backend code is unchanged (its built-in
> fallback stays `Europe/Paris`, to match installs made before).

## What changed

iTop stores every date and time as wall-clock time in one zone, its
`timezone` setting in `config-itop.php`, and the BFF converts those values
to exact instants with the same zone (`ITOP_TIMEZONE`). Users always see
times in their own zone; only the stored form depends on this setting.

From this release every shipped install template defaults to **UTC**:

| Template | Before | Now |
|---|---|---|
| `docker/prod.env.example` (`ITOP_TIMEZONE`) | `Europe/Paris` | `UTC` |
| `docker/docker-compose.prod.yml` (`${ITOP_TIMEZONE:-…}` passed to iTop, cron, setup) | `Europe/Paris` | `UTC` |
| `docker/itop-prod/configure.php` (`env('ITOP_TIMEZONE', …)` written into `config-itop.php`) | `Europe/Paris` | `UTC` |
| `deploy/helm/arcus/values.yaml` (`engine.config.timezone`) | `Europe/Paris` | `UTC` |
| `deploy/aws/scripts/init-settings.ps1`, `deploy/azure/scripts/init-settings.ps1` (`ITOP_TIMEZONE`) | the `-TimeZone` argument | new `-EngineTimeZone`, default `UTC`; `-TimeZone` now sets only `TZ` (the backup job's clock) |
| BFF built-in fallback (`backend/src/shared/itop-time.ts`) | `Europe/Paris` | unchanged, on purpose |

Why UTC: no daylight-saving gaps or repeated hours in stored data, one
meaning for every timestamp across tenants in different zones (UAE, KSA,
India, Europe), and exports and reports that compare without conversion.

## Existing installs: pin your zone BEFORE taking this release

`itop-setup` runs on every deploy and re-writes `timezone` in
`config-itop.php` from `ITOP_TIMEZONE`. An install whose settings do not
name a zone used to get `Europe/Paris` from the templates and would now get
`UTC`, while the BFF (whose fallback did not change) keeps reading the
stored times as Paris time: **every stored time would shift by one or two
hours and new records would be written in a different zone than old ones.**

So, before deploying this release on an existing install:

1. Find the zone it runs with: `docker compose … exec itop grep timezone /var/www/html/conf/production/config-itop.php`.
2. Set exactly that zone, explicitly, everywhere `ITOP_TIMEZONE` is read:
   - plain server: `ITOP_TIMEZONE=Europe/Paris` (or the zone found) in `docker/prod.env`;
   - AWS: `deploy/aws/scripts/set-setting.ps1 prod-env ITOP_TIMEZONE -Value Europe/Paris`. Production
     already has it in SSM (init-settings always wrote it); check that it is there;
   - Azure: the same with `deploy/azure/scripts/set-setting.ps1`;
   - Helm: `engine.config.timezone: Europe/Paris` in your values file.
3. Deploy. `itop-setup` writes the same zone back; nothing moves.

Check after the deploy: open a ticket created before the release; its
created time must be unchanged.

## Moving an existing install to UTC (optional, planned)

Only with a maintenance window and a fresh, checked backup
(`deploy/verify-backup.sh`). Risks: a wrong conversion silently shifts
every SLA, deadline and history entry; the hour that repeats when daylight
saving ends cannot be converted unambiguously (values in it are off by an
hour, which is why few installs should bother).

1. Stop `itop`, `itop-cron`, `bff`, `web`; take a backup.
2. Convert every DATETIME column of the engine database from the old zone
   to UTC (`UPDATE … SET col = CONVERT_TZ(col, 'Europe/Paris', '+00:00')`
   for each column listed by `SELECT table_name, column_name FROM
   information_schema.columns WHERE table_schema='itop' AND data_type IN
   ('datetime','timestamp')`). The MySQL time-zone tables must be loaded
   (`mysql_tzinfo_to_sql /usr/share/zoneinfo | mysql -uroot mysql`).
   Rehearse on a restored copy (`deploy/dr/restore-clean.sh`) first and
   compare a sample of tickets before and after.
3. Set `ITOP_TIMEZONE=UTC` in the settings, deploy, check sample tickets.
4. If anything is wrong: restore the backup and set the old zone again.

## Tests

The conversion code is covered by the backend's time tests
(`backend/test/itop-time-paths.test.ts`, owned with the backend); UTC,
Asia/Dubai and Asia/Riyadh cases are tracked there (ARC-16).
