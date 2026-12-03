# Testing and quality assurance

**Audience:** engineers and testers (sections 1–13); managers and customers (At a glance) · **Last updated:** 2026-12-03 · **Based on commit** 711c578a

## At a glance

- **Every change is tested automatically before anyone can release it.** About 1,000 backend tests, about 340 frontend tests and around 40 browser journeys run on every pull request in GitHub, and again in the release pipeline before the approval step.
- **Five layers, from fast to realistic.** Small unit tests check single rules in seconds; browser journeys click through the real screens; live scripts drive a real iTop with real email; security scans look for leaked secrets and vulnerable libraries; and a person approves each production release.
- **The parts that need a real iTop are tested on an engineer's machine**, not in CI: a local iTop in Docker with a test mailbox. 19 live scripts cover each major feature end to end (problems, changes, approvals, SLAs, multi-customer isolation, licensing, sign-in with MFA and single sign-on) and clean up after themselves.
- **Security is checked on every change:** secrets in the code history, known-vulnerable libraries, risky infrastructure settings and static code analysis, plus a vulnerability scan of each container image. A critical or high finding blocks the release until it is fixed or formally accepted with a reason and an expiry date.
- **Every test run is written down** in `docs/testing/TEST_LOG.md`: an automatic line per run, and a short dated report per working session listing what ran, the bugs found and the commit that fixed each.
- **Known gaps are stated, not hidden:** for example, email to ticket has not yet been tried against a real Microsoft 365 mailbox, and load beyond the 50,000-ticket data-volume check has not been tested (section 11).

| Layer | Status |
|---|---|
| Backend unit tests (node:test), in CI and in the pipeline | ✅ Built |
| Frontend unit and component tests (Vitest), in CI and in the pipeline | ✅ Built |
| Browser journeys against the mock API (Playwright), in CI | ✅ Built |
| Browser journeys against the live stack | ✅ Built, run locally (not in CI) |
| Live scripts per feature against a real iTop | ✅ Built, run locally (not in CI) |
| Security scans (source, images, SBOMs) in CI and in the pipeline | ✅ Built |
| Image signing check | 🟡 Partly built: tested in CI with a test key; off in production until switched on |
| Live tests in CI (an iTop inside CI) | ❌ Not built |

## Contents

1. [Test strategy](#1-test-strategy)
2. [Backend unit tests](#2-backend-unit-tests-nodetest)
3. [Frontend unit tests](#3-frontend-unit-tests-vitest)
4. [Browser journeys](#4-browser-journeys-playwright)
5. [Live checks against a real iTop](#5-live-checks-against-a-real-itop)
6. [Continuous integration and the release pipeline](#6-continuous-integration-and-the-release-pipeline)
7. [Security scanning](#7-security-scanning)
8. [Performance and accessibility](#8-performance-and-accessibility)
9. [Current test counts](#9-current-test-counts)
10. [How test runs are documented](#10-how-test-runs-are-documented)
11. [What is not covered](#11-what-is-not-covered)
12. [Release QA checklist](#12-release-qa-checklist)
13. [Reporting a bug](#13-reporting-a-bug)
14. [Related documents](#related-documents)

---

## 1. Test strategy

```text
                         ▲  slower, fewer, more realistic
                        ╱ ╲
                       ╱   ╲        Release approval (a person, in CodePipeline)
                      ╱─────╲
                     ╱       ╲      Live checks: smoke, api:check, 19 e2e scripts,
                    ╱         ╲     Playwright live journeys  (real iTop + Mailpit, local)
                   ╱───────────╲
                  ╱             ╲   Browser journeys, mock API  (Playwright, CI)
                 ╱───────────────╲
                ╱                 ╲ Frontend unit + component tests  (Vitest, CI)
               ╱───────────────────╲
              ╱                     ╲ Backend unit tests  (node:test, CI, no network)
             ╱───────────────────────╲
                                        faster, many, isolated  ▼
      Beside every layer: security scans of the code and the images (CI and pipeline)
```

The principle: **test each rule where it is cheapest to test it, and prove the wiring once with the real thing.** Business rules live in the BFF, so most tests are backend unit tests that stub iTop. Screens are tested in jsdom with Vitest. The mock-API browser journeys prove the main user paths in a real browser on every pull request. Anything that depends on iTop's real behaviour (its REST quirks, its data model, its cron, its email) is proven by the live scripts against a local iTop before a feature is merged.

```mermaid
flowchart LR
  subgraph Dev["Engineer's machine"]
    U1[Unit tests] --> L1["Live scripts<br/>smoke · api:check · e2e:*"]
    L1 --> P1["Playwright live"]
  end
  subgraph CI["GitHub CI (every PR, every push to main)"]
    U2["Backend + frontend<br/>typecheck · tests · build"]
    E2["Playwright mock"]
    S2["Security scans<br/>source · images · SBOMs"]
    G2["Signing test<br/>Deployment files"]
  end
  subgraph Pipe["AWS CodePipeline (merge to main)"]
    S3["Source scans"] --> U3["Typecheck + unit tests"] --> I3["Image scans"] --> A3{"Approval"}
  end
  Dev -- pull request --> CI
  CI -- merge --> Pipe
```

---

## 2. Backend unit tests (node:test)

| | |
|---|---|
| Where | `backend/test/*.test.ts` (65 files) |
| Runner | Node's built-in test runner with `tsx` (`node --import tsx --test "test/**/*.test.ts"`) |
| Needs | nothing: no iTop, no database, no network |
| Run | `npm test` in `backend/` |

```bash
cd backend
```

```bash
npm test
```

One file at a time:

```bash
node --import tsx --test test/business-hours.test.ts
```

**What they cover.** The iTop client and its error mapping (iTop answers HTTP 200 with an error code; the BFF turns it into a real status), OQL building and escaping (injection tests), the schema loader and its corrections, every module's service rules (incidents, requests, problems, changes, approvals, SLAs and business hours, dispatch, auto-close, mail intake, request forms, ticket handling), the routes through Fastify's in-process `inject` (validation, status codes, the sign-in guard, origin checks, rate limits, security headers), multi-customer scoping (`tenancy.test.ts`: another customer's record is never found, even by a guessed id), MFA, single sign-on and break-glass, licensing states, gating, limits, activation and revocation, and import and export.

Two tests guard the data model: `schema-extensions.test.ts` fails when the BFF's schema still lists a field that one of our iTop extensions deletes (a real production bug, fixed in fd98a296), and the schema loader reports its own diagnostics.

`npm run typecheck` (`tsc --noEmit` over sources, tests and scripts) and `npm run build` run beside the tests in CI.

---

## 3. Frontend unit tests (Vitest)

| | |
|---|---|
| Where | beside the code: `frontend/src/**/*.test.ts(x)` (64 files) |
| Runner | Vitest 2 with React Testing Library, in jsdom (`frontend/vite.config.ts`, `test` section) |
| Needs | nothing |
| Run | `npm test` in `frontend/` (`vitest run`); `npm run test:watch` while developing |

```bash
cd frontend
```

```bash
npm test
```

**What they cover.** Shared components (tables, pagers, pickers, charts' colour rules), the module registry (`config/modules.test.ts`: every registered module has a route and a nav entry), environment handling (`config/env.test.ts`), the API client and error messages, and page-level component tests that render real screens against the MSW mock handlers (for example business hours, assignment rules, change governance, problem analysis).

The default test timeout is 20 seconds (`testTimeout` in `vite.config.ts`) because component tests that render whole screens can exceed Vitest's 5-second default on a busy machine. A test that passes alone but times out in a full run on a loaded machine is a known pattern in the log (section 10), not a product bug; rerun it alone before investigating.

---

## 4. Browser journeys (Playwright)

| | |
|---|---|
| Where | `frontend/tests/journeys/*.spec.ts` (13 files); support code in `frontend/tests/journeys/support/` |
| Browser | Chromium, Playwright 1.63 (pinned exactly) |
| Mock run | `npm run e2e` (what CI runs) |
| Live run | `npm run e2e:live` |
| Reports | `playwright-report/<target>/`, traces of failed tests in `test-results/<target>/` |

### 4.1 Mock target (CI)

```bash
npm run e2e
```

Playwright builds the app with `VITE_API_MODE=mock` into `dist-e2e/` and serves it on :5674. Every API call is answered by the MSW handlers in `frontend/src/mocks/`. The build points the API at a port nothing listens on, so **a test fails if the page makes a call the mocks do not answer**, or throws. Each test starts signed out with seeded mock data; any login works, and a login starting with `portal` is an end user. Two workers, retries only in CI. When a journey needs data the mocks do not serve, extend the handlers rather than stubbing in the spec.

Locally Playwright reuses a server already on :5674; after changing app code, stop it or let Playwright start its own.

### 4.2 Live target (local)

Needs the local iTop and Mailpit ([08-setup.md](08-setup.md), section 3) and a BFF of its own on ports no other session uses:

```bash
PORT=4600 CORS_ORIGINS=http://localhost:5673 APP_BASE_URL=http://localhost:5673 MFA_REQUIRED=off npm run dev
```

(in `backend/`), then in `frontend/`:

```bash
npm run e2e:live
```

Playwright starts the frontend on :5673 itself. A global setup checks the BFF, iTop and Mailpit, signs in as the staff account (`E2E_STAFF_LOGIN` / `E2E_STAFF_PASSWORD`, by default the administrator of the local unattended install) and keeps a portal account (`E2E_PORTAL_LOGIN`, default `e2e.portal`) with a new random password on every run. Other ports: `E2E_BFF_URL`, `E2E_FRONTEND_URL`, `E2E_MAILPIT_URL`. Live tests run one at a time (they share one iTop), with longer timeouts (4 minutes per test). Each live run leaves its tickets in iTop, titled with the run's stamp, and deletes the notification rule it creates.

### 4.3 The journeys

Specs tagged `@mock` run only against the mocks, `@live` only live; untagged ones run in both.

| Spec | Journey | Target |
|---|---|---|
| `staff.spec.ts` | sign in returns to the page asked for; My Assignments → open an incident → resolve it | mixed |
| `records.spec.ts` | records → a class → advanced search → open a record | both |
| `portal.spec.ts` | end user signs in → raises a request → finds it → comments | both |
| `forgot-password.spec.ts` | forgot password from sign-in, neutral answer | both |
| `pickers.spec.ts` | a record field suggests matches as you type | mock (skipped live) |
| `notifications.spec.ts` | notification rules list → create a rule | mock |
| `bell.spec.ts` | the bell: unread count, open an item, mark read | mock |
| `mfa.spec.ts` | enrolled account gives a code; wrong code refused; recovery code; enrolment shows a QR code and recovery codes once | mock |
| `request-forms.spec.ts` | a service's questions must be answered and land in the request with its target date; an administrator adds a question | mock |
| `tenant.spec.ts` | organisation admin, branding, Arabic (right-to-left) remembered, self-registration | mock |
| `licence.spec.ts` | non-production banner, read-only mode, edition gating, licence page, licence desk, offline activation | mostly mock |
| `a11y.spec.ts` | axe accessibility checks on sign-in, the staff shell, the portal; keyboard focus in the command palette and account menu | mock |
| `live.spec.ts` | a portal request resolved by staff emails the caller (read from Mailpit), who sees it resolved; a reset email's link sets a password that works; the bell entry (marked `fixme`) | live |

---

## 5. Live checks against a real iTop

These need a running iTop (normally the local one on :8080) and usually a running BFF. None runs in CI, which has no iTop. Run them before merging anything that touches a route, the schema, `backend/src/itop/`, or the feature they cover.

### 5.1 Smoke test and API check

| Command (in `backend/`) | What it proves | Writes |
|---|---|---|
| `npm run smoke` | builds the BFF's services from `backend/.env` and checks the contract end to end: schema, reads, lookups, pagination, iTop's error codes (`backend/scripts/smoke.ts`) | nothing |
| `npm run smoke -- --write` | the same plus create, update, simulated delete and delete of one throwaway organisation | one object, removed |
| `npm run api:check` | every HTTP endpoint of a running BFF (default `http://127.0.0.1:4000`): routing, validation, status codes, and the whole chain BFF → iTop → MySQL (`backend/scripts/api-check.mjs`) | one incident walked to closed; `-- --read-only` skips writes |

`api:check` signs in first as `API_CHECK_LOGIN` / `API_CHECK_PASSWORD` (a staff account with REST Services User). Scripted password sign-ins need `MFA_REQUIRED=off` on the BFF they use.

### 5.2 Feature scripts (`backend/scripts/e2e-*.mjs`)

Each starts from a running BFF on its own port (named in the script's header and in `backend/README.md`, "Scripts") and the local iTop, signs in as the iTop profile that owns each step, and removes what it creates unless noted. Accounts and TOTP secrets they need are kept in `backend/e2e.local.json`, which git ignores.

| Script | Covers |
|---|---|
| `npm run e2e:sso` | single sign-on through the dev identity provider, MFA enrolment, codes and recovery codes, break-glass (starts its own BFF on :3020) |
| `npm run e2e:tenancy` | cross-customer leak test: one customer cannot list, read, search, update, transition, delete, export, graph or see the history of another's records, even by guessing ids |
| `npm run e2e:tenant-admin` | a customer's own administration, branding by host name, email domains, self-registration, language |
| `npm run e2e:tenancy-switch` | switching a single-company installation to multi-customer mode with its licence |
| `npm run e2e:problems` | root-cause analysis, known error from a problem, recurring-incident trends |
| `npm run e2e:rca` | root-cause evidence: impact chain, recent changes, ranking, rights |
| `npm run e2e:changes` | change plans required by type, CAB decisions, profile rights |
| `npm run e2e:change-knowledge` | change calendar and blackouts, risk questions, post-implementation reviews, knowledge article workflow |
| `npm run e2e:incidents` | holds with a next-action date, major incidents, stakeholder updates, email to ticket through Mailpit |
| `npm run e2e:requests` | request forms per catalogue item and the requester's target date |
| `npm run e2e:sla` | SLA dashboard from real iTop stopwatches: within, at risk, breached (about two minutes) |
| `npm run e2e:business-hours` | coverage windows, holidays, deadlines in working time; the 409 answers on an iTop without the modules |
| `npm run e2e:dispatch` | assignment rules, team queue, "Take it" |
| `npm run e2e:ticket-handling` | priority override, duplicates, cancel, worklogs, drafts |
| `npm run e2e:rights` | iTop's per-action grants (which REST does not enforce) applied by the BFF per profile |
| `npm run e2e:auto-close` | reminder email, closing with the log note, confirm-first left alone (talks to iTop directly with the job's clock moved on) |
| `npm run e2e:data-import` | CSV and .xlsx import with preview, sync sources |
| `npm run e2e:licensing` | edition gating, an edited licence refused, upgrade, live usage, the signed usage report |
| `node scripts/e2e-approvals.mjs` | two-level approval by email and in the app, rejection with a comment, the requester's emails (no npm alias; run on a test iTop: it creates `e2e.*` accounts) |

`npm run tenants -- seed-test` creates the two test customers the multi-customer scripts use.

---

## 6. Continuous integration and the release pipeline

### 6.1 GitHub CI

One workflow, `.github/workflows/ci.yml`, runs on **every pull request and every push to `main`**. A newer push to the same branch cancels the older run.

| Job | What it runs | Fails when |
|---|---|---|
| Backend (BFF) | `npm ci`, typecheck, unit tests, build (Node 24) | any error or failing test |
| Frontend | `npm ci`, typecheck, unit tests, build (Node 24) | any error or failing test |
| E2E (browser journeys, mock API) | Playwright's Chromium (cached by version), `npm run e2e`; uploads the HTML report and traces on failure (14 days) | a journey fails (one retry) |
| Security scans | `bash security/scan-source.sh` over the whole Git history; reports uploaded (30 days) | an unaccepted critical or high finding |
| Images (build, scan, SBOM) | builds `arcus-bff`, `arcus-web`, `arcus-itop` as the AWS build does (not pushed), scans each, writes SBOMs | an unaccepted critical or high vulnerability with a fix |
| Image signing (test key) | signs a throwaway image in a throwaway registry and proves that a signed image passes, and an unsigned one, another key's signature or an image swapped under a signed tag are refused | any of those checks |
| Deployment files | every compose file resolves (`docker compose config`); `shellcheck` on the server scripts, which must also be executable; `php -l` on `configure.php` | any error |

### 6.2 The AWS release pipeline

The Build stage (`deploy/aws/buildspec-build.yml`) repeats the essentials on the same Node as the images, before the approval step: the source scans first (a failure stops everything before an image is built), then backend and frontend typecheck and unit tests, then each image is scanned before it is pushed (an image already in ECR is scanned again before reuse). The browser journeys and the live scripts do not run here. After approval, the deploy checks the platform's health (`web` healthy means nginx → BFF → iTop sign-in works) and rolls back by itself if it is not ([08-setup.md](08-setup.md), section 5).

---

## 7. Security scanning

Policy, thresholds and how to accept a risk: `security/README.md`. The tools are pinned, with checksums, in `security/versions.env` (Trivy, gitleaks, Semgrep, cosign).

| Scan | Tool | Fails on | Where it runs |
|---|---|---|---|
| Secrets | gitleaks (the whole history in CI; files in the AWS build) | any finding | CI, AWS build |
| Dependencies | Trivy `fs` over every `package-lock.json` and `composer.lock` | critical or high with a fixed version | CI, AWS build |
| Infrastructure as code | Trivy `config` over Terraform and the Dockerfiles | critical or high | CI, AWS build |
| Static analysis | Semgrep OSS, rules `p/default` | severity ERROR | CI, AWS build |
| Container images | `security/scan-image.sh` (Trivy) on each image | critical or high with a fix | CI, AWS build |
| SBOMs | CycloneDX for the backend, the frontend and the three images | never | CI, AWS build |
| Image signatures | cosign, KMS key | unsigned, other key, or changed image | AWS build and server, when switched on; CI with a test key |

Run the source scan yourself:

```bash
bash security/scan-source.sh
```

On Windows (Git Bash), put `trivy.exe` and `gitleaks.exe` of the pinned versions in `.security-tools/` and install Semgrep at the pinned version first. Reports go to `security-reports/` (ignored by git). Accepted risks live in the repository with a reason and an expiry (`security/trivyignore.yaml`, `.gitleaksignore`, inline comments). See [10-authentication-security.md](10-authentication-security.md) for the security design itself.

---

## 8. Performance and accessibility

- **Data volume.** `docs/performance.md` reports a check with 50,000 tickets (2026-10-21): what was slow, the fixes, and server sizing. `backend/scripts/perf-seed.mjs` fills an iTop and `backend/scripts/perf-measure.mjs` times the BFF's screens (median, p95, worst), writing CSV in the format of `docs/performance-data/` to compare runs. Section 8 of `docs/performance.md` explains how to re-run it.
- **Accessibility.** `a11y.spec.ts` runs axe (`@axe-core/playwright`) on the main screens and checks keyboard focus in the command palette and the account menu. A WCAG 2.1 AA pass on the main flows is recorded in the test log (2026-10-30).

---

## 9. Current test counts

Counted from the code at commit 711c578a on 2026-12-03, **not run** (the build machine was out of disk space). The last recorded full runs come from `docs/testing/TEST_LOG.md`.

| Suite | Files | Tests counted in the code | Last recorded full run |
|---|---|---|---|
| Backend unit tests | 65 | 1,004 `test(`/`it(` calls (some tests are generated in loops, so a run reports more) | 1,016 / 1,016 passed (2026-11-30) |
| Frontend unit tests | 64 | 317 `it(`/`test(` calls plus 2 `.each` tables | 337 / 337 passed, 64 files (2026-11-24) |
| Browser journeys | 13 specs | 35 `test(` calls and 1 `test.fixme`; Playwright lists **39 tests in 12 files** for the mock target | live target: 8 tests, 6 passed and 2 skipped (2026-11-30) |
| Live feature scripts | 19 scripts | 18 with an npm alias | per script, in the log |
| Smoke test | 1 | 18 steps (13 read-only, 5 more with `--write`) | 13/13 and 18/18 (2026-10-19) |
| API check | 1 | 57 `check(` calls, some in loops | 70 / 70 (2026-10-20) |

The two skipped live journeys are known: the bell entry (`test.fixme`) and the pickers journey, which runs only on the mock API.

---

## 10. How test runs are documented

`CLAUDE.md` makes this a rule: **every test run leaves a record** in `docs/testing/TEST_LOG.md`.

**Automatic entries.** A Claude Code hook (`.claude/hooks/record-test-run.mjs`, configured as a PostToolUse hook in `.claude/settings.json`) reads every shell command Claude runs and, when it is a check, appends one line to the "Automatic entries" section: the time, `branch@commit` (and whether there were uncommitted changes), what ran, the pass and fail counts the runner printed, and the names of failing tests. It recognises `api:check`, `smoke`, `e2e*.mjs` scripts, `npm run e2e:live`, `npm run e2e` / `playwright test`, Vitest, `npm test` and `node --test`, typecheck and build. The section must stay last in the file because the hook appends to the end; entries are never deleted or rewritten.

**Session entries, by hand.** At the end of any session that tested something, add a dated `###` entry under "Sessions" (newest first): a short table of what ran and the result, the bugs found and the commit that fixed each, and what was not covered. Do this even when everything passed. Runs outside Claude (CI, a person) are added by hand too.

**Things to know about the hook** (seen in practice):

- It writes to the log under `CLAUDE_PROJECT_DIR`, the session's project folder. A session working in a separate git worktree therefore logs into the **main checkout's** `TEST_LOG.md`, not the worktree's; that session's narrative entry is what reaches its branch.
- It classifies by the command text. A command that only mentions a test (for example a `grep` for "api-check") can be logged as a run, and `npm run e2e:<name>` scripts match the Playwright pattern, so they are labelled "Browser journeys, mock API". Read the command shown under each entry.
- A run moved to the background is logged as "started in the background"; its result belongs in the session entry.

---

## 11. What is not covered

| Gap | Why, and what covers it instead |
|---|---|
| Live tests in CI | CI has no iTop. Live scripts and live journeys are run locally before merging; the pipeline's health check proves the deployed chain |
| Email to ticket against a real Microsoft 365 mailbox (IMAP with OAuth) | no mailbox yet; only the Mailpit source is exercised. The admin status endpoint (`GET /api/admin/mail-intake`) shows a sign-in error plainly on the first real run |
| Attachments on emailed tickets | not built |
| The bell entry in the live journey | `test.fixme` |
| Approval reminders, timeouts and substitutes | unit-tested only; the test rule has no timeouts |
| Background jobs (mail intake, auto-close) over a long run with multi-customer mode on | not exercised |
| Load and concurrency beyond the 50,000-ticket data-volume check | not tested |
| Image signing in production | off until switched on; tested in CI with a test key |
| A signed-in check by a person after each production deploy | the post-deploy checks are automated and read-only (section 12) |
| Several BFF instances at once | sign-in rate limits are per instance; auto-close must run on one BFF only |

---

## 12. Release QA checklist

**Before merging a pull request**

- [ ] CI is green: backend, frontend, E2E, security scans, images, signing test, deployment files.
- [ ] New behaviour has unit tests; a fixed bug has a regression test.
- [ ] Every new BFF endpoint has an MSW mock handler, and a journey or component test uses it.
- [ ] If routes, the schema or `backend/src/itop/` changed: `npm run smoke` and `npm run api:check` pass against the local iTop.
- [ ] If a feature with a live script changed: that `npm run e2e:<feature>` passes.
- [ ] If sign-in, the portal or email changed: `npm run e2e:live` passes.
- [ ] If an iTop extension or `iTop/` changed: the upgrade ran on a copy of the local iTop with the full module list, and `schema-extensions.test.ts` passes.
- [ ] A dated entry in `docs/testing/TEST_LOG.md` says what ran, the bugs found and what was not covered.

**At the approval step**

- [ ] The commit in the approval email is the one intended (CodePipeline shows it).
- [ ] The Build stage passed every scan; reports and SBOMs are in the pipeline bucket under `bundles/<APP_TAG>/security/`.
- [ ] If the iTop image changed, expect about 10–15 minutes of downtime and an iTop upgrade; tell users.

**After the deploy** (read-only checks used in the log)

- [ ] The pipeline's Deploy stage is green; its log shows the backup copied off the server and all services healthy.
- [ ] `/healthz` answers 200 through CloudFront (or Front Door for IRAOPS), and the home page loads.
- [ ] `GET /api/auth/me` answers 401 when signed out (the BFF is answering) and the security headers (CSP) are present.
- [ ] A person signs in, opens the dashboard and one ticket.
- [ ] Any warning in the deploy log is understood (for example "approvals-setup failed" while the mail sender is not set).

---

## 13. Reporting a bug

The repository has no issue template yet. Whoever finds a bug, report it with:

| Field | What to give |
|---|---|
| Where | installation (local, Intertec production, IRAOPS), address, and the build (`APP_TAG`, the commit shown in the pipeline) |
| Who | the account's role (agent, administrator, portal user) and customer, never a password |
| Steps | what you did, in order, from a known screen |
| Expected and actual | what should have happened, what happened, the exact message on screen |
| When | the time, with time zone, so the logs can be found |
| Evidence | a screenshot; the failing request from the browser's network tab (status and the `error.code` in the answer); the BFF log lines around that time ([14-debugging.md](14-debugging.md)) |

Engineers then: reproduce it locally (mock mode for screen bugs, the local iTop for data bugs); write a failing test first; fix it; and record it in the session entry of `docs/testing/TEST_LOG.md` with the fixing commit, as the log does for every bug so far. A security issue is not reported in a public channel: tell the maintainers directly.

---

## Related documents

- [03-architecture.md](03-architecture.md) — the parts that the tests exercise
- [05-api.md](05-api.md) — the BFF's API, which `api:check` walks
- [08-setup.md](08-setup.md) — the local stack the live tests need
- [09-features.md](09-features.md) — the features each live script covers
- [10-authentication-security.md](10-authentication-security.md) — the security design behind the scans
- [14-debugging.md](14-debugging.md) — what to do when a test or the product fails
- Exhaustive detail: `backend/README.md` ("Scripts"), `frontend/README.md` ("Tests"), `security/README.md`, `docs/performance.md`, `docs/testing/TEST_LOG.md`
