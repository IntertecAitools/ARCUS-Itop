# TM-03: System of record (iTop) and its background jobs

**Owner:** Backend lead · **Scope:** `docker/itop-prod/`,
`itop-extensions/`, `backend/src/itop/` · **Last reviewed:** 2026-12-04
(initial draft, `0e494ffe`)

## What it is

iTop 3.4 (Apache + PHP 8.4) with our extensions compiled in, storing every
ticket, CI, contact, contract and attachment in MySQL. `itop-cron` runs its
background jobs (SLA stopwatches, escalations, queued mail, approval
timeouts). Nobody signs in to it: it is reachable only from the BFF on the
internal `itop` network. Customer-facing documents call it "the
service-management engine".

**Entry points:** `webservices/rest.php`, `export-v2.php`, `import.php`
(Apache answers only these); the emergency console overlay
(`docker/docker-compose.prod.itop-admin.yml`), off by default.
**Assets:** all customer records; `config-itop.php` (database password,
encryption key); the service account.

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Someone signs in to the engine directly, bypassing the BFF's MFA, tenancy and licence | No published port; `itop` network is `internal: true`; Apache answers only the three endpoints; console only via the emergency overlay with a logged procedure | `docker/docker-compose.prod.yml`, `docker/itop-prod/`, `docs/deployment.md` "Emergency access" |
| S | Service account misuse | Used only for documented lookups and jobs; strong generated password; own profile "REST Services User"; rotation procedure | `docs/deployment.md` "The iTop service account" |
| T | Known vulnerabilities in the engine or PHP | Pinned versions; image scans with release gate; PAT-03 patch targets; upstream advisories watched | `security/scan-image.sh`, PAT-03 |
| T | Our extensions change data model or rights unsafely | Extensions in the repository, reviewed like code; upgrade XML per extension; lifecycle-rights e2e | `itop-extensions/`, `scripts/e2e-lifecycle-rights.mjs` |
| R | Changes without an author | Calls run as the person, so the engine's change history names the real user | `backend/src/itop/client.ts` |
| I | Attachments or records read through engine endpoints | Endpoints reachable only by the BFF; the BFF applies tenant scope before calling | TM-02 |
| I | `config-itop.php` disclosure | Lives in a volume, not the image; backups holding it are 0700 and copied off encrypted (TM-04) | `docker/backup/backup.sh` |
| D | Heavy queries or cron backlog slow everyone | BFF call gate and lanes cap concurrency; slow-query log; DB tuning guide | `backend/src/itop/lanes.ts`, `docs/performance-db-tuning.md` |
| E | A user's profile in the engine grants more than the product intends | Profiles managed through the product's Users screen; the BFF also enforces its own rules (it never relies on the engine alone for tenancy) | TM-02 |

## Open

| # | Item | Owner |
|---|---|---|
| R1 | The emergency console overlay has no automatic expiry; the procedure relies on the operator removing it | Cloud Operations lead |
| R2 | Track the engine vendor's security advisories in a named feed and record checks in the release review | Security lead |
