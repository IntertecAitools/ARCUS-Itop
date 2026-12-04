# GTM-02 — Presales training and competitive battlecard

**Status:** draft for Sales, Pre-sales and Product review · **Owner:** Pre-sales lead · **Audience:** internal only — never send the battlecard to a customer

> **Rules for every claim**
> 1. Say only what the product does today. The source of truth is the feature catalogue (`docs/product/09-features.md`), the edition table (`backend/src/platform/licensing/editions.ts`) and the claims register (**FUN-02**). If it is not marked ✅ Built there, it is not a claim.
> 2. Never name the engine underneath Arcus Service Desk to a customer.
> 3. **Competitor statements in this document are unverified** unless a source is given. Each is marked **[verify]**: check the vendor's current public material before using it, and prefer asking the customer a question over making a statement about a competitor. Never say anything negative about a competitor that you cannot show from a public source.
> 4. This repository is public on GitHub. Keep competitor material factual and neutral; nothing here should embarrass us if a competitor reads it.

---

## Part 1 — Presales training outline

Two days for a new pre-sales consultant or account executive, then a certification. Run by the pre-sales lead with a product manager (day 1 morning) and a delivery lead (day 2 morning).

### Day 1 — The product and how to show it

| Time | Module | Content | Materials | Exercise |
|---|---|---|---|---|
| 09:00 | 1. Why Arcus | Who buys it (mid-size IT teams and IT service providers in the region), the problems it solves, the three editions, SaaS or dedicated installation | 01-product, 09-features "At a glance" | Explain Arcus in 60 seconds to the group |
| 10:00 | 2. Editions, limits and licensing | What each edition adds; CI, AI and storage limits and packs; named vs concurrent agents; requesters are free; licence types (subscription, perpetual for dedicated, non-production, evaluation); warnings at 80 % / 100 % and read-only rather than shut-off | LIC-16, GTM-06 | Place 5 sample customers in the right edition |
| 11:00 | 3. Product tour, as each user | Portal (end user), agent, team lead, problem manager, change manager, administrator; English and Arabic | Demo tenant (GTM-01), agent and portal guides (DOC-02) | Each trainee drives one role |
| 13:00 | 4. Demo scripts | The three scripts per edition, the story (Sandline IT Services and its client companies), what never to demo | GTM-01 | Run the Essentials script end to end |
| 14:30 | 5. Claims discipline | What we must not say; the corrected landing-page wording; the gaps list; how to answer "do you have X?" when we do not | FUN-02, 09-features "Gaps" | Answer 10 "do you have…?" questions correctly |
| 15:30 | 6. Quoting | The quick quote tool, implementation packages, change requests, training lines, Premium support | GTM-06, IMP-02, IMP-08, SUP-11 | Build a quote for a Professional customer with 80 agents |

### Day 2 — Selling it safely

| Time | Module | Content | Materials | Exercise |
|---|---|---|---|---|
| 09:00 | 7. Implementation and support | The nine phases, typical durations, what the customer must provide; Standard vs Premium support; hypercare; quarterly reviews; English and Arabic support | IMP-01, IMP-02, SUP-01, SUP-04, SUP-07, SUP-08 | Explain the plan for a 10-week project to a sponsor |
| 10:00 | 8. Security, privacy and hosting | Where data lives today (shared SaaS in the US; UAE only as a dedicated installation), AI data use, MFA and SSO, the security questionnaire pack, the DPA; what is still open | DPP-04, AI-08, DPP-03, SEC-23, GTM-04 | Answer 15 security questions from the RFP library without guessing |
| 11:00 | 9. Discovery | The discovery questions (Part 3 below); qualifying the edition and deployment; spotting deal-breakers early (discovery tools, chatbots, public API, certifications) | This document | Role-play a discovery call |
| 13:00 | 10. Competition | The battlecard (Part 2); where we win, where we lose, how to handle objections | This document | Role-play: the customer already uses a competitor |
| 14:30 | 11. RFPs | The RFP library, the compliance matrix (Comply / Partial / Roadmap / No), who approves answers | GTM-04 | Answer one section of a real (anonymised) RFP |
| 15:30 | 12. Certification | See below | — | — |

### Certification (pass all three)

1. **Demo:** run the Professional demo script in 30 minutes, in English or Arabic, without showing anything on the "do not demo" list.
2. **Discovery role-play:** qualify a prospect to an edition, deployment and package, and name its two biggest risks.
3. **Written check:** 20 questions on editions, limits, hosting, security and gaps; 18 correct to pass.

Re-certify after each major release, or when the claims register changes.

---

## Part 2 — Battlecard: Arcus Service Desk vs ServiceNow, Ivanti and ManageEngine

### 2.1 Our strengths you can prove in a demo

Each line is ✅ Built today (source in brackets).

| Strength | What to show | Source |
|---|---|---|
| **Arabic and right-to-left** for end users: portal, sign-in, dashboard and organisation administration in Arabic; layout mirrors | Switch the language on the portal | 09-features "Branding and tenancy" (other staff screens are still English: say so) |
| **UAE hosting as a dedicated installation** (for example Azure UAE North), or the customer's own data centre, on the same software as our SaaS | Explain the IRAOPS-style set-up (do not name that customer without permission) | 01-product "Deployment options"; DPP-04 |
| **Simple editions**: three editions, agents counted, requesters and portal users free; limits visible on the licence page with warnings before anything stops | Licence page | LIC-16, 01-product |
| **Perpetual licence option** for dedicated installations, plus subscription | — | LIC-16 §2 |
| **Full ITIL core in Professional**: incidents and major incidents, requests with forms and approvals, problems, changes with CAB, risk score, calendar with clash and blackout warnings, post-implementation review, knowledge, CMDB with impact view, SLAs with business hours | Professional demo script | 09-features |
| **AI root-cause drafting with a human in the loop**: drafts cite the evidence, a person edits and saves, personal data (emails, phone numbers) is removed before sending, can be turned off per customer | "Draft with AI" on a problem | 06-agents, AI-08 |
| **Multi-organisation with per-organisation branding** for IT service providers and groups (Enterprise) | Two tenants with different logos | 09-features |
| **Agent productivity**: team queue with "Take it", assignment rules you can test before saving, duplicate suggestions, drafts, auto-close with reminder, email to ticket | Essentials script | 09-features "Incidents" |
| **Fast, fixed-price implementation**: 12 / 30 / 55 days by edition, 3–16 weeks | IMP-02 | IMP-02 |
| **Local, bilingual support** in English and Arabic, GST business hours, Premium 24×7 for Severity 1 | — | SUP-01, SUP-04 (both drafts: say "planned terms" until approved) |
| **Security basics done properly**: MFA for staff, SSO (OIDC), rate-limited sign-in, strict security headers, signed and scanned images, controlled releases with automatic rollback | — | SEC-23, `docs/security-review.md` |

### 2.2 Where we are weaker today — be honest early

| Gap | What to say |
|---|---|
| No discovery (network or cloud scanning) | "We import CIs from your discovery or asset tool by file or a repeated sync source; we do not scan the network ourselves." |
| No chatbot / virtual agent | "Not included today." (Do **not** use the old comparison workbook's chatbot row: FUN-02 B1.) |
| No published customer API or webhooks yet | "Not available today." Only say "planned" with a date if Product has confirmed it. |
| No Teams / Slack integration, no monitoring-alert intake | "Not included today." |
| No ready-made report templates or scheduled email reports | "Dashboards, the SLA dashboard and saved queries exported to Excel or PDF." |
| Some staff screens only in English | "The portal and the main screens are in Arabic; the rest of the staff screens are in English today." |
| Shared SaaS hosted in the US (AWS us-east-1) | "Our shared SaaS runs in the United States today; for UAE residency we offer a dedicated installation in the UAE or on your premises." |
| No ISO 27001 / SOC 2 certification of our own | "Not certified today; the cloud provider's certifications cover the infrastructure layer." (SEC-23 A2) |
| No uptime percentage or service credits in the contract | "We commit to backups, patching, response targets and notice periods (Service Commitments Schedule); an availability SLA is not offered today." (LEG-05 §7) |
| Young product, few references | Offer a pilot or a proof of concept on the customer's own process instead. |

### 2.3 Against ServiceNow

**Typical situation:** large enterprise or government entity; ServiceNow already used or on the shortlist. **[verify]** everything in this column against ServiceNow's current material.

| Topic | ServiceNow (unverified) | Arcus position |
|---|---|---|
| Breadth | Very broad platform: ITSM plus IT operations, HR, customer service, low-code apps **[verify]** | We are a focused service desk. Win where the customer needs ITSM done well, not a platform programme |
| Discovery, virtual agent, AI | Has discovery, a virtual agent and generative-AI features, often sold as higher packages or add-ons **[verify]** | We do not have discovery or a chatbot. Do not compete on these; qualify early whether they are must-haves |
| Cost and implementation | Generally seen as a premium-priced product with partner-led implementations **[verify — do not quote prices]** | Fixed-price packages (IMP-02) and transparent edition pricing. Ask the customer for their own cost figures rather than stating ServiceNow's |
| Arabic | Supports Arabic as a language **[verify]** | Don't claim exclusivity on Arabic; show our end-user experience in Arabic and our bilingual support team |
| Hosting in the UAE | **[verify]** whether a UAE data-centre option exists for the customer's instance | We can run a dedicated installation in the UAE or on premises today |

**Questions to ask:** Which ServiceNow modules do you actually use day to day? How many fulfiller licences are active versus paid? How long did your last upgrade or change take, and who did it? What would you stop paying for if a focused tool covered incident, request, problem and change?

**Where we lose:** ServiceNow-wide programmes (HR, CSM, ITOM together); customers needing discovery or a virtual agent now; global enterprises wanting a large partner ecosystem. Walk away early rather than losing late.

### 2.4 Against Ivanti

**Typical situation:** mid-size to large organisation with Ivanti endpoint or unified-endpoint products, or an older Ivanti service-management product (Ivanti acquired Cherwell in 2021 **[verify]**). **[verify]** everything in this column.

| Topic | Ivanti (unverified) | Arcus position |
|---|---|---|
| Endpoint management tie-in | Sells service management alongside endpoint management and discovery **[verify]** | We do not do endpoint management. Position Arcus as the service desk; import CIs from the customer's endpoint tool |
| Product line changes | Customers on older Ivanti or Cherwell service-management products may face a migration to a newer product **[verify the vendor's current end-of-life statements before mentioning]** | A planned migration is a natural moment to evaluate. Offer our implementation method and cutover runbook (IMP-01, IMP-06). Never present a competitor's roadmap as fact |
| Security reputation | **Do not raise competitor security incidents.** If the customer raises them, stay factual and move to our own practices | Show our security answers (GTM-04, SEC-23): scanned and signed releases, patch targets, MFA |

**Questions to ask:** Which Ivanti products do you run, and which are tied to the service desk? Is a migration already planned for your current service-management product? What do your agents find slow today?

**Where we lose:** customers who want one vendor for endpoint management and the service desk.

### 2.5 Against ManageEngine (ServiceDesk Plus)

**Typical situation:** price-sensitive mid-market IT team; strong local presence of the vendor's partners. **[verify]** everything in this column.

| Topic | ManageEngine (unverified) | Arcus position |
|---|---|---|
| Price | Known as a lower-cost option, cloud and on-premises editions **[verify]** | Do not try to win on price alone. Win on implementation quality (fixed packages, hypercare), bilingual support and the change and problem depth in Professional |
| Suite | Part of a large suite of IT management tools from the same vendor (endpoint, AD, monitoring) **[verify]** | We integrate by import and sync sources, not through a suite. Qualify which suite tools they rely on |
| Arabic and local hosting | **[verify]** current Arabic interface and regional data-centre options | Show the Arabic portal; offer a dedicated UAE installation |
| Implementation and support | Often implemented by partners **[verify]** | We implement and support it ourselves, in English and Arabic |

**Questions to ask:** Who implemented your current tool and who supports it today? How much of change and problem management do you actually run in it? What would a fixed-price, ten-week implementation with four weeks of hypercare be worth to you?

**Where we lose:** pure price comparisons; customers deeply invested in the vendor's suite.

### 2.6 Objection handling

| Objection | Answer |
|---|---|
| "You are a new product." | True. Offer a pilot on the customer's own process in a staging tenant, the fixed-price package, and named people on our side. Do not invent references. |
| "Our data must stay in the UAE." | A dedicated installation in the UAE (for example Azure UAE North) or on their premises. Our shared SaaS is in the US today. Note: AI drafting currently uses a model hosted in the US for every installation; it can be turned off (AI-08). |
| "We need an API." | Not available today. Explain imports, exports and sync sources; ask what the integration must do; check Product's confirmed plans before saying more. |
| "We need ISO 27001 / SOC 2." | Not certified today. Offer the security questionnaire pack and the DPA; the infrastructure provider's certifications cover the hosting layer. Escalate to the security lead for anything more. |
| "What uptime do you guarantee?" | No availability percentage is offered today. Explain backups (daily, 90 days), automatic rollback of failed releases, notice periods and response targets. |
| "Can you match ManageEngine's price?" | Compare total cost over 3 years including implementation and support, using the quote tool; do not discount beyond the approved bands. |

---

## Part 3 — Discovery questions (for every opportunity)

1. How many people work tickets today (agents), and how many raise them?
2. Which practices must go live first: incident, request, problem, change, knowledge, CMDB?
3. One organisation, or several (group companies, clients you serve)?
4. Where must the data live? Any regulator or policy that says so?
5. Single sign-on: which identity provider?
6. Which language do end users and agents need?
7. Where do your asset or CI data come from today?
8. Must-haves we do not have: discovery, chatbot, API, Teams/Slack, monitoring alerts, report templates, certifications? (Ask directly; better to know now.)
9. Who decides, who signs, and what is the date you need to be live?
10. What does your current tool cost you each year, including the people who run it?

---

## Maintenance of this document

- Review every quarter and after each release: update Part 2.1 / 2.2 from the feature catalogue and the claims register.
- Before each competitive deal: verify the competitor rows used, note the source and date in the opportunity.
- Product owns the list of confirmed roadmap items; Sales may not add any.
