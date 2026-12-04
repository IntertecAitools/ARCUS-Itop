# Compliance control mappings

**Status: DRAFT — for review by the Compliance lead, Security lead, Data
Protection Officer and Legal.** Not legal advice. Version 0.1, 2026-12-04,
from `main` at `4cf86b5a`.

These documents map what UAE and regional regulators ask of a service like
Arcus to what Arcus actually has today, and say plainly where it falls short.
They are written so that a customer's risk or procurement team can be given
the matrix (after approval); they never name the upstream engine product.

| ID | Document | Readiness item |
|---|---|---|
| CMP-03 | [UAE Information Assurance Regulation (TDRA)](CMP-03-uae-ia-regulation.md) | control mapping |
| CMP-04 | [Dubai DESC ISR and CSP certification gap list](CMP-04-dubai-desc-isr.md) | alignment + gap list |
| CMP-05 | [Abu Dhabi government standards and ADHICS](CMP-05-abu-dhabi-adhics.md) | mapping |
| CMP-07 | [Central Bank of the UAE outsourcing and cloud](CMP-07-cbuae-outsourcing-cloud.md) | mapping |
| DPP-02 | [DIFC, ADGM and KSA data protection](DPP-02-difc-adgm-ksa-data-protection.md) | coverage |
| CMP-10 | [Continuous control evidence](CMP-10-continuous-evidence.md) | evidence script and job |
| — | [compliance-matrix.xlsx](compliance-matrix.xlsx) | all of the above in one workbook, with a gap register |

## How to read the status

| Status | Means |
|---|---|
| **Met** | In place today and evidenced (code, configuration or a provider attestation) |
| **Partly** | Built but not switched on (Terraform not applied, setting off by default), a draft not yet approved, or covering only part of the control |
| **Gap** | Nothing in place |
| **N/A** | The customer's own obligation, or not assessable until we obtain the control text |

**Owners** are roles (Security lead, DPO, Cloud Ops lead, ...). Management
assigns names. The "Compliance lead" role does not exist yet: it is proposed
here as the owner of this register.

## About the control texts

We only use what we could verify. Control **IDs and family titles** were
checked against public sources (the official UAE IA Regulation v1.1 contents,
public summaries of DESC ISR v3, ADHICS and the CBUAE Rulebook). The
regulators' **wording is not reproduced**: the "Topic" column is our own
short summary. Every row must be checked against the official text before
the matrix is relied on or given to a customer. Where even the title could not
be verified (DESC ISR domains 9 and 10; the Abu Dhabi Government standard),
the row says so.

## Summary

<!-- matrix:SUMMARY start -->
| ID | Framework | Met | Partly | Gap | N/A |
|---|---|---|---|---|---|
| [CMP-03](CMP-03-uae-ia-regulation.md) | UAE Information Assurance Regulation (TDRA) | 1 | 10 | 4 | 1 |
| [CMP-04](CMP-04-dubai-desc-isr.md) | Dubai Information Security Regulation (DESC ISR) and DESC CSP Security Standard | 0 | 9 | 3 | 2 |
| [CMP-05](CMP-05-abu-dhabi-adhics.md) | Abu Dhabi government information security and ADHICS (Department of Health) | 1 | 8 | 3 | 1 |
| [CMP-07](CMP-07-cbuae-outsourcing-cloud.md) | Central Bank of the UAE: outsourcing and cloud | 0 | 6 | 2 | 2 |
| [DPP-02](DPP-02-difc-adgm-ksa-data-protection.md) | DIFC, ADGM and KSA data protection | 0 | 8 | 3 | 1 |
<!-- matrix:SUMMARY end -->

## Headline gaps (true across every framework)

1. **No ISMS and no certification.** There is no information security policy,
   risk register, awareness programme or management review, and no ISO/IEC
   27001. Every framework starts there, and the DESC CSP certificate, CBUAE due
   diligence and ADHICS third-party checks all expect it.
2. **SaaS data is in the USA** (AWS us-east-1). This rules the SaaS out for
   CBUAE-regulated banks (Article 6 of the Outsourcing Regulation), Abu Dhabi
   health data, and very likely Dubai and federal government data. The UAE
   dedicated installation (Azure UAE North) is the answer today; optional AI
   drafting still calls a US region and must be turned off for these tenants.
3. **Built but not switched on:** monitoring and alarms, the immutable backup
   vault, operator just-in-time access, image signing, staging. Each is
   written and waiting for an approval and a `terraform apply`.
4. **No independent penetration test.**
5. **The CDN-to-server hop is plain HTTP** on both installations.
6. **No people-security evidence** (screening, training, leavers): HR to supply.

## Capabilities: what Arcus has today

The framework rows cite these capabilities by ID.

<!-- matrix:CAPS start -->
| ID | Capability | Today | Evidence / source | Status | Owner |
|---|---|---|---|---|---|
| `ISMS` | Information security management system | No ISMS, information security policy, scope statement or management review exists. Policy drafts cover privacy, patching, support and incidents (docs/policies, docs/operations), none approved yet. No ISO/IEC 27001 certification. | docs/policies/README.md | **Gap** | Management (ISMS owner) |
| `RISK` | Risk assessment and treatment | No information security risk register or method. Risk acceptance exists only for scanner findings (security/trivyignore.yaml, with reason and expiry, approved by the product owner). | security/README.md (Accepting a risk) | **Gap** | Security lead |
| `HR` | People security: screening, NDA, awareness training, leavers | Not held in the repository and not evidenced. Company HR process to be confirmed. | - | **Gap** | HR |
| `PHYS` | Physical and environmental security | No Intertec data centre. Hosting is AWS (SaaS) and Azure UAE North (dedicated installation): physical controls are inherited from the provider and evidenced by its reports (ISO 27001, SOC 2), obtained from AWS Artifact / Microsoft Service Trust Portal. | deploy/aws/README.md; deploy/azure/README.md; DPP-03 sub-processors | **Met** | Cloud Ops lead |
| `ASSET` | Asset inventory | Infrastructure is defined as code (Terraform, deploy/aws/terraform, deploy/azure/terraform). Software bill of materials per build (CycloneDX, security/sbom-source.sh, scan-image.sh) and an open-source licence inventory (CMP-09). No register of information assets with owners and classification. | security/README.md; docs/policies/CMP-09-open-source-licence-review.md | **Partly** | Engineering lead |
| `CLASS` | Information classification and handling | No classification scheme. Customer data is treated as one class (confidential). | - | **Gap** | Security lead |
| `AUTHN` | Authentication: SSO, MFA, break-glass, brute-force limits | Single sign-on (OIDC, e.g. Microsoft Entra ID); TOTP MFA required for staff by default (MFA_REQUIRED=staff); password sign-in can be limited to break-glass accounts; sign-in rate limiting (10 per address / 5 per login per 15 min). | backend/src/platform/auth/ (sso.service.ts, mfa.service.ts, sign-in.flow.ts); backend/src/config/env.ts; docs/security-review.md | **Met** | Engineering lead |
| `SESS` | Sessions | Server-side sessions, 256-bit ids, stored encrypted (AES-256-GCM), idle timeout (SESSION_IDLE_MINUTES, default 60), sessions ended on password change. | backend/src/platform/auth/session.mysql.ts, session.store.ts | **Met** | Engineering lead |
| `AUTHZ` | Authorisation and tenant isolation | Role profiles per user; /api/admin/* only for administrators (guard decides on the matched route); per-tenant isolation enforced in the BFF and tested end to end (e2e-tenancy, e2e-tenant-admin). | backend/src/platform/admin/users.routes.ts; backend/src/platform/tenancy/; docs/security-review.md | **Met** | Engineering lead |
| `ACCREV` | Periodic user access review | Not done so far. This PR adds the export for it (security/evidence/collect-evidence.mjs --bff): every account with profiles, status, last sign-in and flags (privileged, dormant > 90 days, break-glass), with columns for the reviewer's decision. The quarterly review itself has not been run. | docs/compliance/CMP-10-continuous-evidence.md | **Partly** | Security lead |
| `STAFF` | Operator (Intertec staff) access to customer data | Just-in-time grants with second-operator approval, expiry and logging are built (STAFF_ACCESS=jit, backend/src/platform/tenancy/staff-access.ts), off by default. Cloud-console JIT (AWS/Azure) proposed, not applied. | docs/policies/DPP-11-staff-access.md; backend/src/platform/tenancy/staff-access.ts | **Partly** | Cloud Ops lead |
| `AUDIT` | Audit trail | Sign-in audit log (sign-ins, refusals, MFA events, break-glass use), kept 365 days; field-level change history on every record; admin API GET /api/admin/sign-in-audit. | backend/src/platform/auth/sign-in-audit.ts; docs/operations/data-retention.md | **Met** | Engineering lead |
| `LOG` | Logging and monitoring of infrastructure and security events | Container logs on the server, size-capped (20 MB x 5 per container, set at server creation). No central log store or SIEM; no CloudTrail trail or GuardDuty defined in our Terraform (account-level settings in the shared AWS account to be verified). Alarms and synthetic checks are written (monitoring.tf, ops-checks) but not applied (monitoring_enabled). | deploy/aws/terraform/user-data.sh; deploy/aws/terraform/monitoring.tf; deploy/aws/ops-checks/ | **Partly** | Cloud Ops lead |
| `CRYPT-REST` | Encryption at rest | SaaS: EBS volumes encrypted; S3 backups SSE-S3, versioned; settings in SSM Parameter Store (KMS). Azure: managed disks and storage encrypted by default; Key Vault for secrets. | deploy/aws/terraform/server.tf (encrypted = true); docs/operations/backup-immutable.md; deploy/azure/terraform | **Met** | Cloud Ops lead |
| `CRYPT-TRANSIT` | Encryption in transit | TLS from the browser to the CDN (CloudFront / Front Door) and HSTS (frontend/nginx/default.conf.template). The CDN reaches the server over plain HTTP on both installations (origin_protocol_policy http-only; Front Door HttpOnly). Only the CDN can reach the origin, but that hop is not encrypted. | deploy/aws/terraform/cdn.tf; deploy/azure/terraform/frontdoor.tf; docs/policies/README.md finding 5 | **Partly** | Cloud Ops lead |
| `VULN` | Vulnerability management | Every PR and every AWS build: secrets (gitleaks), dependencies and IaC (Trivy), static analysis (Semgrep); images scanned before push; build fails on CRITICAL/HIGH with a fix. Patch targets drafted (PAT-03: critical 7 days, high 30). No scheduled rescan of what runs in production; no tracker report yet. | security/README.md; .github/workflows/ci.yml; deploy/aws/buildspec-build.yml; docs/policies/PAT-03-security-patch-targets.md | **Partly** | Security lead |
| `PENTEST` | Independent security testing | Internal code security review (2026-10-21, docs/security-review.md) and an ASVS L2 self-assessment (SEC-11). No independent penetration test. | docs/security-review.md; docs/security/SEC-11-asvs-api-assessment.md | **Gap** | Security lead |
| `SDLC` | Secure development and change control | All changes by pull request with CI (unit tests, typecheck, build, browser journeys, scans); production release via CodePipeline with a manual approval; automatic rollback on a failed deploy. Release policy drafted (docs/policies/PAT-01-release-policy.md). Image signing built, KMS key not applied. | .github/workflows/ci.yml; deploy/aws/README.md; deploy/aws/server/deploy.sh; deploy/aws/terraform/image-signing.tf | **Met** | Engineering lead |
| `ENV` | Separation of environments | Development on PCs and CI on throw-away runners, with made-up data only; no staging environment (proposal and Terraform written, not applied). Production data is never copied down. | docs/operations/environments.md; deploy/aws/terraform/nonprod.tf | **Partly** | Cloud Ops lead |
| `BKP` | Backups | Daily database and file backups; copy in S3 kept 90 days (versioned, server cannot delete); EBS snapshots 14 days. Immutable (Object Lock) vault written, not applied. Restore scripted (deploy/dr/restore-clean.sh); no restore test recorded against production backups. | docs/operations/backup-immutable.md; deploy/aws/terraform/backup-vault.tf; deploy/dr/restore-clean.sh | **Partly** | Cloud Ops lead |
| `BCP` | Continuity and disaster recovery | Single region, single server. Today: RPO <= 24 h, RTO <= 8 h. Warm-standby design and runbooks drafted (HA-11, BKP-10), not built, no drill. No business continuity plan for Intertec as a supplier. | docs/operations/disaster-recovery.md; docs/operations/ransomware-recovery.md | **Partly** | Cloud Ops lead |
| `INC` | Incident and breach management | Incident process for the service (severities, roles, communication) and personal data breach procedure drafted; neither approved nor exercised. Security contact and disclosure policy drafted (SEC-21, /.well-known/security.txt). | docs/operations/incident-process.md; docs/policies/DPP-13-breach-procedure.md | **Partly** | Security lead |
| `SUPPLIER` | Supplier and sub-processor management | Sub-processor list drafted in the DPA (AWS, Microsoft, Amazon Bedrock, ...). No supplier risk assessment or periodic review of the providers' attestations recorded. | docs/policies/DPP-03-data-processing-agreement.md | **Partly** | Legal |
| `RESID` | Data location | SaaS stores and processes customer data in AWS us-east-1 (USA), backups included. A dedicated installation in Azure UAE North (as run for one customer today) keeps data in the UAE, except optional AI drafting, which calls Amazon Bedrock in us-east-1 (can be turned off per tenant). | docs/policies/DPP-04-data-residency.md; deploy/aws/terraform/variables.tf; deploy/azure/README.md | **Gap** | Cloud Ops lead |
| `PRIV` | Privacy programme: notices, DPA, records, DPIA | PDPL assessment, DPA template, privacy notice (portal /privacy) and data residency statement drafted; none approved. No record of processing activities or DPIA template. | docs/policies/DPP-01, DPP-03, DPP-04, DPP-15 | **Partly** | DPO |
| `DSR` | Data subject rights | Admin API for access, correction and erasure of a person's data, tenant-guarded; procedure drafted; no screen. | backend/src/platform/data-rights/subject-requests.ts; docs/operations/data-subject-requests.md | **Partly** | DPO |
| `RET` | Retention and deletion | Retention settings per record type; sweep built but off by default; tickets kept for the contract. Contract-end export and deletion with certificate built, not yet run live. | docs/operations/data-retention.md; docs/operations/contract-end.md; docs/operations/data-export.md | **Partly** | DPO |
| `AI` | AI processing | One AI feature (Draft with AI on problems): emails/phones redacted, human review before saving, per-tenant off switch, token budgets (backend/src/platform/ai-budget/). Processing in Amazon Bedrock us-east-1. Statement drafted (AI-08). | docs/policies/AI-08-ai-data-statement.md; backend/src/modules/problems/rca-ai.ts | **Partly** | Product |
| `EVID` | Continuous control evidence | This PR: security/evidence/collect-evidence.mjs and a monthly GitHub workflow writing a dated evidence folder (scan results, patch status, policy register, test history; access review and backups when run by an operator with access). | docs/compliance/CMP-10-continuous-evidence.md; .github/workflows/evidence.yml | **Partly** | Security lead |
| `CERT` | Third-party certification | None held by Intertec for Arcus (no ISO/IEC 27001, 27017, 27018, SOC 2, CSA STAR). The hosting providers hold their own. | - | **Gap** | Management (ISMS owner) |
| `EXIT` | Exit and portability | Full customer export in open formats (JSON, CSV, attachments, manifest with SHA-256) and contract-end deletion with certificate: built and unit-tested, not run live. | docs/operations/data-export.md; docs/operations/contract-end.md | **Partly** | Cloud Ops lead |
<!-- matrix:CAPS end -->

## Keeping this up to date

* Data: [`tools/controls.py`](tools/controls.py). Change a status there, then
  run `python docs/compliance/tools/build_matrix.py`; it rewrites the tables in
  these files and the workbook. `--check` fails if the markdown is stale.
* Evidence: run the CMP-10 collector monthly (the GitHub workflow does the
  parts that need no production access) and the access review quarterly.
* Re-check every "Today" statement when the deployment changes; most come from
  `deploy/` and the policy drafts in `docs/policies` and `docs/operations`.
