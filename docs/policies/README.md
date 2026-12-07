# Readiness policy drafts (wave 1)

**Every document in this folder is a DRAFT.** None is approved, none is legal
advice, and none may be sent to a customer until its owner has approved it.
Each file opens with its status line and the owner who must approve it.

Facts about how Arcus runs (regions, providers, settings) were read from the
code and deployment configuration on 2026-12-03 (`main` at `711c578a`), and
each one names its source file. When the code changes, these documents must be
checked again.

**Naming rule.** Customer-facing documents say "the service-management engine"
(or "the ITSM engine"), never the upstream product's name. Internal documents
(marked *Internal*) may name it where the licence obligations need it.

| ID | Document | Audience | Approver(s) |
|---|---|---|---|
| DPP-01 | [UAE PDPL assessment](DPP-01-uae-pdpl-assessment.md) | Internal | Legal, Data Protection Officer |
| DPP-03 | [Data processing agreement and sub-processors](DPP-03-data-processing-agreement.md) | Customer | Legal, Data Protection Officer |
| DPP-04 | [SaaS data residency statement](DPP-04-data-residency.md) | Customer | Data Protection Officer, Cloud Operations lead |
| DPP-13 | [Personal data breach procedure](DPP-13-breach-procedure.md) | Internal | Data Protection Officer, Security lead |
| DPP-15 | [Privacy and cookie notice (portal)](DPP-15-privacy-cookie-notice.md) | Customer / end users | Legal, Data Protection Officer, Product |
| AI-08 | [AI data use and retention statement](AI-08-ai-data-statement.md) | Customer | Product, Legal, Data Protection Officer |
| CMP-09 | [Open-source licence review](CMP-09-open-source-licence-review.md) and [inventory](cmp-09/) | Internal | Legal (open-source), Engineering lead |
| PAT-03 | [Security patch targets](PAT-03-security-patch-targets.md) | Internal, summary for customers | Security lead |
| LIC-16 | [SKU catalogue](LIC-16-sku-catalogue.md) | Internal (Sales, Finance) | Product, Finance |
| LEG-03 | [Order form template](LEG-03-order-form-template.md) | Customer | Legal, Finance |
| LEG-05 | [Service commitments schedule](LEG-05-service-commitments-schedule.md) | Customer | Legal, Support lead, Cloud Operations lead |
| SUP-01 | [Support policy](SUP-01-support-policy.md) | Customer | Support lead, Product |
| SEC-20 | [Administrative access to the production server](SEC-20-server-access.md) | Internal | Security lead, Data Protection Officer |
| SUP-07 | [Hypercare and handover](SUP-07-hypercare-handover.md) | Customer / internal | Support lead, Delivery lead |
| DPP-08 | [Field-level encryption](DPP-08-field-encryption.md) | Customer / internal | Security lead, Data Protection Officer |
| AI-13 | [AI model change notices](AI-13-ai-model-change-notices.md) | Customer | Product, Security lead |
| DPP-11 | [Just-in-time staff access](DPP-11-staff-access.md) (wave 2) | Internal; §6 customer summary | Data Protection Officer, Security lead, Cloud Operations lead |
| SEC-21 | [Vulnerability disclosure policy](SEC-21-vulnerability-disclosure.md) (wave 2) | Public | Security lead, Legal |
| SEC-23 | [Security questionnaire answer pack](SEC-23-security-questionnaire-pack.md) (wave 2) | Customer | Security lead, Legal (§I, §J) |
| AI-14 | [Responsible AI statement (UAE)](AI-14-responsible-ai-statement.md) (wave 2) | Customer | Product, Legal, Data Protection Officer |
| PAT-01 | [Release policy](PAT-01-release-policy.md) (wave 2) | Internal | Engineering lead, Product (Cloud Operations lead for §5) |
| PAT-02 | [Versioning and support window](PAT-02-versioning-and-support-window.md) (wave 2) | Customer | Product, Support lead |
| PAT-08 | [Release and upgrade notes](PAT-08-release-and-upgrade-notes.md) (wave 2) | Internal; release notes go to customers | Product |
| SUP-04 | [Support in English and Arabic](SUP-04-bilingual-support.md) (with Arabic templates) | Customer | Support lead, Product, native Arabic reviewer |
| SUP-12 | [End-of-life policy for versions, editions and offerings](SUP-12-end-of-life-policy.md) | Customer | Product, Support lead, Finance, Legal |

## Findings that need a decision before launch

These come up in several documents. They are facts about the system today,
not proposals:

1. **SaaS customer data is hosted in the United States, not the UAE.** The
   SaaS production stack runs in AWS `us-east-1` (N. Virginia):
   `deploy/aws/terraform/variables.tf`, `deploy/aws/README.md`. That includes
   the database, attachments, backups (S3, 90 days) and disk snapshots (14).
   See DPP-01 and DPP-04.
2. **AI drafting sends text to Amazon Bedrock in `us-east-1`, for both
   installations.** That includes IRAOPS, whose data otherwise stays in Azure
   UAE North (`deploy/azure/scripts/init-settings.ps1`). See AI-08 and DPP-04.
3. **Application logs, including the full redacted text sent to the AI, are
   kept on the server's disk with no retention limit.** No log rotation is
   configured, and the logs go into the 14-day disk snapshots. See AI-08 and
   DPP-01.
4. **The ITSM engine is AGPL-3.0, and the engine image also contains CKEditor 5
   (GPL-2.0-or-later unless licensed commercially).** Deployed customers receive
   that image, so the source must be offered. See CMP-09.
5. **The CDN reaches the server over plain HTTP** on both installations
   (`deploy/aws/terraform/cdn.tf`: `origin_protocol_policy = "http-only"`;
   `deploy/azure/terraform/frontdoor.tf`: `forwarding_protocol = "HttpOnly"`).
   Only the CDN can reach the origin, but the traffic is not encrypted on that
   hop. The DPA's security annex must not claim end-to-end TLS until this is
   fixed. See DPP-01 and DPP-03.
6. **There is no published privacy notice.** A draft page is now at `/privacy`
   in the portal (DPP-15). Its text must be approved before go-live.

## Regenerating the licence inventory

```
node security/licence-inventory.mjs
```

This reads only the lock files in the repository and writes
`docs/policies/cmp-09/licence-inventory.csv` and `licence-summary.json`.
