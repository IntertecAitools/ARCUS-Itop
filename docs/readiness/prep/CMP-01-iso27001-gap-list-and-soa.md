# CMP-01: ISO/IEC 27001:2022 — gap list and draft Statement of Applicability

**Status: DRAFT for the ISMS owner (management) and the Security lead.** Not a
certification opinion. Version 0.1, 2026-12-04, from `main` at `4cf86b5a`.

*Internal.* A Statement of Applicability (SoA) is normally shared with the
certification body and, on request, with customers under NDA; this draft must
not be shared until the ISMS owner approves it.

**Owner:** ISMS owner (a management role to be named) with the Security lead.
**Decisions needed:** section 1. **Action:** name the ISMS owner, approve the
scope, pick a certification body and (optionally) a consultant, then work the
gap list in section 3.

Statuses and capability IDs (`ISMS`, `AUTHN`, `BKP` …) are the same as in the
compliance register (`docs/compliance/README.md`, PR #95), so the two stay in
step. **Control numbers and short titles must be checked against a purchased
copy of ISO/IEC 27001:2022 and ISO/IEC 27002:2022**; the "What it asks" column
is our own summary, not the standard's text.

---

## 1. Decisions for the ISMS owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | **ISMS scope** | "The design, development, operation and support of the Arcus Service Desk SaaS and software, by Intertec [legal entity], from [office location(s)], hosted on AWS and Microsoft Azure." Keep the rest of Intertec out of scope at first; that makes the first audit smaller |
| D2 | Name the ISMS owner and the Compliance lead (proposed in PR #95) | Needed for clauses 5.1 and 5.3 |
| D3 | Target dates | Stage 1 audit ≈ 4–6 months after the ISMS starts running; Stage 2 after at least one internal audit and one management review (≈ 3 months of records). Realistic certificate: Q3 2027 |
| D4 | Consultant or not | A consultant for policies and the internal audit shortens the time; the internal audit must be independent of the people who built the ISMS |
| D5 | Certification body | Accredited (e.g. by UKAS, ANAB or EIAC, the Emirates International Accreditation Centre). Ask for 3 quotes. Check the body can also certify 27017/27018 (CMP-02) in the same audit |
| D6 | Risk method | Asset/threat/vulnerability or scenario-based; 5×5 likelihood × impact; risk acceptance by the ISMS owner. Template to be made |

## 2. Clauses 4–10 (the management system) — gap list

These are mandatory; nothing here exists today (`ISMS` = Gap).

| Clause | What it asks (summary) | Today | Gap / action | Owner |
|---|---|---|---|---|
| 4.1–4.2 | Context, interested parties and their requirements | Requirements are scattered in policy drafts and the compliance register (UAE IA, DESC, CBUAE, PDPL) | Write a one-page context and interested-parties register; reuse PR #95 register for legal requirements | ISMS owner |
| 4.3 | Scope | None | Approve D1 | ISMS owner |
| 4.4 | Establish the ISMS | None | The documents below | ISMS owner |
| 5.1–5.3 | Leadership, information security policy, roles | No policy; roles proposed only in drafts (Security lead, DPO, Cloud Ops lead …) | Top-level information security policy signed by management; RACI with named people | Management |
| 6.1 | Risk assessment and treatment, SoA | No risk register (`RISK` = Gap) | Risk method (D6), asset-based risk register, treatment plan, this SoA approved | Security lead |
| 6.2 | Objectives and plans | None | 4–6 measurable objectives (e.g. criticals fixed in 7 days 100 %, access review quarterly) | ISMS owner |
| 6.3 | Planning of changes to the ISMS | None | Short procedure | Compliance lead |
| 7.1–7.3 | Resources, competence, awareness | No training records (`HR` = Gap) | Competence matrix; yearly awareness training with records | HR, Security lead |
| 7.4 | Communication | Partly (incident and breach procedures say who tells whom) | Communication plan table | Compliance lead |
| 7.5 | Documented information | Docs live in git with history (good evidence of control); 26 of 29 policy docs still draft | Document control procedure: owner, approval, review date. Approve the drafts | Compliance lead |
| 8.1–8.3 | Operate, do risk assessments, treat risks | Security operations exist in CI and runbooks | Run the risk assessment at planned intervals and on change | Security lead |
| 9.1 | Monitoring and measurement | CMP-10 evidence collector (PR #95) gives monthly data | Define metrics against 6.2 objectives | Compliance lead |
| 9.2 | Internal audit | None | Audit programme; first internal audit before Stage 1, by someone independent | ISMS owner |
| 9.3 | Management review | None | At least one minuted review before Stage 2 | Management |
| 10.1–10.2 | Improvement, nonconformity and corrective action | Bugs and scan findings tracked in GitHub; no ISMS register | Corrective-action log (can be a GitHub label / project) | Compliance lead |

## 3. Draft Statement of Applicability (Annex A, 93 controls)

Legend — **Appl.**: Y = applicable, N = excluded (with reason).
**Status**: Met / Partly / Gap as in PR #95. **Reason for inclusion**: R =
risk assessment, L = legal/contract requirement, B = best practice (all will be
R once the risk assessment exists).

### 3.1 Organisational controls (5.x)

| ID | Control (short title) | Appl. | Reason | Today (capability) | Status | Action | Owner |
|---|---|---|---|---|---|---|---|
| 5.1 | Policies for information security | Y | L,R | Policy drafts only | Gap | Top-level policy + topic policies, approved and reviewed yearly | Security lead |
| 5.2 | Roles and responsibilities | Y | R | Roles named in drafts | Partly | RACI with named people | ISMS owner |
| 5.3 | Segregation of duties | Y | R | PR + review; pipeline manual approval | Partly | Write down who may approve releases and access; avoid self-approval | Engineering lead |
| 5.4 | Management responsibilities | Y | R | — | Gap | Management commitment in policy; review minutes | Management |
| 5.5 | Contact with authorities | Y | L | Breach procedure names UAE data office | Partly | List of authorities (TDRA/aeCERT, data office, police) and when to call | Security lead |
| 5.6 | Contact with special interest groups | Y | B | — | Gap | Subscribe to advisories (aeCERT, vendor feeds); record membership | Security lead |
| 5.7 | Threat intelligence | Y | R | Dependency/image scanners' advisory feeds | Partly | Short process: sources, who reads, how acted on | Security lead |
| 5.8 | Information security in project management | Y | R | Security review and scans in CI; PR template | Partly | Security checklist in the project/feature template | Engineering lead |
| 5.9 | Inventory of information and assets | Y | R | Terraform, SBOM, licence inventory (`ASSET`) | Partly | Information-asset register with owners and classification | Engineering lead |
| 5.10 | Acceptable use of information and assets | Y | R | — | Gap | Acceptable use policy signed by staff | HR |
| 5.11 | Return of assets | Y | R | — | Gap | Leaver checklist | HR |
| 5.12 | Classification of information | Y | R | None (`CLASS`) | Gap | 3–4 level scheme; customer data = confidential | Security lead |
| 5.13 | Labelling of information | Y | R | — | Gap | Labelling rule for documents (headers already say Internal / Customer-facing) | Security lead |
| 5.14 | Information transfer | Y | R | TLS to edge; export with SHA-256 manifest | Partly | Transfer rules; fix CDN-origin plain HTTP | Cloud Ops lead |
| 5.15 | Access control | Y | R | Roles, tenant isolation, admin guard (`AUTHZ`) | Partly | Written access control policy | Security lead |
| 5.16 | Identity management | Y | R | Named accounts, SSO, disable on leave | Partly | Joiner/mover/leaver procedure for staff and operators | Security lead |
| 5.17 | Authentication information | Y | R | MFA, hashed reset tokens, sealed sessions (`AUTHN`) | Met | Document password/secret rules | Engineering lead |
| 5.18 | Access rights | Y | R | Access review export exists, never run (`ACCREV`) | Partly | Run quarterly review, keep records | Security lead |
| 5.19 | Information security in supplier relationships | Y | R | Sub-processor list (`SUPPLIER`) | Partly | Supplier policy and risk tiering | Legal |
| 5.20 | Addressing security within supplier agreements | Y | R | Provider standard terms | Partly | Check AWS/Microsoft/other terms; DPAs signed | Legal |
| 5.21 | ICT supply chain security | Y | R | SBOM, image scanning, signing built | Partly | Apply image-signing KMS; dependency policy | Engineering lead |
| 5.22 | Monitoring and review of supplier services | Y | R | — | Gap | Yearly review of AWS/Azure/Bedrock/Microsoft 365 attestations | Legal, Cloud Ops lead |
| 5.23 | Information security for use of cloud services | Y | R | Hosting design documented | Partly | Cloud services policy (shared responsibility, exit) | Cloud Ops lead |
| 5.24 | Incident management planning and preparation | Y | R | Incident process and breach procedure drafted (`INC`) | Partly | Approve; exercise once | Security lead |
| 5.25 | Assessment and decision on events | Y | R | Severities defined | Partly | Triage criteria for security events | Security lead |
| 5.26 | Response to incidents | Y | R | Drafted | Partly | As 5.24 | Security lead |
| 5.27 | Learning from incidents | Y | R | Post-incident report in incident process | Partly | Keep a lessons-learned log | Security lead |
| 5.28 | Collection of evidence | Y | R | Sign-in audit, change history, logs | Partly | Evidence-handling note (preserve, hash, chain of custody) | Security lead |
| 5.29 | Information security during disruption | Y | R | DR plan, ransomware runbook (`BCP`) | Partly | Keep security controls in the DR design; drill | Cloud Ops lead |
| 5.30 | ICT readiness for business continuity | Y | R | RPO ≤ 24 h, RTO ≤ 8 h, no drill | Partly | Restore test and DR drill with records | Cloud Ops lead |
| 5.31 | Legal, statutory, regulatory and contractual requirements | Y | L | Compliance register (PR #95), DPA, PDPL assessment | Partly | Keep register current; approve drafts | Legal |
| 5.32 | Intellectual property rights | Y | L | Open-source licence review (CMP-09) | Partly | Resolve AGPL source offer and CKEditor licence | Legal |
| 5.33 | Protection of records | Y | L | Git history; audit log 365 days; retention settings | Partly | Records retention schedule | Compliance lead |
| 5.34 | Privacy and protection of PII | Y | L | PDPL assessment, DPA, privacy notice (`PRIV`) | Partly | Approve; record of processing; DPIA template | DPO |
| 5.35 | Independent review of information security | Y | R | Internal code review only (`PENTEST`) | Gap | Independent pen test (SEC-17); internal audit | Security lead |
| 5.36 | Compliance with policies, rules and standards | Y | R | CI gates enforce some rules | Partly | Periodic compliance checks by managers | Compliance lead |
| 5.37 | Documented operating procedures | Y | R | Runbooks in `docs/operations`, `deploy/*/README.md` | Partly | Approve and review dates | Cloud Ops lead |

### 3.2 People controls (6.x)

| ID | Control | Appl. | Reason | Today | Status | Action | Owner |
|---|---|---|---|---|---|---|---|
| 6.1 | Screening | Y | R | Not evidenced (`HR`) | Gap | Background checks for staff with production access | HR |
| 6.2 | Terms and conditions of employment | Y | R | Not evidenced | Gap | Security clause in contracts | HR |
| 6.3 | Awareness, education and training | Y | R | None recorded | Gap | Yearly training + phishing awareness, records | HR, Security lead |
| 6.4 | Disciplinary process | Y | R | Not evidenced | Gap | Reference in HR policy | HR |
| 6.5 | Responsibilities after termination | Y | R | — | Gap | Leaver checklist; NDA survives | HR |
| 6.6 | Confidentiality or non-disclosure agreements | Y | R | Not evidenced | Gap | NDA for staff and contractors | Legal |
| 6.7 | Remote working | Y | R | Support may access remotely with MFA | Partly | Remote working policy | Security lead |
| 6.8 | Information security event reporting | Y | R | — | Gap | How staff report events; SEC-21 covers outsiders (PR #93) | Security lead |

### 3.3 Physical controls (7.x)

Hosting is AWS and Azure: data-centre controls are **inherited** from the
providers and evidenced by their ISO 27001 / SOC 2 reports (`PHYS` = Met).
Intertec offices are in scope only for laptops and paper.

| ID | Control | Appl. | Reason | Today | Status | Action | Owner |
|---|---|---|---|---|---|---|---|
| 7.1 | Physical security perimeters | Y | R | Provider (inherited); office | Partly | Record inheritance; office perimeter note | Facilities |
| 7.2 | Physical entry | Y | R | As 7.1 | Partly | As 7.1 | Facilities |
| 7.3 | Securing offices, rooms and facilities | Y | R | Office | Gap | Office security note | Facilities |
| 7.4 | Physical security monitoring | Y | R | Provider | Partly | Record inheritance | Facilities |
| 7.5 | Protecting against physical and environmental threats | Y | R | Provider | Met | Record inheritance | Cloud Ops lead |
| 7.6 | Working in secure areas | N | — | No secure areas operated by Intertec | — | Exclusion reason: no data centre or secure room in scope | — |
| 7.7 | Clear desk and clear screen | Y | R | — | Gap | Policy; laptop screen lock via device management | Security lead |
| 7.8 | Equipment siting and protection | Y | R | Provider | Met | Record inheritance | Cloud Ops lead |
| 7.9 | Security of assets off-premises | Y | R | Laptops | Gap | Laptop encryption and device management | IT |
| 7.10 | Storage media | Y | R | Provider media; laptops | Partly | Removable-media rule | IT |
| 7.11 | Supporting utilities | Y | R | Provider | Met | Record inheritance | Cloud Ops lead |
| 7.12 | Cabling security | Y | R | Provider | Met | Record inheritance | Cloud Ops lead |
| 7.13 | Equipment maintenance | Y | R | Provider; laptops | Partly | Laptop patching evidence | IT |
| 7.14 | Secure disposal or re-use of equipment | Y | R | Provider media; laptops | Partly | Laptop wipe procedure | IT |

### 3.4 Technological controls (8.x)

| ID | Control | Appl. | Reason | Today | Status | Action | Owner |
|---|---|---|---|---|---|---|---|
| 8.1 | User endpoint devices | Y | R | Not evidenced | Gap | Device management, disk encryption, EDR on staff laptops | IT |
| 8.2 | Privileged access rights | Y | R | Admin guard; operator JIT built, off (`STAFF`) | Partly | Turn on JIT; list privileged accounts; review quarterly | Cloud Ops lead |
| 8.3 | Information access restriction | Y | R | Tenant isolation, role profiles (`AUTHZ`) | Met | Keep e2e tenancy tests | Engineering lead |
| 8.4 | Access to source code | Y | R | GitHub; **the repository is public** | Partly | Decide: make private, or accept with a rule that no secrets/internal data go in | Engineering lead |
| 8.5 | Secure authentication | Y | R | MFA, SSO, rate limits (`AUTHN`) | Met | — | Engineering lead |
| 8.6 | Capacity management | Y | R | Performance tests and targets (PRF, PR #92) | Partly | Alarms applied; capacity review | Cloud Ops lead |
| 8.7 | Protection against malware | Y | R | Image scanning; uploads served as opaque bytes | Partly | Decide on upload malware scanning; laptop EDR | Security lead |
| 8.8 | Management of technical vulnerabilities | Y | R | CI scanning, PAT-03 targets (`VULN`) | Partly | Scheduled rescans of production; tracker reporting | Security lead |
| 8.9 | Configuration management | Y | R | Infrastructure as code; config in git | Partly | Baseline hardening standard for server and containers | Cloud Ops lead |
| 8.10 | Information deletion | Y | L | Retention sweep (off), contract-end deletion with certificate (`RET`) | Partly | Turn on; run live once | DPO |
| 8.11 | Data masking | Y | R | AI redaction of emails/phones; no production data in dev | Partly | Masking rule for support exports | Engineering lead |
| 8.12 | Data leakage prevention | Y | R | CSV formula defusing; scoped exports | Partly | DLP decision for staff mail/laptops | Security lead |
| 8.13 | Information backup | Y | R | Daily, 90 days, S3 versioned (`BKP`) | Partly | Restore test records; immutable vault applied | Cloud Ops lead |
| 8.14 | Redundancy of information processing facilities | Y | R | Single server, single region | Gap | Warm standby (HA-11) or documented risk acceptance | Cloud Ops lead |
| 8.15 | Logging | Y | R | Sign-in audit, change history, container logs (`AUDIT`, `LOG`) | Partly | Central log store; protect logs from tampering | Cloud Ops lead |
| 8.16 | Monitoring activities | Y | R | Alarms written, not applied | Partly | Apply monitoring; security alerting | Cloud Ops lead |
| 8.17 | Clock synchronisation | Y | R | Cloud provider time service (default) | Met | Note it | Cloud Ops lead |
| 8.18 | Use of privileged utility programs | Y | R | Server shell access via cloud console | Partly | Restrict and log shell/SSM sessions | Cloud Ops lead |
| 8.19 | Installation of software on operational systems | Y | R | Only via pipeline with approval (`SDLC`) | Met | — | Engineering lead |
| 8.20 | Networks security | Y | R | Origin reachable from CDN only; private engine network | Partly | Encrypt CDN-origin hop | Cloud Ops lead |
| 8.21 | Security of network services | Y | R | CDN TLS, HSTS (PR #93) | Partly | As 8.20 | Cloud Ops lead |
| 8.22 | Segregation of networks | Y | R | Docker networks; engine and DB not public | Partly | Document; separate staging when applied | Cloud Ops lead |
| 8.23 | Web filtering | Y | R | — | Gap | Decide for staff laptops (may be accepted risk) | IT |
| 8.24 | Use of cryptography | Y | R | At rest and in transit (`CRYPT-*`) | Partly | Cryptography policy; key management (KMS) | Security lead |
| 8.25 | Secure development life cycle | Y | R | PR, CI, scans, release policy (`SDLC`) | Met | Approve PAT-01 | Engineering lead |
| 8.26 | Application security requirements | Y | R | ASVS L2 self-assessment (SEC-11) | Partly | ASVS as the requirement baseline | Engineering lead |
| 8.27 | Secure system architecture and engineering principles | Y | R | BFF pattern, deny-by-default guard | Partly | Write the principles down | Engineering lead |
| 8.28 | Secure coding | Y | R | Review, Semgrep, tests | Met | Secure coding guideline | Engineering lead |
| 8.29 | Security testing in development and acceptance | Y | R | CI tests, e2e journeys, scans | Partly | Add independent test (SEC-17) | Security lead |
| 8.30 | Outsourced development | Y | R | AI-assisted development in-house; no outsourcing recorded | Partly | If contractors are used: contract clauses | Engineering lead |
| 8.31 | Separation of development, test and production | Y | R | No staging (`ENV`) | Partly | Apply staging | Cloud Ops lead |
| 8.32 | Change management | Y | R | PR + approval + rollback | Met | — | Engineering lead |
| 8.33 | Test information | Y | R | Demo data only; no production copies | Met | Note rule in policy | Engineering lead |
| 8.34 | Protection of information systems during audit testing | Y | R | — | Gap | Rules for audit/pen-test access (SEC-17 part D) | Security lead |

### 3.5 Summary

| Theme | Controls | Met | Partly | Gap | Excluded |
|---|---|---|---|---|---|
| 5 Organisational | 37 | 1 | 27 | 9 | 0 |
| 6 People | 8 | 0 | 1 | 7 | 0 |
| 7 Physical | 14 | 4 | 6 | 3 | 1 |
| 8 Technological | 34 | 8 | 22 | 4 | 0 |
| **Total** | **93** | **13** | **56** | **23** | **1** |

*[Recount after edits.]* Only 7.6 is proposed as excluded. Most "Partly" items
are written-down policy and records, not technology.

## 4. Order of work (suggested)

1. Weeks 1–2: D1–D6; information security policy; risk method; asset register.
2. Weeks 3–6: risk assessment; approve the 26 draft policies; HR controls
   (6.x) with HR; supplier review.
3. Weeks 6–10: apply the built-but-off technical items (monitoring, immutable
   backups, JIT, image signing, staging) — each needs its own Cloud Ops
   approval; first access review; restore test; incident exercise; pen test.
4. Weeks 10–14: internal audit; management review; corrective actions.
5. Then Stage 1, fix findings, Stage 2.
