# PAT-01: Release policy

**Status: DRAFT — needs approval by the Engineering lead and Product (Cloud
Operations lead for §5).**

*Internal; §7 is the customer-facing summary.* Version 0.1, 2026-12-04.
Describes the pipeline as it is built today (`deploy/aws/pipeline/`,
`deploy/aws/buildspec-*.yml`, `security/README.md`), and the rules we add on
top.

---

## 1. Kinds of release

| Kind | Version change (PAT-02) | What it may contain | Cadence |
|---|---|---|---|
| **Feature release** | minor: 1.**4**.0 | New features, improvements, fixes, deprecations announced | Every 4 weeks (target), from `main` |
| **Maintenance release** | patch: 1.4.**2** | Fixes only, no new settings required, no data changes customers must act on | As needed, at most weekly |
| **Hotfix** | patch | One urgent fix: a security issue under PAT-03 Critical/High, or a Severity 1 defect | Within the PAT-03 / SUP-01 targets |
| **Major release** | major: **2**.0.0 | Breaking changes (removed features, API changes, upgrade steps that need customer action) | At most once a year, announced 90 days ahead |

## 2. What every release must pass

All of this already runs in the pipeline unless marked *manual*:

1. Merged to `main` through a pull request with at least one review; CI
   green (backend tests and typecheck, frontend tests and build).
2. Source scan, image scans, SBOMs, image signing (SEC-02/03/04;
   `security/README.md`): a Critical or High vulnerability with a fix stops
   the build.
3. The browser journeys (`npm run e2e`) pass against the mock build; for a
   feature release also `npm run e2e:live` against the local stack
   (*manual*, logged in `docs/testing/TEST_LOG.md`).
4. The AI evaluation (`npm run eval:ai`, AI-09) is run when a release
   changes an AI feature, its prompt, model or settings; scores may not drop
   by more than 5 points against the last recorded baseline without the
   Product owner's sign-off.
5. Release notes and, where needed, upgrade notes written from the PAT-08
   template and reviewed with the pull request that bumps the version.
6. *Manual* approval in CodePipeline by a second person (not the author of
   the last change), after reading the notes.
7. *Manual*, feature releases: the architecture overview
   (`docs/product/03-architecture.md`) is checked against the release and
   its "Last updated" line refreshed, so customer security reviews get a
   current picture (ARC-18).
8. *Manual*, feature releases: the production slow-query log and
   `ops/perf/db-review.sql` are reviewed; findings go in the release notes
   (PRF-12; `docs/performance-db-tuning.md`).
9. *Manual*, feature releases: the security review of the secure
   development policy (SEC-01 §7): threat models touched by the release
   reviewed (`docs/security/threat-models/`), open findings within PAT-03
   targets, SBOM and signatures present; signed by the Security lead and
   recorded in the release notes ("Security review"). Maintenance releases
   and hotfixes do steps 3–5 of SEC-01 §7 only.

## 3. Branches and tags

* `main` is always releasable. Feature work happens on short-lived branches.
* A release is the commit on `main` that bumps the version (both
  `backend/package.json` and `frontend/package.json`) and adds
  `docs/releases/<version>.md`. It is tagged `v<version>` when the pipeline
  approval is given.
* A maintenance release for an older supported minor (PAT-02 §3) is cut from
  a `release/<major>.<minor>` branch created from that minor's tag; the fix
  is merged to `main` first, then cherry-picked.
* Images are tagged with the commit (as today) **and** with the version.

## 4. Change freeze

No feature release in the last 5 business days of a quarter, during a
customer's agreed freeze window (dedicated installations), or during a
declared major incident. Hotfixes are allowed throughout.

## 5. Deployment and rollback

* SaaS: the pipeline deploys to production after the manual approval, inside
  the maintenance window (SAS-08) unless it is a hotfix.
* Before the deploy, the pipeline takes a backup (already in `deploy.sh`).
* Rollback: re-release the previous version's commit ("Release change" on
  its pipeline execution); the images are still in ECR. A release that
  changes the database is released only with a written rollback step in its
  upgrade notes.
* Dedicated installations: the customer (or Intertec Delivery under contract)
  applies the release from the signed images and the upgrade notes; they
  must stay on a supported version (PAT-02).

## 6. Communication

| When | What | Who |
|---|---|---|
| 5 business days before a feature release | Release notes draft to Support and customer success | Product |
| On release | Release notes published to customers; status page entry if there is downtime | Product / Cloud Operations |
| 90 days before a major release or a removal | Deprecation notice | Product |
| On a security hotfix | Security advisory once customers are patched | Security lead |

## 7. Customer-facing summary

> Arcus is updated through regular feature releases about every four weeks,
> with maintenance releases and urgent security fixes in between. Every
> release passes automated tests and security scans and is approved by a
> second engineer before it goes live. SaaS updates are applied in the
> published maintenance window; urgent security fixes may be applied at any
> time. Each release comes with release notes, and with upgrade notes when an
> administrator needs to act. Breaking changes are announced at least 90 days
> ahead.
