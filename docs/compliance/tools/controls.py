"""The compliance control mappings (CMP-03, CMP-04, CMP-05, CMP-07, DPP-02).

One source for both outputs: `build_matrix.py` writes the tables inside the
markdown files (between the `<!-- matrix:ID -->` markers) and the workbook
`docs/compliance/compliance-matrix.xlsx`. Edit here, then run:

    python docs/compliance/tools/build_matrix.py

Rules for whoever edits this file:
* Status is what is true of the system today, not what is planned.
  Met = in place and evidenced; Partly = built but not switched on, a draft
  not yet approved, or covering only part; Gap = nothing in place.
* "Requirement" is OUR short paraphrase of the topic, never the regulator's
  wording. Control texts must be read in the official source.
* Customer-facing: never name the upstream engine product. Say "the ITSM
  engine" or "the system of record".
"""

STATUSES = ("Met", "Partly", "Gap", "N/A")

# ---------------------------------------------------------------------------
# What Arcus has: one entry per capability, cited by the framework rows.
# (id, name, what exists today, sources, status, owner)
# ---------------------------------------------------------------------------
CAPABILITIES = [
    ("ISMS", "Information security management system",
     "No ISMS, information security policy, scope statement or management review exists. "
     "Policy drafts cover privacy, patching, support and incidents (docs/policies, docs/operations), "
     "none approved yet. No ISO/IEC 27001 certification.",
     "docs/policies/README.md", "Gap", "Management (ISMS owner)"),
    ("RISK", "Risk assessment and treatment",
     "No information security risk register or method. Risk acceptance exists only for scanner findings "
     "(security/trivyignore.yaml, with reason and expiry, approved by the product owner).",
     "security/README.md (Accepting a risk)", "Gap", "Security lead"),
    ("HR", "People security: screening, NDA, awareness training, leavers",
     "Not held in the repository and not evidenced. Company HR process to be confirmed.",
     "-", "Gap", "HR"),
    ("PHYS", "Physical and environmental security",
     "No Intertec data centre. Hosting is AWS (SaaS) and Azure UAE North (dedicated installation): "
     "physical controls are inherited from the provider and evidenced by its reports (ISO 27001, SOC 2), "
     "obtained from AWS Artifact / Microsoft Service Trust Portal.",
     "deploy/aws/README.md; deploy/azure/README.md; DPP-03 sub-processors", "Met", "Cloud Ops lead"),
    ("ASSET", "Asset inventory",
     "Infrastructure is defined as code (Terraform, deploy/aws/terraform, deploy/azure/terraform). "
     "Software bill of materials per build (CycloneDX, security/sbom-source.sh, scan-image.sh) and an "
     "open-source licence inventory (CMP-09). No register of information assets with owners and classification.",
     "security/README.md; docs/policies/CMP-09-open-source-licence-review.md", "Partly", "Engineering lead"),
    ("CLASS", "Information classification and handling",
     "No classification scheme. Customer data is treated as one class (confidential).",
     "-", "Gap", "Security lead"),
    ("AUTHN", "Authentication: SSO, MFA, break-glass, brute-force limits",
     "Single sign-on (OIDC, e.g. Microsoft Entra ID); TOTP MFA required for staff by default "
     "(MFA_REQUIRED=staff); password sign-in can be limited to break-glass accounts; sign-in rate limiting "
     "(10 per address / 5 per login per 15 min).",
     "backend/src/platform/auth/ (sso.service.ts, mfa.service.ts, sign-in.flow.ts); backend/src/config/env.ts; "
     "docs/security-review.md", "Met", "Engineering lead"),
    ("SESS", "Sessions",
     "Server-side sessions, 256-bit ids, stored encrypted (AES-256-GCM), idle timeout (SESSION_IDLE_MINUTES, "
     "default 60), sessions ended on password change.",
     "backend/src/platform/auth/session.mysql.ts, session.store.ts", "Met", "Engineering lead"),
    ("AUTHZ", "Authorisation and tenant isolation",
     "Role profiles per user; /api/admin/* only for administrators (guard decides on the matched route); "
     "per-tenant isolation enforced in the BFF and tested end to end (e2e-tenancy, e2e-tenant-admin).",
     "backend/src/platform/admin/users.routes.ts; backend/src/platform/tenancy/; docs/security-review.md",
     "Met", "Engineering lead"),
    ("ACCREV", "Periodic user access review",
     "Not done so far. This PR adds the export for it (security/evidence/collect-evidence.mjs --bff): every "
     "account with profiles, status, last sign-in and flags (privileged, dormant > 90 days, break-glass), "
     "with columns for the reviewer's decision. The quarterly review itself has not been run.",
     "docs/compliance/CMP-10-continuous-evidence.md", "Partly", "Security lead"),
    ("STAFF", "Operator (Intertec staff) access to customer data",
     "Just-in-time grants with second-operator approval, expiry and logging are built "
     "(STAFF_ACCESS=jit, backend/src/platform/tenancy/staff-access.ts), off by default. Cloud-console JIT (AWS/Azure) proposed, not applied.",
     "docs/policies/DPP-11-staff-access.md; backend/src/platform/tenancy/staff-access.ts", "Partly", "Cloud Ops lead"),
    ("AUDIT", "Audit trail",
     "Sign-in audit log (sign-ins, refusals, MFA events, break-glass use), kept 365 days; field-level change "
     "history on every record; admin API GET /api/admin/sign-in-audit.",
     "backend/src/platform/auth/sign-in-audit.ts; docs/operations/data-retention.md", "Met", "Engineering lead"),
    ("LOG", "Logging and monitoring of infrastructure and security events",
     "Container logs on the server, size-capped (20 MB x 5 per container, set at server creation). "
     "No central log store or SIEM; no CloudTrail trail or GuardDuty defined in our Terraform (account-level "
     "settings in the shared AWS account to be verified). Alarms and synthetic checks are written "
     "(monitoring.tf, ops-checks) but not applied (monitoring_enabled).",
     "deploy/aws/terraform/user-data.sh; deploy/aws/terraform/monitoring.tf; deploy/aws/ops-checks/",
     "Partly", "Cloud Ops lead"),
    ("CRYPT-REST", "Encryption at rest",
     "SaaS: EBS volumes encrypted; S3 backups SSE-S3, versioned; settings in SSM Parameter Store (KMS). "
     "Azure: managed disks and storage encrypted by default; Key Vault for secrets.",
     "deploy/aws/terraform/server.tf (encrypted = true); docs/operations/backup-immutable.md; deploy/azure/terraform",
     "Met", "Cloud Ops lead"),
    ("CRYPT-TRANSIT", "Encryption in transit",
     "TLS from the browser to the CDN (CloudFront / Front Door) and HSTS (frontend/nginx/default.conf.template). The CDN reaches the server "
     "over plain HTTP on both installations (origin_protocol_policy http-only; Front Door HttpOnly). "
     "Only the CDN can reach the origin, but that hop is not encrypted.",
     "deploy/aws/terraform/cdn.tf; deploy/azure/terraform/frontdoor.tf; docs/policies/README.md finding 5",
     "Partly", "Cloud Ops lead"),
    ("VULN", "Vulnerability management",
     "Every PR and every AWS build: secrets (gitleaks), dependencies and IaC (Trivy), static analysis (Semgrep); "
     "images scanned before push; build fails on CRITICAL/HIGH with a fix. Patch targets drafted (PAT-03: "
     "critical 7 days, high 30). No scheduled rescan of what runs in production; no tracker report yet.",
     "security/README.md; .github/workflows/ci.yml; deploy/aws/buildspec-build.yml; "
     "docs/policies/PAT-03-security-patch-targets.md", "Partly", "Security lead"),
    ("PENTEST", "Independent security testing",
     "Internal code security review (2026-10-21, docs/security-review.md) and an ASVS L2 self-assessment "
     "(SEC-11). No independent penetration test.",
     "docs/security-review.md; docs/security/SEC-11-asvs-api-assessment.md", "Gap", "Security lead"),
    ("SDLC", "Secure development and change control",
     "All changes by pull request with CI (unit tests, typecheck, build, browser journeys, scans); production "
     "release via CodePipeline with a manual approval; automatic rollback on a failed deploy. Release policy "
     "drafted (docs/policies/PAT-01-release-policy.md). Image signing built, KMS key not applied.",
     ".github/workflows/ci.yml; deploy/aws/README.md; deploy/aws/server/deploy.sh; deploy/aws/terraform/image-signing.tf",
     "Met", "Engineering lead"),
    ("ENV", "Separation of environments",
     "Development on PCs and CI on throw-away runners, with made-up data only; no staging environment "
     "(proposal and Terraform written, not applied). Production data is never copied down.",
     "docs/operations/environments.md; deploy/aws/terraform/nonprod.tf", "Partly", "Cloud Ops lead"),
    ("BKP", "Backups",
     "Daily database and file backups; copy in S3 kept 90 days (versioned, server cannot delete); EBS snapshots "
     "14 days. Immutable (Object Lock) vault written, not applied. Restore scripted (deploy/dr/restore-clean.sh); "
     "no restore test recorded against production backups.",
     "docs/operations/backup-immutable.md; deploy/aws/terraform/backup-vault.tf; deploy/dr/restore-clean.sh",
     "Partly", "Cloud Ops lead"),
    ("BCP", "Continuity and disaster recovery",
     "Single region, single server. Today: RPO <= 24 h, RTO <= 8 h. Warm-standby design and runbooks drafted "
     "(HA-11, BKP-10), not built, no drill. No business continuity plan for Intertec as a supplier.",
     "docs/operations/disaster-recovery.md; docs/operations/ransomware-recovery.md", "Partly", "Cloud Ops lead"),
    ("INC", "Incident and breach management",
     "Incident process for the service (severities, roles, communication) and personal data breach procedure "
     "drafted; neither approved nor exercised. Security contact and disclosure policy drafted (SEC-21, /.well-known/security.txt).",
     "docs/operations/incident-process.md; docs/policies/DPP-13-breach-procedure.md", "Partly", "Security lead"),
    ("SUPPLIER", "Supplier and sub-processor management",
     "Sub-processor list drafted in the DPA (AWS, Microsoft, Amazon Bedrock, ...). No supplier risk assessment "
     "or periodic review of the providers' attestations recorded.",
     "docs/policies/DPP-03-data-processing-agreement.md", "Partly", "Legal"),
    ("RESID", "Data location",
     "SaaS stores and processes customer data in AWS us-east-1 (USA), backups included. A dedicated installation "
     "in Azure UAE North (as run for one customer today) keeps data in the UAE, except optional AI drafting, "
     "which calls Amazon Bedrock in us-east-1 (can be turned off per tenant).",
     "docs/policies/DPP-04-data-residency.md; deploy/aws/terraform/variables.tf; deploy/azure/README.md",
     "Gap", "Cloud Ops lead"),
    ("PRIV", "Privacy programme: notices, DPA, records, DPIA",
     "PDPL assessment, DPA template, privacy notice (portal /privacy) and data residency statement drafted; "
     "none approved. No record of processing activities or DPIA template.",
     "docs/policies/DPP-01, DPP-03, DPP-04, DPP-15", "Partly", "DPO"),
    ("DSR", "Data subject rights",
     "Admin API for access, correction and erasure of a person's data, tenant-guarded; procedure drafted; no screen.",
     "backend/src/platform/data-rights/subject-requests.ts; docs/operations/data-subject-requests.md",
     "Partly", "DPO"),
    ("RET", "Retention and deletion",
     "Retention settings per record type; sweep built but off by default; tickets kept for the contract. "
     "Contract-end export and deletion with certificate built, not yet run live.",
     "docs/operations/data-retention.md; docs/operations/contract-end.md; docs/operations/data-export.md",
     "Partly", "DPO"),
    ("AI", "AI processing",
     "One AI feature (Draft with AI on problems): emails/phones redacted, human review before saving, per-tenant "
     "off switch, token budgets (backend/src/platform/ai-budget/). Processing in Amazon Bedrock us-east-1. Statement drafted (AI-08).",
     "docs/policies/AI-08-ai-data-statement.md; backend/src/modules/problems/rca-ai.ts", "Partly", "Product"),
    ("EVID", "Continuous control evidence",
     "This PR: security/evidence/collect-evidence.mjs and a monthly GitHub workflow writing a dated evidence "
     "folder (scan results, patch status, policy register, test history; access review and backups when run "
     "by an operator with access).",
     "docs/compliance/CMP-10-continuous-evidence.md; .github/workflows/evidence.yml", "Partly", "Security lead"),
    ("CERT", "Third-party certification",
     "None held by Intertec for Arcus (no ISO/IEC 27001, 27017, 27018, SOC 2, CSA STAR). The hosting providers "
     "hold their own.",
     "-", "Gap", "Management (ISMS owner)"),
    ("EXIT", "Exit and portability",
     "Full customer export in open formats (JSON, CSV, attachments, manifest with SHA-256) and contract-end "
     "deletion with certificate: built and unit-tested, not run live.",
     "docs/operations/data-export.md; docs/operations/contract-end.md", "Partly", "Cloud Ops lead"),
]

CAP_IDS = {c[0] for c in CAPABILITIES}

V_FAMILY = "Family ID and title checked against public sources; control text not reproduced. Check the official text."
V_ID = "Reference only: obtain and check the official control text."

# ---------------------------------------------------------------------------
# Frameworks. Each row:
# (control ref, ref title, requirement (our paraphrase), capabilities, status, owner, action)
# ---------------------------------------------------------------------------
FRAMEWORKS = [
    {
        "id": "CMP-03",
        "file": "CMP-03-uae-ia-regulation.md",
        "title": "UAE Information Assurance Regulation (TDRA)",
        "source": "UAE IA Regulation v1.1 (March 2020), TDRA. Official PDF linked from u.ae.",
        "verified": V_FAMILY,
        "rows": [
            ("M1", "Strategy and Planning", "Information security policy, scope, roles, management commitment",
             ["ISMS"], "Gap", "Management (ISMS owner)",
             "Write the information security policy and ISMS scope (Arcus SaaS + dedicated installations); name the ISMS owner; approve the policy set in docs/policies."),
            ("M2", "Information Security Risk Management", "Risk assessment method, register and treatment plan",
             ["RISK"], "Gap", "Security lead",
             "Create a risk register seeded from the findings in docs/policies/README.md, SEC-11 and the gaps in this matrix; review quarterly."),
            ("M3", "Awareness and Training", "Security awareness for all staff, role-based training",
             ["HR"], "Gap", "HR",
             "Annual awareness course with attendance records; secure-coding training for engineers; keep records as evidence."),
            ("M4", "Human Resources Security", "Screening, terms of employment, disciplinary process, leavers",
             ["HR"], "Gap", "HR",
             "Confirm screening, NDA and leaver steps; tie leavers to the access review (account removal within 1 working day)."),
            ("M5", "Compliance", "Legal and regulatory requirements identified, compliance reviewed",
             ["PRIV", "EVID"], "Partly", "Compliance lead",
             "This register of obligations (docs/compliance) is the start; approve the privacy drafts; schedule a yearly internal audit."),
            ("M6", "Performance Evaluation and Improvement", "Monitoring, measurement, internal audit, management review",
             ["EVID", "VULN"], "Partly", "Security lead",
             "Monthly evidence pack (CMP-10) reviewed in the operations review; add metrics: patch-within-target %, access review completion."),
            ("T1", "Asset Management", "Asset inventory, ownership, acceptable use, classification and handling",
             ["ASSET", "CLASS"], "Partly", "Engineering lead",
             "Add an information asset register (systems, data stores, owners, classification); adopt a 3-level classification."),
            ("T2", "Physical and Environmental Security", "Secure areas and equipment protection",
             ["PHYS"], "Met", "Cloud Ops lead",
             "Inherited from AWS / Azure: file their current ISO 27001 / SOC 2 reports in the evidence pack yearly. Office and laptop controls: confirm with IT."),
            ("T3", "Operations Management", "Operating procedures, change, capacity, malware, backup, logging, vulnerabilities",
             ["SDLC", "BKP", "LOG", "VULN", "ENV"], "Partly", "Cloud Ops lead",
             "Apply monitoring_enabled and the immutable backup vault; central log retention; weekly rescan of production images (PAT-03)."),
            ("T4", "Communications", "Network security, segregation, information transfer, encryption in transit",
             ["CRYPT-TRANSIT", "AUTHZ"], "Partly", "Cloud Ops lead",
             "Encrypt the CDN-to-origin hop (HTTPS origin) on AWS and Azure; document the network diagram."),
            ("T5", "Access Control", "Access policy, user lifecycle, privileges, authentication, access reviews",
             ["AUTHN", "SESS", "AUTHZ", "ACCREV", "STAFF", "AUDIT"], "Partly", "Security lead",
             "Run the first quarterly access review with collect-evidence --bff; switch STAFF_ACCESS=jit in production; write the access control policy."),
            ("T6", "Third Party Security", "Supplier security requirements, monitoring and review",
             ["SUPPLIER"], "Partly", "Legal",
             "Approve DPP-03; record a yearly review of each sub-processor's attestations. Customers will treat Intertec itself as a T6 third party: answer with this matrix."),
            ("T7", "Information Systems Acquisition, Development and Maintenance", "Security requirements, secure development, testing, cryptography",
             ["SDLC", "VULN", "PENTEST", "CRYPT-REST"], "Partly", "Engineering lead",
             "Commission an independent penetration test before go-live and yearly; apply image signing (KMS)."),
            ("T8", "Information Security Incident Management", "Incident reporting, response, evidence, lessons learned",
             ["INC", "AUDIT"], "Partly", "Security lead",
             "Approve the incident process and DPP-13; run a tabletop exercise; confirm the national CERT reporting route for government customers."),
            ("T9", "Information Systems Continuity Management", "Continuity planning, redundancy, testing",
             ["BCP", "BKP"], "Partly", "Cloud Ops lead",
             "Choose the DR option (HA-11), run a restore drill and record RPO/RTO achieved."),
            ("IAR applicability", "Scope", "Applies to UAE government entities and critical-sector entities; suppliers are reached through T6 and contracts",
             ["RESID"], "N/A", "Compliance lead",
             "Ask each in-scope customer for its IAR priority level and flow-down clauses; SaaS in us-east-1 is unlikely to be accepted for government data: offer the UAE dedicated installation."),
        ],
    },
    {
        "id": "CMP-04",
        "file": "CMP-04-dubai-desc-isr.md",
        "title": "Dubai Information Security Regulation (DESC ISR) and DESC CSP Security Standard",
        "source": "DESC Information Security Regulation, version 3 (13 domains in three classes: Governance, Operation, Assurance). DESC Cloud Service Provider (CSP) Security Standard.",
        "verified": "Domain names 1-8 and 11-13 checked against a public summary of ISR v3; domains 9 and 10 not verified. Control texts not reproduced: check against the DESC documents (desc.dubai.ae).",
        "rows": [
            ("ISR D1", "Information Security Management and Governance", "Security governance, policy, roles",
             ["ISMS"], "Gap", "Management (ISMS owner)", "As CMP-03 M1."),
            ("ISR D2", "Information and Information Assets Management", "Asset inventory, classification, handling",
             ["ASSET", "CLASS"], "Partly", "Engineering lead", "As CMP-03 T1; align the classification with Dubai Government data classification when serving a Dubai entity."),
            ("ISR D3", "Information Security Risk Management", "Risk assessment and treatment",
             ["RISK"], "Gap", "Security lead", "As CMP-03 M2."),
            ("ISR D4", "Incident and Problem Management", "Incident handling, reporting, problem management",
             ["INC"], "Partly", "Security lead", "Approve the incident process; add the DESC reporting route for Dubai government customers (confirm with DESC)."),
            ("ISR D5", "Access Control", "Identity, authentication, privilege, review",
             ["AUTHN", "SESS", "AUTHZ", "ACCREV", "STAFF", "AUDIT"], "Partly", "Security lead", "As CMP-03 T5."),
            ("ISR D6", "Operation, Systems and Communication Management", "Operations, logging, network, encryption, backup",
             ["LOG", "CRYPT-TRANSIT", "CRYPT-REST", "BKP", "VULN"], "Partly", "Cloud Ops lead", "As CMP-03 T3 and T4."),
            ("ISR D7", "Business Continuity Planning", "BCP and DR, tested",
             ["BCP"], "Partly", "Cloud Ops lead", "As CMP-03 T9."),
            ("ISR D8", "Information Systems Acquisition, Development and Management", "Secure SDLC, testing, change",
             ["SDLC", "PENTEST", "ENV"], "Partly", "Engineering lead", "As CMP-03 T7; add a staging environment."),
            ("ISR D9", "(title to confirm)", "Domain 9: title and content not verified",
             [], "N/A", "Compliance lead", "Obtain ISR v3 from DESC and complete this row."),
            ("ISR D10", "(title to confirm)", "Domain 10: title and content not verified",
             [], "N/A", "Compliance lead", "Obtain ISR v3 from DESC and complete this row (likely people or supplier security: check)."),
            ("ISR D11", "Compliance and Audit", "Regulatory compliance, audit",
             ["PRIV", "EVID"], "Partly", "Compliance lead", "As CMP-03 M5."),
            ("ISR D12", "Information Security Assurance and Performance Assessment", "Measuring control effectiveness",
             ["EVID", "PENTEST"], "Partly", "Security lead", "Monthly evidence pack; independent test yearly."),
            ("ISR D13", "Cloud Security", "Cloud-specific controls for cloud consumers and providers",
             ["RESID", "CRYPT-REST", "AUTHZ", "EXIT"], "Partly", "Cloud Ops lead",
             "Tenant isolation and export exist; data location (US) is the blocker for Dubai government use of the SaaS."),
            ("CSP", "CSP Security Standard certification", "Certification by a DESC-accredited body for cloud services to Dubai government",
             ["CERT"], "Gap", "Management (ISMS owner)", "See the CSP gap list in CMP-04-dubai-desc-isr.md."),
        ],
    },
    {
        "id": "CMP-05",
        "file": "CMP-05-abu-dhabi-adhics.md",
        "title": "Abu Dhabi government information security and ADHICS (Department of Health)",
        "source": "ADHICS (Abu Dhabi Healthcare Information and Cyber Security Standard), Department of Health Abu Dhabi; current version reported as V2 (2024). Abu Dhabi Government information security standards (issued by the Abu Dhabi digital authority).",
        "verified": "ADHICS domain list taken from public summaries (DoH FAQ: 11 domains, 692 controls in v0.9); V2 domain list not verified. Abu Dhabi Government standard: control set not obtained. Check both against the official documents.",
        "rows": [
            ("ADHICS Gov", "Governance (section A)", "Security governance committee, policy, risk, audit, reporting",
             ["ISMS", "RISK"], "Gap", "Management (ISMS owner)", "As CMP-03 M1/M2. Healthcare customers stay responsible for their own ADHICS compliance; Intertec supplies evidence as a third party."),
            ("ADHICS HR", "Human Resources Security", "Screening, training, leavers",
             ["HR"], "Gap", "HR", "As CMP-03 M3/M4."),
            ("ADHICS AM", "Asset Management", "Inventory, classification, media handling",
             ["ASSET", "CLASS"], "Partly", "Engineering lead", "As CMP-03 T1; health data must be classified as the highest class."),
            ("ADHICS PE", "Physical and Environmental Security", "Facilities",
             ["PHYS"], "Met", "Cloud Ops lead", "Inherited from the hosting provider."),
            ("ADHICS AC", "Access Control", "Identity, MFA, privilege, review",
             ["AUTHN", "AUTHZ", "ACCREV", "STAFF", "AUDIT"], "Partly", "Security lead", "As CMP-03 T5."),
            ("ADHICS OM / CM", "Operations and Communications", "Operations, logging, network, crypto, backup",
             ["LOG", "CRYPT-TRANSIT", "CRYPT-REST", "BKP", "VULN"], "Partly", "Cloud Ops lead", "As CMP-03 T3/T4."),
            ("ADHICS DP", "Data Privacy and Protection", "Protection of health information and patient privacy",
             ["PRIV", "DSR", "RET", "AI"], "Partly", "DPO",
             "Tell health customers not to put patient records in tickets (DPP-01 section 3); offer AI off for their tenants."),
            ("ADHICS TP", "Third Party Security", "Supplier controls and contracts",
             ["SUPPLIER"], "Partly", "Legal", "Approve DPP-03; be ready to sign the DoH third-party clauses the customer passes down."),
            ("ADHICS SA", "Information Systems Acquisition, Development and Maintenance", "Secure SDLC",
             ["SDLC", "PENTEST"], "Partly", "Engineering lead", "As CMP-03 T7."),
            ("ADHICS IM", "Information Security Incident Management", "Incident handling and reporting to DoH",
             ["INC"], "Partly", "Security lead", "Breach procedure must support the customer's DoH reporting deadline (check ADHICS)."),
            ("ADHICS BC", "Information Systems Continuity", "Continuity and DR",
             ["BCP", "BKP"], "Partly", "Cloud Ops lead", "As CMP-03 T9."),
            ("ADHICS Cloud", "Cloud security", "Cloud hosting conditions, data location",
             ["RESID"], "Gap", "Cloud Ops lead",
             "Health data in the SaaS would sit in the USA. Federal Law No. 2 of 2019 (ICT in health fields) restricts storing health data outside the UAE (check the article and exemptions with Legal). Offer the UAE dedicated installation only."),
            ("AD Gov ISS", "Abu Dhabi Government information security standards", "Government entity controls passed to suppliers",
             [], "N/A", "Compliance lead",
             "Obtain the current standard from the Abu Dhabi digital authority through the customer; map it when the first Abu Dhabi government customer asks. Expect the same gaps as CMP-03."),
        ],
    },
    {
        "id": "CMP-07",
        "file": "CMP-07-cbuae-outsourcing-cloud.md",
        "title": "Central Bank of the UAE: outsourcing and cloud",
        "source": "CBUAE Outsourcing Regulation for Banks (Circular 14/2021, in force 31 May 2021) and its Standards, CBUAE Rulebook.",
        "verified": "Topics checked against the Regulation's public summaries and Rulebook article titles; Article 6 data-location points from the Rulebook. Exact wording, the Standards' numbering and any later cloud guidance must be checked against the Rulebook.",
        "rows": [
            ("Reg. non-objection", "Prior notice of no-objection", "The bank obtains CBUAE no-objection before outsourcing (material outsourcing especially)",
             [], "N/A", "Customer (bank)",
             "Bank's obligation. Intertec supplies the information pack: service description, this matrix, sub-processors, locations, exit plan."),
            ("Reg. Art. 6", "Outsourcing outside the UAE", "Master system of record with confidential data kept in the UAE; confidential data not shared outside the UAE without CBUAE approval and customer consent",
             ["RESID", "AI"], "Gap", "Cloud Ops lead",
             "SaaS (us-east-1) cannot meet this. Offer only the UAE dedicated installation (Azure UAE North or the bank's own), with AI drafting off or a UAE-hosted model."),
            ("Reg. data ownership & access", "Data ownership and regulator access", "The bank keeps ownership of its data; CBUAE can access the data and the provider",
             ["EXIT", "PRIV"], "Partly", "Legal",
             "Add audit and regulator access rights to the DPA / order form for banks; export tooling exists."),
            ("Std. due diligence", "Provider due diligence", "Bank assesses the provider's capability, financial soundness and security",
             ["CERT", "PENTEST", "EVID"], "Gap", "Management (ISMS owner)",
             "No certification or independent test report to hand over today. Priority: ISO/IEC 27001 and a penetration test."),
            ("Std. contract", "Outsourcing agreement terms", "Service levels, confidentiality, data protection at least equal to the bank's, sub-outsourcing, termination",
             ["PRIV", "SUPPLIER"], "Partly", "Legal",
             "LEG-05 has no availability SLA; DPA draft not approved. Prepare a bank addendum."),
            ("Std. security", "Information security of the service", "Provider meets the bank's security standards",
             ["AUTHN", "AUTHZ", "CRYPT-REST", "CRYPT-TRANSIT", "VULN", "LOG"], "Partly", "Security lead",
             "Close the origin TLS gap and central logging before offering to banks."),
            ("Std. BCP", "Business continuity of the provider", "Tested continuity arrangements",
             ["BCP", "BKP"], "Partly", "Cloud Ops lead", "DR drill with recorded results; contractual RPO/RTO."),
            ("Std. exit", "Exit strategy", "Documented, tested exit plan per arrangement",
             ["EXIT"], "Partly", "Cloud Ops lead", "Run the export once end to end and keep the result as evidence."),
            ("Std. monitoring", "Ongoing oversight and reporting", "Bank monitors provider performance; provider reports incidents promptly",
             ["INC", "EVID"], "Partly", "Support lead", "Monthly service report and evidence pack per bank customer."),
            ("Std. register", "Outsourcing register", "Bank keeps a register of outsourcing arrangements",
             [], "N/A", "Customer (bank)", "Bank's obligation; we provide the data fields."),
        ],
    },
    {
        "id": "DPP-02",
        "file": "DPP-02-difc-adgm-ksa-data-protection.md",
        "title": "DIFC, ADGM and KSA data protection",
        "source": "DIFC Data Protection Law (DIFC Law No. 5 of 2020) and Regulations; ADGM Data Protection Regulations 2021; KSA Personal Data Protection Law (Royal Decree M/19 of 2021, amended 2023) with its Implementing Regulations and Transfer Regulations (SDAIA).",
        "verified": "Topics only. Article numbers and deadlines are deliberately not quoted except where marked; Legal must check each against the official text.",
        "rows": [
            ("DIFC DPL: processor contract", "Controller-processor contract", "Written contract with required processor terms",
             ["PRIV"], "Partly", "Legal", "DPA (DPP-03) is written to the UAE PDPL; add a DIFC/ADGM schedule (definitions, regulator, transfer clauses)."),
            ("DIFC DPL: transfers", "Transfers outside the DIFC", "Transfers only to adequate jurisdictions or with safeguards",
             ["RESID"], "Gap", "DPO", "SaaS data goes to the USA: needs safeguards (standard clauses) and a transfer assessment, or the UAE dedicated installation."),
            ("DIFC DPL: security & breach", "Security of processing; breach notification", "Appropriate security; processor tells controller without undue delay; controller tells the Commissioner",
             ["INC", "CRYPT-REST", "AUTHN"], "Partly", "DPO", "DPP-13 timeline to include the DIFC Commissioner route."),
            ("DIFC DPL: high-risk processing", "DPO / DPIA for high-risk processing", "Controllers doing high-risk processing appoint a DPO and run assessments",
             ["PRIV", "AI"], "Partly", "DPO", "Provide a DPIA input pack (data flows, AI use) to customers."),
            ("ADGM DPR: processor terms and transfers", "Processor contract; international transfers", "Similar to DIFC",
             ["PRIV", "RESID"], "Partly", "Legal", "Same schedule as DIFC; ADGM and DIFC recognise each other as adequate (check the current lists)."),
            ("ADGM DPR: breach", "Breach notification", "Notification to the Commissioner of Data Protection (72 hours reported by secondary sources; check)",
             ["INC"], "Partly", "DPO", "As DIFC."),
            ("Data subject rights (all three)", "Access, correction, erasure, objection, portability", "Support the controller to answer within the legal deadline",
             ["DSR", "EXIT"], "Partly", "DPO", "Add a screen for subject requests; record each request."),
            ("Retention (all three)", "Storage limitation", "Keep personal data no longer than needed",
             ["RET"], "Partly", "DPO", "Turn the retention sweep on per customer setting."),
            ("KSA PDPL: transfers outside the Kingdom", "Cross-border transfer", "Transfers only under the Transfer Regulations' conditions (adequacy or safeguards)",
             ["RESID"], "Gap", "DPO", "No KSA hosting. Saudi customers' data would go to the USA (SaaS) or UAE (dedicated): needs a transfer assessment and safeguards, or a KSA-hosted installation."),
            ("KSA PDPL: breach", "Breach notification to SDAIA", "Controller notifies SDAIA within 72 hours of becoming aware, where notification is required (Implementing Regulations; check)",
             ["INC"], "Partly", "DPO", "DPP-13: processor notice to the controller must leave room for the 72 hours."),
            ("KSA PDPL: records and registration", "Records of processing; registration on SDAIA's national register where required", "Controller duties",
             ["PRIV"], "Gap", "DPO", "Provide record-of-processing input per customer; no Intertec registration assessed yet."),
            ("KSA sector rules", "Sector regulators (e.g. NCA cloud controls, SAMA for banks)", "Extra hosting and security conditions per sector",
             [], "N/A", "Compliance lead", "Not assessed. Assess when a Saudi customer in a regulated sector appears."),
        ],
    },
]

# Gap list for DESC CSP certification (CMP-04).
CSP_GAPS = [
    ("ISO/IEC 27001 certification of the Arcus service", "Gap", "Management (ISMS owner)",
     "Reported by public CSP-standard summaries as a prerequisite; needs an ISMS (CMP-03 M1-M6) and a certification audit."),
    ("ISO/IEC 27017 (cloud controls) and CSA STAR Level 2", "Gap", "Management (ISMS owner)",
     "Reported as prerequisites in the same summaries; check the current DESC requirement and tier."),
    ("Compliance with DESC ISR", "Partly", "Compliance lead", "See the ISR rows: governance and risk are gaps."),
    ("Data hosted in the UAE", "Gap", "Cloud Ops lead",
     "SaaS is in us-east-1. A UAE-hosted SaaS region (Azure UAE North / AWS me-central-1) would be needed (check whether DESC requires it for the tier sought)."),
    ("Certification by a DESC-accredited body, including possible on-site inspection", "Gap", "Compliance lead",
     "Select a body; budget the audit."),
    ("Independent penetration test", "Gap", "Security lead", "Before certification audit."),
    ("Central logging, monitoring and incident reporting to DESC", "Partly", "Cloud Ops lead",
     "Apply monitoring.tf; add central log store; agree the reporting route."),
    ("Encryption in transit end to end", "Partly", "Cloud Ops lead", "HTTPS origin on both CDNs."),
    ("Tested DR with documented RPO/RTO", "Partly", "Cloud Ops lead", "HA-11 decision and drill."),
    ("Approved policy set", "Partly", "Management (ISMS owner)", "Approve the drafts in docs/policies and docs/operations."),
]

# Evidence the CMP-10 collector writes, and the controls it supports.
EVIDENCE = [
    ("repo.json", "Commit, branch and time of the collection", "always", "M5, ISR D11"),
    ("policies/policy-register.csv", "Every policy and procedure draft with its status line and version", "always", "M1, M5, ISR D1, ADHICS Gov"),
    ("scans/scan-summary.json", "Counts by severity from the secrets, dependency, IaC and static-analysis scans (and image scans when present)", "--reports or --ci", "T3, T7, ISR D6, ADHICS OM, PAT-03"),
    ("scans/raw/", "The scanners' own JSON reports, copied unchanged", "--reports or --ci", "T3, T7"),
    ("patch/patch-status.csv", "Pinned base images, scanner versions, accepted risks with expiry (expired ones flagged)", "always", "T3, T7, PAT-03"),
    ("access-review/users.csv", "Every account: profiles, status, last sign-in, flags; reviewer columns to fill", "--bff (operator, admin session)", "T5, ISR D5, ADHICS AC"),
    ("access-review/sign-in-audit.csv", "Sign-in audit entries for the period", "--bff", "T5, T8"),
    ("backups/backup-report.csv", "Backup folders per day in S3 for the period, gaps flagged", "--aws (operator, read-only)", "T3, T9, ISR D7, CBUAE BCP"),
    ("ci/ci-runs.csv", "Last CI runs on main with result", "--ci", "T7, M6"),
    ("tests/test-sessions.csv", "Test sessions recorded in docs/testing/TEST_LOG.md", "always", "T7, M6"),
    ("INDEX.md / manifest.json", "What was and was not collected, and the SHA-256 of every file", "always", "integrity of the pack"),
]
