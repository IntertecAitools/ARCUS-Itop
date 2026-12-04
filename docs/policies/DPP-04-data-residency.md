# DPP-04: Arcus SaaS data residency statement

**Status: DRAFT — needs approval by the Data Protection Officer and the Cloud
Operations lead (Legal to review the wording).** Do not publish while the
"Today" column says data leaves the UAE without a decision recorded in DPP-01.

*Customer-facing once approved.* Version 0.1, 2026-12-03. Every row names the
configuration it was read from, so it can be checked again before publishing.

---

## Summary

> **Today, Arcus SaaS stores and processes customer data in the United States
> (Amazon Web Services, us-east-1), not in the UAE.** Optional AI drafting
> also runs in the United States. Intertec-operated installations in Azure UAE
> North keep their data in the UAE, except optional AI drafting.

*[Drafting note: if SaaS moves to a UAE region before launch, rewrite this
summary and the table below. A statement that over-claims UAE residency would
be misleading.]*

## Where each kind of data lives

### Arcus SaaS (production)

| Data | Location today | Leaves the UAE? | Retention | Source |
|---|---|---|---|---|
| Customer data: records, tickets, CMDB, accounts, the engine's database | AWS EC2 and EBS, **us-east-1 (USA)** | **Yes** | Until the customer deletes it, or the end of the subscription plus the export period | `deploy/aws/terraform/variables.tf`, `server.tf` |
| Attachments and files | Same server disk, us-east-1 | **Yes** | As above | `docker/docker-compose.prod.yml` |
| Daily backups (database dump and files) | Amazon S3, us-east-1 | **Yes** | 90 days | `deploy/aws/terraform/variables.tf` (`backup_retention_days`), `deploy/aws/README.md` |
| Disk snapshots | Amazon EBS snapshots, us-east-1 | **Yes** | 14 days | `deploy/aws/terraform/server.tf` (DLM policy) |
| Application and web-server logs (IP address, user, URL, AI audit lines) | Server disk, us-east-1 | **Yes** | **No limit set today** (see note 1) | `docker/docker-compose.prod.yml` (no log rotation) |
| Deployment logs (no customer data expected) | CloudWatch Logs, us-east-1 | Yes | Per log group setting | `deploy/aws/terraform/pipeline.tf` |
| Secrets and settings | AWS Systems Manager Parameter Store (KMS-encrypted), us-east-1 | Yes | — | `deploy/aws/terraform/server.tf` |
| Delivery to the browser | Amazon CloudFront, global edge | In transit through the nearest edge location; static files cached | — | `deploy/aws/terraform/cdn.tf` |
| AI drafting ("Draft with AI", optional) | Amazon Bedrock, **us-east-1 (USA)** | **Yes** | See AI-08 | `deploy/aws/scripts/init-settings.ps1` |
| Outgoing and incoming email | Microsoft 365 (Intertec's tenant) | **[to confirm the tenant's data location]** | Per mailbox policy | `deploy/aws/README.md` "Mail" |

### Intertec-operated installation on Azure (IRAOPS)

| Data | Location today | Leaves the UAE? | Retention |
|---|---|---|---|
| Customer data, attachments, logs | Azure VM and managed disks, **UAE North** | No | As SaaS. Logs: no limit set |
| Backups | Azure Storage (`daily`) and the Recovery Services vault, UAE North | No | 90 days (Storage); 14 days (VM backups) |
| Secrets | Azure Key Vault, UAE North | No | — |
| Delivery to the browser | Azure Front Door, global edge | In transit | — |
| Software images (no customer data) | Pulled from AWS ECR, us-east-1 | Software only | — |
| AI drafting (optional) | Amazon Bedrock, **us-east-1 (USA)** | **Yes** | See AI-08 |

Source: `deploy/azure/README.md`, `deploy/azure/scripts/init-settings.ps1`.

### Deployed (customer-run) installations

All data stays where the customer installs the product. AI drafting is off
until the customer configures a provider, and the customer chooses its region.
Licence activation and usage reports sent to Intertec carry installation and
usage counts, not customer records (to be confirmed, DPP-01 §2).

## Notes

1. **Logs.** Container logs on the server are not rotated today, so they are
   kept indefinitely and are also captured in disk snapshots. Cloud Operations
   is to set a limit (proposed: 30 days) before this statement is published.
   Then replace "No limit set" with that figure.
2. **Support access.** Intertec support staff may view customer data remotely
   from wherever they work, only to resolve a ticket the customer raised,
   using named, MFA-protected accounts. *[Legal: state staff locations if
   customers require it.]*
3. **Edge network.** CDNs end TLS at the edge location nearest the user and
   may cache static application files (not customer records) there.
4. **What would make SaaS UAE-resident.** Moving production, backups and logs
   to an in-country region (AWS me-central-1 or Azure UAE North), and either
   a UAE-region AI endpoint or AI turned off for UAE-resident tenants. Per
   tenant, `RCA_AI_DISABLED_TENANTS` already turns AI off.

## Change log

| Date | Change |
|---|---|
| 2026-12-03 | First draft from the configuration at `711c578a` |
