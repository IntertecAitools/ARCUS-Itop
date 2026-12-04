# IMP-07 — Integration catalogue

**Status: DRAFT — effort figures need confirmation by the Delivery lead and
Pre-sales before they are quoted.** Version 0.1, 2026-12-04, from the code on
`main` (`0e494ffe`) and `docs/product/12-integrations.md`.

*Customer-facing once approved* (it names no internal components). Every
standard connector Arcus Service Desk offers, whether it is ready, and the
implementation effort to set it up for one customer, in person-days of
Intertec delivery time. Use it with the implementation packages (IMP-02) and
the quick quote (GTM-06): effort here is **on top of** the package unless
the package lists the integration as included.

## How to read it

| Status | Means |
|---|---|
| **Available** | Built, tested and supported; can be sold and configured today |
| **Available (switch on)** | Built and tested, off by default; switching it on is part of the effort |
| **Preview** | Built but not yet used with a live customer system; sell only with Delivery lead approval and a test period |
| **Via API** | No ready-made connector; integrate with the public REST API, webhooks or email. Effort is an estimate for a typical case; scope it in the design phase |
| **Planned** | Not available; do not promise dates |

Effort covers: a requirements session, configuration in the customer's
system and in Arcus, a test with the customer, a short handover note. It
does not cover the customer's own work in their systems (for example
creating an app registration), which is listed under "Customer provides".

## Catalogue

### Identity and access

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Microsoft Entra ID single sign-on** (OpenID Connect) | Staff and portal users sign in with their work account and its MFA | Available (Professional+) | 1.0 | An app registration (redirect URL, client secret), test accounts |
| **Other OpenID Connect providers** (Okta, Google, Keycloak, ADFS 2019+, UAE PASS through a broker) | As above | Available (Professional+) | 1.5 | Client registration; test accounts |
| **Authenticator-app MFA** | Built-in TOTP MFA for password sign-in | Available | 0 (included) | — |
| **LDAP / Active Directory sign-in** | Password sign-in checked against the directory | Preview | 2.0 | Read-only bind account, LDAPS certificate, test accounts |
| **People sync from Entra ID / Active Directory** | Keeps people and organisations in step with the directory | Via API / sync source (Enterprise) | 3.0 | Export or API access to the directory; field mapping sign-off |

### Email and collaboration

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Outgoing mail (SMTP / Microsoft 365)** | Notifications, approvals, password resets | Available | 0.5 (included in every package) | Relay or mailbox with SMTP AUTH; SPF/DKIM for the sender domain |
| **Email to ticket — Microsoft 365** (IMAP with OAuth) | Emails to the support mailbox become tickets; replies thread onto them | Available | 1.0 | Mailbox; app registration with IMAP access to that mailbox |
| **Email to ticket — other IMAP servers** | As above, with an app password | Available | 0.5 | Mailbox and credentials |
| **Microsoft Teams** | Channel notifications; approve requests and raise requests from a Teams bot | Preview (switch on) | 2.0 | Teams admin to register the bot and approve the app |
| **Slack** | Notifications to channels | Via API (webhooks to a Slack workflow) | 1.5 | Slack workflow / incoming webhook |
| **Microsoft Graph mail** (instead of IMAP/SMTP) | — | Planned | — | — |

### Monitoring and events

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Event intake endpoint** (generic HTTPS JSON) | Alerts become incidents; repeats of the same alert are grouped onto one incident; alert storms are queued | Available (switch on) | 1.0 for the first tool | Network path from the tool; alert rules |
| **Zabbix** | Alerts via a Zabbix media type posting to the event endpoint | Available (via event endpoint) | 1.5 | Zabbix admin; trigger-to-service mapping |
| **Prometheus Alertmanager** | Webhook receiver to the event endpoint | Available (via event endpoint) | 1.0 | Alertmanager config access |
| **Nagios / Icinga** | Notification command posting to the event endpoint | Available (via event endpoint) | 1.5 | Admin access; host/service mapping |
| **Azure Monitor / AWS CloudWatch** | Action group / SNS to the event endpoint | Available (via event endpoint) | 1.5 | Cloud admin |
| **SolarWinds, PRTG, Datadog, Dynatrace** | Their webhook notification to the event endpoint | Via API | 2.0 each | Admin access; payload mapping sign-off |
| **SIEM export** (Splunk, Microsoft Sentinel, QRadar, syslog) | Security events from Arcus (sign-ins, MFA, admin changes, staff access) sent to the SIEM | Available (switch on) | 1.0 | SIEM collector endpoint |

### Configuration data (CMDB)

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Import wizard** (CSV / Excel) | One-off and repeated loads of people, organisations, teams, locations, CIs, software | Available | Part of migration (IMP-04 templates) | Source extracts |
| **Sync sources** | Scheduled-style loads from another system's export with reconciliation and an obsolete policy | Available (Enterprise; runs started from the screen) | 2.0 per source | Regular export file or feed |
| **Microsoft Intune / SCCM devices** | PCs and laptops from the device manager | Via API / sync source | 3.0 | Export or Graph API access |
| **VMware vCenter** | Virtual machines and hosts | Via API / sync source | 3.0 | Read-only account or export |
| **Cloud and on-premises discovery** | Automatic discovery agent / scanner | Planned | — | — |

### Other ITSM and DevOps tools

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Jira (Software or Service Management)** | Create a linked Jira issue from an incident or problem; status back by webhook | Via API | 4.0 | Jira project, API token, field mapping |
| **Azure DevOps** | Create a work item from a problem or change; state back by service hook | Via API | 4.0 | Project, PAT or app, field mapping |
| **ServiceNow / another ITSM (e-bonding)** | Exchange tickets with a supplier's or parent organisation's service desk | Via API | 8.0 | The other side's API and agreement on states |
| **Customer's own systems** | Any system that can call REST or receive webhooks | Via API | 2.0–5.0 (scoped) | API access |

### Platform

| Connector | What it does | Status | Effort (days) | Customer provides |
|---|---|---|---:|---|
| **Public REST API** (OpenAPI 3.1, OAuth 2.0 client credentials, scopes, rate limits) | Read and write tickets, people, CIs from other systems | Available (switch on) | 0.5 to enable and hand over; integrations themselves per row above | Integration owner |
| **Outgoing webhooks** (signed, retried) | Notify other systems when tickets change | Available (switch on) | 0.5 per subscription | Receiving endpoint |
| **AI assistance** (Amazon Bedrock, or an on-premises model for deployed installations) | Root-cause drafts on problems | Available (Professional+) | 0.5 SaaS; 3.0 with an on-premises model (DEP-10) | Data-protection approval; GPU server for on-premises |
| **Backup to customer storage** (S3-compatible, NFS) | Daily off-server copy of backups | Available (deployed) | 0.5 | Bucket or share |

## Rules for quoting

1. Add the effort of every connector the customer wants beyond what their
   package includes (see the IMP-02 package table: mail set-up is included
   in every package).
2. "Via API" items are estimates: confirm in the design phase (IMP-01 phase
   2) and record the final scope in the integration specification.
3. Preview items: only with Delivery lead approval, a test period in
   staging, and the risk written in the RAID log.
4. Planned items: never promise; offer the "Via API" route if it fits.
5. Add 20 % contingency for customers whose systems sit behind change
   windows or third-party administrators.

## Review

| Version | Date | Change | Approved by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First catalogue | **[pending: Delivery lead, Pre-sales]** |
