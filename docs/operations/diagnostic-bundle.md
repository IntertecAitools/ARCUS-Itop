# Diagnostic bundle

Readiness **OPS-10**. One command collects what support needs to look into
a problem on a server running the Docker compose stack, with personal data
and secrets masked. Nothing is sent anywhere: the bundle is a file to attach
to the support ticket.

```powershell
sudo arcus-diag
# options: --out DIR (default /tmp)  --since 24h  --lines 5000  --project arcus
```

It prints the path, e.g. `/tmp/arcus-diag-ip-10-0-1-5-20261204T093015Z.tar.gz`,
readable by root only. Installed on the AWS server by each deploy; anywhere
else, run `ops/diag/arcus-diag.sh` from the release folder.

## What is in it

| File | Holds |
|---|---|
| `MANIFEST.txt` | when and where it was collected, the file list, and the masking check's result |
| `system.txt` | time, kernel, uptime and load, disks, memory, Docker and Compose versions |
| `containers.txt` | every container of the stack: image, status, how long running; CPU and memory use |
| `containers/<service>.txt` | image, state, health, restarts, mounts (paths only), the last health checks, and its **settings: names only**, with values for an allow-list of harmless ones (log level, time zone, feature switches) |
| `logs/<service>.log` | one per compose service: the last `--since` (24 h) of each container's log, at most `--lines` lines, masked |
| `health.txt` | the web check, the BFF's liveness and its check of the system of record, the last hour of API traffic figures |
| `engine-error-log.txt` | the system of record's own error log (last lines), masked |
| `database.txt` | MySQL status (connections, slow queries) and the largest tables' sizes: no rows |
| `deploy.txt` | the release running and when it was deployed, the monitoring settings, the scheduled jobs, the newest backups by name |

## What is masked

Every file goes through `ops/diag/arcus-mask.sh` before it is written:

| Found | Becomes |
|---|---|
| passwords, secrets, tokens, keys, credentials (as `NAME=value`, `NAME: value`, `"name": "value"`, and inline `password=...`) | `<masked>` |
| `Authorization`, `Cookie`, `Set-Cookie` values | `<masked>` |
| JSON web tokens, PEM private keys | `<jwt>`, `<masked private key>` |
| logins, emails, names, phone numbers, callers, contacts, subjects in JSON logs and syslog lines | `<masked>` |
| any other email address | `<email>` |
| IPv4 addresses | the first two numbers kept, `203.0.x.x` |
| IPv6 addresses | `<ipv6>` |
| international phone numbers | `<phone>` |

Settings are allow-listed rather than masked: a setting added later is
shown by name only until it is added to the list in `arcus-diag.sh`.

After collecting, the script searches the bundle for anything still shaped
like an email address or a `password=`/`secret=`/`token=` assignment. If it
finds any, `MANIFEST.txt` lists the file and line (not the text) and the
command warns: look at those lines before sending the bundle.

**Masking is a safety net, not a guarantee.** Free text in a log line
(a ticket title someone typed into an error, a name in a message) can still
appear. Whoever sends the bundle outside the company reads it first.

## Limits

- Collects from the bundled database only (an external MySQL: `database.txt`
  says so).
- Needs root (Docker access and `/opt/arcus`).
- Masking uses GNU sed (standard on the servers); on a Mac, install `gsed`.

Tests: `ops/diag/test.sh` (stubbed Docker; checks each masking rule and that
no seeded secret or personal value is left anywhere in a bundle).
