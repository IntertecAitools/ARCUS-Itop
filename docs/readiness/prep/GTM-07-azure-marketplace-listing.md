# GTM-07: Microsoft Azure Marketplace — listing text and checklist

**Status: DRAFT for Marketing, Product and the Cloud Ops lead.** Nothing has
been submitted to Microsoft. Version 0.1, 2026-12-04.

*Section 3 (listing text) is customer-facing once approved. Sections 1, 2 and
4 are internal.*

**Owner:** Marketing (listing), Product (offer and plans), Finance (pricing,
payout, tax — LEG-09, LEG-11 V14), Cloud Ops / Engineering (technical
integration if transactable). **Decisions needed:** section 1. **Action:**
decide the offer type, create / verify the Partner Center account, complete
the checklist in section 4, submit for certification.

> **Check against Microsoft's current documentation before submitting.**
> Character limits, image sizes, offer types and fees below are from our
> knowledge of Partner Center and change over time. Items marked ⚑ especially.

---

## 1. Decisions

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | **Offer type** | (a) **SaaS, "Contact me"** listing: lead generation only, no billing through Microsoft; (b) **SaaS, free trial** listing that links to sign-up; (c) **SaaS, transactable** ("Sell through Microsoft"): Microsoft bills the customer; (d) **Azure Application** (solution template / managed application) that deploys the dedicated installation into the customer's own Azure subscription | **Start with (a)** — it needs no engineering and can go live in weeks. Plan (c) and/or (d) once there is demand: (c) needs a landing page with Entra ID sign-in and the SaaS Fulfillment API ⚑; (d) needs an ARM/Bicep package (we have Terraform and scripts for Azure in `deploy/azure/`, not a marketplace package) |
| D2 | Which product is listed | SaaS (hosted by Intertec) and/or the dedicated Azure installation | The listing must say plainly that **multi-tenant SaaS is hosted on AWS in the USA** and that a **dedicated installation in Azure UAE North** is available. Do not imply the SaaS runs in Azure or in the UAE |
| D3 | Microsoft incentives | Some benefits (e.g. counting toward a customer's Azure consumption commitment, co-sell status) need a transactable offer and/or the solution to run on Azure ⚑ | Ask the Microsoft partner manager which benefits apply to an offer hosted on AWS vs. an Azure Application |
| D4 | Pricing on the listing (only for c / d) | Per user (agent) per month/year; flat rate; private offers | Per agent, matching LIC-16 SKUs; use **private offers** for negotiated deals. Marketplace fee ⚑ must be in the price list cost checks (LEG-09) |
| D5 | Legal terms | Microsoft Standard Contract for marketplace, or our own Terms + DPA | Our Terms of Service + DPA (LEG-01, DPP-03) when approved; otherwise Standard Contract with our amendments |
| D6 | Trademark | | Wait for the LEG-08 clearance result before publishing the name widely |

## 2. Accounts and prerequisites

- [ ] Partner Center account for the Intertec legal entity, enrolled in the
      Microsoft AI Cloud Partner Program (formerly Microsoft Partner Network) ⚑
- [ ] Commercial marketplace programme enabled; **publisher verification**
      completed (legal entity documents, verified domain)
- [ ] Publisher display name: "Intertec" *[Legal: confirm the entity name to show]*
- [ ] For transactable offers only: payout account and **tax profile**
      (Finance; LEG-11 V14)
- [ ] For a SaaS transactable offer only: multi-tenant Entra ID app
      registration, landing page, fulfilment webhook ⚑ (engineering work, not
      built)
- [ ] Customer-lead destination (CRM, email, or Azure Table) for "Contact me"
      leads; who answers them and how fast

## 3. Listing text (draft)

> *Limits marked are Partner Center limits as we know them ⚑. Keep claims in
> line with the claims register (FUN-02): only what is built.*

**Offer name** (max 50 characters ⚑)
`Arcus Service Desk` *(18)*

**Search results summary** (max 100 characters ⚑)
`IT service management: incidents, requests, changes, SLAs and a bilingual self-service portal.` *(94)*

**Short description** (max 256 characters ⚑)
> Arcus Service Desk is IT service management software for internal IT teams
> and managed service providers. Handle incidents, requests, problems and
> changes, meet SLAs, and give users a bilingual English/Arabic self-service
> portal.

**Description** (max 5,000 characters, limited HTML ⚑)

> **Run your service desk in one place**
>
> Arcus Service Desk brings incidents, service requests, problems, changes,
> knowledge and configuration items together in a modern web application, with
> a self-service portal for the people you support.
>
> **What you get**
> * **Incident and request management** — log by portal, email or phone;
>   priority from impact and urgency; team queues and assignment rules;
>   on-hold reasons; major incidents with updates to everyone affected.
> * **Service levels** — SLAs per customer contract, business hours and
>   holidays, at-risk and breached views, and warnings before a breach.
> * **Self-service portal** — users raise and follow their requests, answer
>   request forms, approve, and search the knowledge base. English and Arabic,
>   with right-to-left layout.
> * **Problem and change management** (Professional and Enterprise) — problem
>   trends, root cause and known errors; change types, risk questions, plans,
>   CAB decisions, blackout windows and a change calendar.
> * **Approvals and request forms** (Professional and Enterprise).
> * **Knowledge base** with review and publishing.
> * **Configuration management** — CMDB with impact analysis, import from CSV or
>   Excel with a dry run, and repeated sync feeds (Enterprise).
> * **AI drafting** (Professional and Enterprise, optional) — draft a root-cause
>   analysis from linked incidents and changes, with human review before
>   saving. Can be turned off per customer.
> * **Security** — single sign-on with Microsoft Entra ID or any OpenID Connect
>   provider (Professional and Enterprise), multi-factor authentication in every
>   edition, role-based access, full change history and sign-in audit.
> * **Multiple organisations** (Enterprise) — serve several client companies
>   from one desk with separated data, for managed service providers.
> * **Integrations** — a public REST API (OAuth 2.0) with webhooks, and
>   Microsoft Teams notifications. *[Built and merged (PR #98); Product to
>   confirm they are live in production before publishing.]*
>
> **Editions**
> Essentials, Professional and Enterprise, priced per named agent. Portal users
> and requesters are free.
>
> **Hosting options**
> * **Arcus cloud (multi-tenant SaaS)** — operated by Intertec. *Customer data
>   is hosted in the United States (Amazon Web Services).*
> * **Dedicated installation in Microsoft Azure UAE North** — operated by
>   Intertec for one organisation, with data kept in the UAE (optional AI
>   drafting, if enabled, is processed in the United States).
> * **Install in your own environment** — on your servers or cloud.
>
> **Implementation and support**
> Fixed-scope implementation packages, administrator and agent training, and
> support in English and Arabic from our UAE team, with 24×7 Severity 1
> support in the Premium tier.
>
> Contact us for a demonstration.

*[Legal / DPO: check the hosting paragraph against DPP-04 and AI-08 before
publishing. Product: confirm every feature line against the release that will
be live at publication.]*

**Search keywords** (up to 3 ⚑): `ITSM`, `service desk`, `help desk`

**Categories** ⚑ (choose the closest current ones): IT & Management Tools →
IT Service Management (primary); Productivity (secondary).

**Industries** ⚑ (optional): Government; Financial services; Healthcare.

**Getting started instructions** (Contact-me offer): "Click Contact me. Our team
will arrange a demonstration and a trial tenant within [two] business days."

**Links**
| Field | Value |
|---|---|
| Privacy policy URL | `https://[service address]/privacy` (DPP-15; draft — approve first) |
| Terms of use | Our Terms of Service URL *[LEG-01 pending]* |
| Support / help link | Support portal URL *[SUP-01: Support lead to give]* |
| Useful links | Product page; agent guide; portal guide (public docs site once live, DOC-08) |

**Contacts:** Marketplace lead contact, engineering contact, support contact
*[names and emails — internal, entered in Partner Center only]*.

## 4. Media checklist ⚑

| Asset | Requirement (check ⚑) | Source | Status |
|---|---|---|---|
| Logo | Large PNG **216 × 216** px (others generated or optional) | Arcus brand | To make |
| Screenshots | Up to **5**, PNG **1280 × 720**, each with a caption | `docs/delivery/guides/img/` (sample data) — re-shoot at 1280×720, no personal data, demo tenant names only | To make |
| Videos | Up to **4**, YouTube/Vimeo link + 1280 × 720 thumbnail | Demo script GTM-01 | Optional |
| Documents | Up to [3] PDFs: datasheet, edition comparison, security overview | Marketing; SEC-23 pack (sanitised) | To make |

Suggested screenshots: (1) agent dashboard; (2) incident with SLA deadline and
case log; (3) self-service portal in Arabic (right-to-left); (4) change
calendar / CAB; (5) SLA dashboard.

## 5. Submission checklist

- [ ] D1–D6 decided
- [ ] Partner Center account, programme enrolment and publisher verification done
- [ ] Listing text approved by Product (features), Legal / DPO (hosting and
      AI statements), Marketing (tone)
- [ ] Privacy policy and terms URLs live and approved
- [ ] Media made to size
- [ ] Preview audience (internal Azure subscription IDs) set
- [ ] Submit → Microsoft certification (typically days to a couple of weeks ⚑)
- [ ] Review the preview, then "Go live"
- [ ] Leads routed to Sales; response target agreed
- [ ] Review the listing every release (features, editions, hosting)
