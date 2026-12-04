# CMP-10: Continuous control evidence

**Status: DRAFT — tooling built and tested; the schedule and owners need
approval by the Security lead.** Version 0.1, 2026-12-04. *Internal.*

Auditors and regulated customers (CMP-03 M6, DESC ISR domain 12, CBUAE
ongoing oversight) ask for proof that controls keep working, not a one-off
description. This gathers that proof from what the code, CI and the service
already produce, into one dated folder with a checksum for every file.

## The collector

```
node security/evidence/collect-evidence.mjs [--out evidence] [--date YYYY-MM-DD] [--days 31]
        [--reports security-reports] [--ci] [--bff URL] [--aws]
```

No dependencies beyond Node 24. Every call it makes is a read. The output
folder `evidence/<date>/` is ignored by Git. Each part either succeeds or is
listed under **Not collected** with the reason, so a pack never looks more
complete than it is.

| Part | Needs | Source |
|---|---|---|
| Repository state | nothing | `git` |
| Policy register | nothing | status and version lines of `docs/policies`, `docs/operations`, `docs/compliance`, `docs/security` |
| Patch status | nothing | base images pinned in the Dockerfiles, compose file, buildspec and CI; scanner versions (`security/versions.env`); accepted findings with expiry (`security/trivyignore.yaml`), expired ones flagged |
| Scan results | `--reports` (a local `security-reports/`), or `--ci` | `security/scan-source.sh`, `scan-image.sh`; with `--ci`, the `security-reports` and `image-reports` artifacts of the newest finished CI run on main (GitHub CLI) |
| CI history | `--ci` | `gh run list` for `ci.yml` on main: the last 30 runs and their result |
| Access review | `--bff URL` and `EVIDENCE_SESSION` | `GET /api/admin/users` and `GET /api/admin/sign-in-audit` on the running service |
| Backup report | `--aws`, `BACKUP_BUCKET`, AWS credentials | `aws s3 ls s3://<bucket>/daily/`: one row per day, missing days flagged |
| Test history | nothing | session headings of `docs/testing/TEST_LOG.md` |

### What the pack contains, and what each file supports

<!-- matrix:EVIDENCE start -->
| File in the pack | What | Collected when | Supports |
|---|---|---|---|
| repo.json | Commit, branch and time of the collection | always | M5, ISR D11 |
| policies/policy-register.csv | Every policy and procedure draft with its status line and version | always | M1, M5, ISR D1, ADHICS Gov |
| scans/scan-summary.json | Counts by severity from the secrets, dependency, IaC and static-analysis scans (and image scans when present) | --reports or --ci | T3, T7, ISR D6, ADHICS OM, PAT-03 |
| scans/raw/ | The scanners' own JSON reports, copied unchanged | --reports or --ci | T3, T7 |
| patch/patch-status.csv | Pinned base images, scanner versions, accepted risks with expiry (expired ones flagged) | always | T3, T7, PAT-03 |
| access-review/users.csv | Every account: profiles, status, last sign-in, flags; reviewer columns to fill | --bff (operator, admin session) | T5, ISR D5, ADHICS AC |
| access-review/sign-in-audit.csv | Sign-in audit entries for the period | --bff | T5, T8 |
| backups/backup-report.csv | Backup folders per day in S3 for the period, gaps flagged | --aws (operator, read-only) | T3, T9, ISR D7, CBUAE BCP |
| ci/ci-runs.csv | Last CI runs on main with result | --ci | T7, M6 |
| tests/test-sessions.csv | Test sessions recorded in docs/testing/TEST_LOG.md | always | T7, M6 |
| INDEX.md / manifest.json | What was and was not collected, and the SHA-256 of every file | always | integrity of the pack |
<!-- matrix:EVIDENCE end -->

## Schedule and owners

| When | What | Who | How |
|---|---|---|---|
| Monthly, 1st, automatic | Scans, policy register, patch status, CI and test history | GitHub Actions | `.github/workflows/evidence.yml` (also runnable by hand: Actions → Evidence → Run workflow). The pack is the run's `evidence-<date>` artifact |
| Monthly, first working day | Backup report | Cloud Ops lead | from a machine with read access to the backups bucket: `BACKUP_BUCKET=... node security/evidence/collect-evidence.mjs --aws` |
| Quarterly (Jan, Apr, Jul, Oct) | Access review | Security lead, with each customer tenant's administrator for its own users | see below |
| Monthly | Review the pack in the operations review; open a ticket for every flagged item | Security lead | |
| Monthly | Move the pack to the evidence archive | Security lead | GitHub deletes artifacts after 90 days, so they are not the archive. **The archive location is not decided** (for example a versioned S3 bucket with Object Lock, kept 3 years). Creating it costs money and changes AWS: needs approval |

### The access review, step by step

1. An administrator signs in to the service and copies the value of the
   `intertec_sid` cookie (browser developer tools). The collector never
   asks for a password and works with SSO and MFA.
2. `EVIDENCE_SESSION=<value> BREAK_GLASS_LOGINS=<logins> node security/evidence/collect-evidence.mjs --bff https://<service> --days 92`
3. Sign out afterwards (ends that session).
4. Open `access-review/users.csv`. For each row, the reviewer fills
   **reviewer**, **decision** (keep / change / remove) and **done on**.
   Flagged rows come first in importance: `privileged`, `break-glass`,
   `dormant > 90 days`, `no sign-in in audit period`, `no email`.
5. Carry out the changes in the admin screens; keep the completed CSV in
   the pack. The review is complete when every row has a decision.

On a multi-tenant installation the platform administrator sees every
account; split the CSV by organisation for tenant administrators if they
review their own users.

## Tested

* Unit tests: `node --test security/evidence/lib.test.mjs` (report parsing,
  CSV formula defusing, accepted-risk expiry, access-review flags, backup
  gaps, policy status lines, options).
* A real run with `--ci` on 2026-12-04: downloaded the reports of CI run
  47273664543 on main; 7 reports summarised (no blocking findings; 182
  critical/high with no fix yet, all in the engine image's OS packages, to
  track under PAT-03); 29 policy documents, 26 still draft.
* Access review against a stand-in service (205 accounts, 1,201 audit
  entries, to test paging); a wrong session is reported as not collected.
* **Not tested**: `--bff` against the real service; `--aws` (not run against
  the production bucket; the day logic is unit-tested); the workflow itself
  (runs after merge, or by hand from the Actions tab).
