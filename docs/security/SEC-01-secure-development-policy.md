# SEC-01: Secure development policy

**Status: DRAFT — needs approval by the Security lead and the Engineering
lead.** Version 0.1, 2026-12-04. *Internal.* The customer-facing summary is
§10; the architecture and security whitepaper (DOC-06) quotes it.

This policy says how Arcus is designed, built, reviewed, tested and released
so that security is part of every change, and who is accountable. Most of it
describes controls that already run in the pipeline; the rest (marked
**New**) are rules this policy adds. Where a rule is enforced by a tool, the
tool is named so the rule can be checked.

Related: release policy (PAT-01), patching targets (PAT-03), vulnerability
disclosure (SEC-21), the ASVS / API Top 10 self-assessment (SEC-11),
`security/README.md` (scans, SBOMs, signing), the threat models in
[`threat-models/`](threat-models/README.md).

---

## 1. Scope

All code and configuration that Intertec ships or runs for Arcus: the web
app (`frontend/`), the BFF (`backend/`), the extensions and configuration of
the system of record (`itop-extensions/`, `docker/itop-prod/`), container
images (`docker/`, `frontend/Dockerfile`), deployment code (`deploy/`:
Terraform, Helm, scripts), operations scripts (`ops/`) and the CI/CD
pipeline (`.github/workflows/`, `deploy/aws/pipeline/`). It applies to
employees, contractors and AI coding assistants working on the repository.

## 2. Roles

| Role | Accountable for |
|---|---|
| **Engineering lead** | This policy being followed; branch protection; release approvals (PAT-01) |
| **Security lead** | Owning this policy and the threat models; approving exceptions; security sign-off on feature releases (§7); triage of security findings (PAT-03) |
| **Component owner** (one per threat model, named in it) | Keeping that component's threat model current; reviewing security-relevant changes to it |
| **Every engineer** | Following §4–§6 on every change; raising a security concern on the pull request or privately to the Security lead |
| **Reviewer** | Checking the security items in §5 before approving |

Owners are roles; management assigns names. **[OWNER: Management — assign
names to Security lead and component owners.]**

## 3. Training

- Every engineer reads this policy, the OWASP Top 10 and the OWASP API
  Security Top 10 on joining, and again when they change. **New**
- Once a year: a secure coding refresher (internal session or an equivalent
  course) with a record of attendance kept by the Engineering lead. **New**
- People who approve production releases also read the release policy
  (PAT-01) and the incident process (OPS-05).

## 4. Design

1. **Threat model first for new attack surface.** A change that adds a new
   component, an external integration, a new kind of credential, a new
   public route group, or a new way data leaves the platform updates the
   relevant threat model in [`threat-models/`](threat-models/README.md) in
   the **same pull request**. The PR description says which model and which
   threats changed. **New**
2. **Architecture rules** (enforced in review and by tests):
   - The browser talks only to the BFF. The system of record is never
     published (`docker/docker-compose.prod.yml` networks; `itop` network is
     `internal: true`).
   - Every data call on behalf of a person runs as that person, so the
     system of record's own permissions apply
     (`backend/src/itop/client.ts`). The service account is used only where
     the code documents why.
   - Every tenant-scoped read or write passes the single enforcement point
     (`backend/src/platform/tenancy/scoped-client.ts`); new data paths add a
     cross-tenant test (`backend/test/tenancy.test.ts`).
   - Secrets come from the environment or a secret store, never the
     repository or an image (`backend/src/config/env.ts`).
   - New outbound calls go through an allow-listed, configured endpoint
     (no user-controlled URLs: SSRF).
3. **Privacy by design**: data minimisation for AI calls (personal data
   stripped, `backend/src/modules/problems/rca-ai.ts`), retention defined for
   new stored data (`docs/operations/data-retention.md`), DPIA prompt for new
   personal data (DPP-01).

## 5. Building and reviewing

| Control | How it is enforced |
|---|---|
| All changes through a pull request to `main` with at least one review by someone other than the author | GitHub branch protection **[OWNER: Engineering lead — confirm the rule is on for `main`]** |
| CI green before merge: backend tests + typecheck, frontend tests + build, API contract check | `.github/workflows/ci.yml` |
| Input validated at the boundary with a schema (zod) on every route | Review; `*.schemas.ts` in each module |
| Queries built with escaping helpers (OQL quoting), never string concatenation of user input | Review; `backend/src/itop/oql.ts` (`quoteString`, `escapeLikeTerm`) and tests |
| Output encoding: React escaping; no `dangerouslySetInnerHTML` without sanitising | Review; lint |
| CSV export defuses formulas; uploads served as downloads with safe types | Tests in `backend/test/` |
| No secrets in code; secret scanning | Source scan (`security/scan-source.sh`) |
| Dependencies: lock files committed; new dependencies justified in the PR; licence checked | `security/licence-inventory.mjs`, CMP-09 |
| Reviewer checklist (**New**): authentication and authorisation on new routes; tenant scope; input validation; error messages leak nothing; logging has no secrets or personal data beyond what is needed; threat model updated when §4.1 applies | PR template **[to add: `.github/pull_request_template.md`]** |

AI coding assistants may write code; a human reviewer is still required and
is accountable for what they approve.

## 6. Testing

- Unit and API tests for every security-relevant rule (sign-in throttling,
  sessions, CSRF/origin checks, tenancy, licence gating, export defusing):
  `backend/test/`.
- Browser journeys on every PR (`npm run e2e`), live journeys before a
  feature release (PAT-01 §2.3).
- Static and dependency scanning on every build; image scanning with a gate:
  a fixable Critical or High stops the build (`security/scan-image.sh`,
  `security/trivyignore.yaml` for reviewed exceptions with an expiry).
- The ASVS Level 2 / API Top 10 self-assessment (SEC-11) is repeated once a
  year and after any change to sign-in, sessions or tenancy.
- Independent penetration test before general availability and then
  yearly (SEC-17 scope pack). **[OWNER: Security lead — not yet done]**

## 7. Releasing: the per-release security review

Every **feature release** (PAT-01 §1) has a security review before the
CodePipeline approval. It is short and recorded in the release notes
(`docs/releases/<version>.md`, section "Security review"):

1. List the merged PRs since the last release that touched a threat model's
   scope (the component folders listed in each model's header).
2. For each affected component, the component owner confirms the threat
   model still matches the code, or updates it, and moves its "Last
   reviewed" line to this release.
3. Open security findings (scans, SEC-11, pentest, disclosures) are checked
   against PAT-03 targets; none overdue without an approved exception.
4. The release SBOM and image signatures exist (`security/README.md`).
5. The Security lead (or a delegate who did not write the changes) signs the
   review: name, date, "no blocking issues" or the issues and decision.

**Maintenance releases and hotfixes** skip steps 1–2 unless they change a
component's attack surface; steps 3–5 still apply. The step is added to the
release policy (PAT-01 §2, item 9) and the release-notes template
(`docs/releases/TEMPLATE.md`).

## 8. Vulnerabilities and incidents

Found vulnerabilities (by a scan, a test, a customer or a researcher via
SEC-21) are triaged by the Security lead within 2 business days and fixed to
the PAT-03 targets (Critical 7 days, High 30, Medium 90). A vulnerability
being exploited is a security incident (OPS-05, DPP-13). Fixes for security
issues get a regression test.

## 9. Exceptions

An exception (for example, accepting a High vulnerability with no fix) is
written in the PR or in `security/trivyignore.yaml` with a reason, an
expiry date of at most 90 days, and the Security lead's approval. Expired
exceptions fail the build.

## 10. Customer-facing summary

> Arcus is developed under a written secure development policy. Every change
> is peer-reviewed and passes automated tests, static and dependency
> scanning and container image scanning before it can be merged; builds with
> a fixable critical or high vulnerability are blocked. Each component has a
> threat model that is reviewed at every feature release, and each release
> receives a recorded security review before a second engineer approves it
> for production. Releases ship with a software bill of materials and signed
> container images. Vulnerabilities are fixed to published targets (critical
> within 7 days), and we operate a public vulnerability disclosure policy.

## 11. Review of this policy

Reviewed yearly by the Security lead, or sooner after a security incident or
a major architecture change. Changes go through a pull request like code.

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First draft | **[pending: Security lead, Engineering lead]** |
