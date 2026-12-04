# AI-14: Responsible AI statement

**Status: DRAFT — needs approval by Product, Legal and the Data Protection
Officer.** The mapping in §3 is to the UAE guidance as we understand it at
the time of writing (the UAE Charter for the Development and Use of Artificial
Intelligence, 2024, and the UAE AI Ethics Principles and Guidelines). Legal
must check the mapping against the current editions, and any sector rules a
customer is under, before this is published.

*Customer-facing once approved.* Version 0.1, 2026-12-04. Read with AI-08
("How Arcus uses AI with your data"), which covers data use and retention in
detail; this statement does not repeat it. Facts verified against
`backend/src/modules/problems/rca-ai.ts`, `rca.service.ts`,
`backend/src/platform/ai-budget/ai-budget.ts`, `backend/src/config/env.ts`.

---

## 1. Our position

Arcus uses AI to help service-desk staff do their work faster, never to make
decisions about people or to act on its own. A person stays responsible for
every outcome.

## 2. What the AI does today

There is **one** AI feature: **Draft with AI** on a problem record. It reads
the problem, its incidents and the evidence Arcus has gathered (configuration
items, recent changes, known errors, earlier problems) and drafts a root
cause, workaround and resolution, with a confidence level and the records it
relied on. The problem manager reads, edits and decides whether to save it.
Nothing is saved automatically.

Ticket categorisation, assignment to teams, priority and duplicate
suggestions in Arcus are **rule-based**, not AI: they follow rules your
administrators set and can see.

## 3. How we meet the UAE principles

| Principle (UAE guidance) | What Arcus does |
|---|---|
| **Human oversight** / human-machine ties | The AI only drafts. A named person reviews and saves; the draft is clearly marked as AI-generated with its confidence and sources. The AI cannot change records, send messages or close tickets. |
| **Transparency and explainability** | The draft cites the records it relied on and gives a confidence note. The rule-based evidence beside it shows every point of its score in plain words. Customers are told which features use AI (this statement and AI-08). |
| **Fairness / avoiding algorithmic bias** | The feature analyses systems and changes, not people. Names of log authors are left out of what is sent; it makes no judgement about individuals. |
| **Privacy and data protection** | Email addresses and phone numbers are removed before anything is sent; private work logs are excluded unless the customer turns them on; your data is not used to train models (AI-08). Each request is logged for audit with what was sent. |
| **Safety and robustness** | The model is told that ticket text is data, not instructions (protection against prompt injection); its answer must match a fixed structure or it is rejected; refusals and cut-off answers are reported, never shown as a draft. |
| **Accountability and governance** | Product owns the AI features; changes to prompts, models or settings go through the release policy (PAT-01) and must pass the AI quality evaluation (AI-09) before release. Incidents involving AI follow the incident and breach procedures (OPS-05, DPP-13). |
| **Technological excellence / quality** | We measure accuracy on a labelled sample before each AI change and publish the method (AI-09). |
| **Responsible use of resources** | Per-customer token budgets, a per-user hourly limit and spending alerts stop runaway use (AI-15). |
| **Compliance with law** | We follow UAE federal data-protection law (PDPL) and the customer's data processing agreement (DPA, DPP-03); hosting locations are stated in DPP-04. |
| **Awareness** | Agent guides explain what the AI does and its limits; training covers reviewing AI drafts (SUP-11). |

## 4. Your controls

* **Turn it off** for your organisation (on a shared SaaS, Intertec does
  this on request: `RCA_AI_DISABLED_TENANTS`; on a dedicated installation,
  `RCA_AI=off`).
* **Set a budget**: a monthly allowance in tokens for your organisation, with
  alerts at 80% and 100% (AI-15).
* **Choose what is sent**: public logs only by default; private logs only if
  you ask.
* **See the usage**: administrators see this month's AI usage and allowance.

## 5. What we will not do

* Use AI to make or recommend decisions about employment, performance or
  other matters that affect individuals.
* Let AI act without a person's review.
* Train or fine-tune models on your data, or allow our provider to.
* Introduce a new AI feature without updating this statement and AI-08, and
  telling customers before it is switched on.

## 6. Contact and review

Questions or concerns about AI in Arcus: your account manager, or
`privacy@` / `security@` Intertec addresses (to confirm). We review this
statement at least once a year and whenever an AI feature changes.
