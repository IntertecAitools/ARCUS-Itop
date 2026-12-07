# Release process: sandboxes first, production two weeks later (PAT-12)

> Readiness item PAT-12. The gate: `deploy/release/release-gate.mjs`,
> its register `deploy/release/register.json`, tested in CI
> (`.github/workflows/ci.yml`, "Release gate"). It adds the sandbox step
> to the release policy ([PAT-01](../policies/PAT-01-release-policy.md));
> release notes follow [PAT-08](../policies/PAT-08-release-and-upgrade-notes.md).

**The rule.** Every release runs on the customer sandboxes for **at least
14 days** before it reaches production. Customers see and test what is
coming on their sandbox tenant, with time to object. The only exception
is an **emergency** release (a security fix inside the PAT-03 patch
targets, or a fix for a P1 incident), recorded with its reason.

## Where the sandboxes are

Customer sandboxes are tenants on the **staging** stack of the
non-production server (`docs/operations/environments.md`, option B;
`deploy/aws/README.md`, "Staging and demo"). Until that server is
approved and running, there are no customer sandboxes and the gate
cannot be met: production releases should be recorded as emergencies,
which makes the gap visible.

## Steps for each release

| When | Who | What |
|---|---|---|
| Day 0 | release owner | Deploy the release's tags to staging (`deploy/aws/README.md`, "Deploying a release to staging or demo"). Record it: `node deploy/release/release-gate.mjs sandbox --tag <APP_TAG>`, commit `register.json` in a PR. |
| Day 0 | release owner | Email sandbox contacts: release notes, what to try, the planned production date (day 14 or later). Post the notes in the status page's "upcoming" list. |
| Day 0–14 | customers, support | Customers test on their sandbox. Problems are raised as incidents against the release. A blocking problem stops the clock: fix, redeploy to staging, record the new tag (its 14 days start again). |
| Day ≥14 | approver | Before approving the pipeline's Approval step, run `node deploy/release/release-gate.mjs check --tag <APP_TAG>`. It must say the release may go. |
| Day ≥14 | release owner | After the deploy: `release-gate.mjs production --tag <APP_TAG>`, commit. |

**Emergency:** `release-gate.mjs production --tag <tag> --emergency "<reason>"`
before approving; commit. The reason appears in `status` and in the
register's history. Emergencies are reviewed monthly.

## Making the pipeline enforce it (not done; changes production)

Today the gate is a check the approver runs; the pipeline does not call
it. To enforce it, `deploy/aws/buildspec-deploy.yml` would run
`node deploy/release/release-gate.mjs check --tag "$APP_TAG"` first and
stop on exit code 1. That changes the production pipeline: it needs
approval, and it should wait until the staging server exists (or every
release would need an emergency reason).

## Why a file in the repository

The register is reviewed in pull requests like code, so every release's
dates and every emergency carry an approver and a history. CI validates
it: a release recorded in production less than 14 days after the
sandboxes, without an emergency reason, fails the build.
