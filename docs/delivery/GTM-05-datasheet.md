# Arcus Service Desk — Product datasheet

<!-- GTM-05. Status: DRAFT — needs approval by Product and Marketing; claims checked
     against the claims register (FUN-02) on 2026-12-04. Owner to confirm where the
     product web page is published and to lay this out in the brand template (two
     pages, A4). Customer-facing: never name the engine underneath. -->

**IT service management that your teams actually use — in English and Arabic, in the cloud or on your own servers.**

Arcus Service Desk brings incidents, requests, problems, changes, knowledge, service levels and your configuration database into one fast, modern workspace for agents, and a simple self-service portal for everyone else. Built and supported in the UAE by Intertec.

---

## Why Arcus

- **Bilingual by design.** Every screen in English and Arabic, with full right-to-left layout; each user picks their language.
- **Your data where you need it.** Intertec SaaS, a dedicated instance in a UAE region, or a deployed installation on your own infrastructure — same product, same features.
- **Fast.** With 50,000 tickets and 10,000 configuration items loaded, lists and records open in under half a second.
- **Secure by default.** Single sign-on with your identity provider, built-in multi-factor authentication, server-side sessions, strict customer data separation, signed releases, published vulnerability targets.
- **Ready in weeks.** Fixed-scope implementation packages, migration templates and a standard training programme.

## What's in the box

| Area | Highlights |
|---|---|
| **Incident management** | Priority from impact × urgency, duplicate detection, drafts, team queues and assignment rules, on-hold with next-action dates, major incidents with stakeholder updates, time logging |
| **Service requests and portal** | Service catalogue per customer contract, request forms (Pro), approvals by portal, staff app or email (Pro), satisfaction rating, mobile-friendly portal |
| **Email to ticket** | Microsoft 365 (OAuth) and IMAP mailboxes; replies thread onto the ticket |
| **Service levels** | TTO / TTR targets, business hours and holidays, at-risk and breach warnings, SLA dashboard with drill-down |
| **Knowledge** | Articles with peer review, publication to the portal, review dates and reader feedback |
| **Problem management** (Pro) | Problem trends over recurring incidents, root cause, known errors, AI-drafted root-cause analysis reviewed by a person |
| **Change management** (Pro) | Routine, normal and emergency changes, risk questionnaire, CAB decisions, change calendar with clashes and blackout windows, post-implementation reviews |
| **CMDB** | Servers, PCs, network devices, applications and software, with impact views; import wizard with dry run; data-quality audit (Ent) |
| **Reporting** | Dashboards, saved queries (Pro), export of any list to CSV, Excel or PDF |
| **Multiple organisations** (Ent) | Serve several client companies from one service desk, each with its own people, branding and email domains |
| **Integrations** | Public REST API (OpenAPI 3.1), signed webhooks, Microsoft Teams (preview), monitoring alerts to incidents, SIEM export |

## Editions

| | Essentials | Professional | Enterprise |
|---|:---:|:---:|:---:|
| Incidents, requests, portal, SLAs, knowledge, CMDB, import/export | ✓ | ✓ | ✓ |
| Problems, changes, approvals and forms, saved queries, AI assistance, single sign-on | — | ✓ | ✓ |
| Multiple organisations, data audit and sync, premium support | — | — | ✓ |

Full contents and limits: *Service description per edition* (LEG-04).

## Deployment and security

| | |
|---|---|
| **Hosting** | Intertec SaaS; dedicated instance (e.g. Azure UAE North); deployed on Linux VMs (RHEL / Rocky / Alma 9, Ubuntu 24.04, Debian 12) with Docker, or Kubernetes with Helm |
| **Sizing** | Small (up to 50 agents): one 4 vCPU / 8 GB server. Medium and Large: see the sizing guide |
| **Identity** | OpenID Connect SSO (e.g. Microsoft Entra ID), authenticator-app MFA, break-glass access |
| **Data protection** | TLS 1.2+, encryption at rest, nightly backups, scripted disaster recovery, data export and certified deletion at contract end, UAE PDPL assessment |
| **Assurance** | Secure development policy, threat models per component, dependency and image scanning with release gates, SBOMs and signed images, OWASP ASVS L2 self-assessment |

## Services

Implementation packages · data migration · administrator, agent and train-the-trainer courses · managed operations for deployed installations · support in English and Arabic.

---

**Talk to us:** *[OWNER: Marketing — contact address, web page URL, phone]*

*© 2026 Intertec. Arcus is a product of Intertec. Features marked (Pro) need the Professional or Enterprise edition; (Ent) needs Enterprise. Preview features are available on request.*
