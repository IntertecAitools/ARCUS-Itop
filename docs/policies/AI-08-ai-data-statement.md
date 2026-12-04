# AI-08: How Arcus uses AI with your data

**Status: DRAFT — needs approval by Product, Legal and the Data Protection
Officer.** The statements about the AI provider's handling of data summarise
the provider terms as we understand them at the time of writing. Legal must
check them against the contract and terms actually in force before
publishing.

*Customer-facing once approved.* Version 0.1, 2026-12-03. Verified against
`backend/src/config/env.ts` (`rcaConfig`), `backend/src/modules/problems/rca-ai.ts`,
`rca.service.ts`, and the production settings scripts in `deploy/`.

---

## Our commitment

> **Your data is never used to train shared AI models**: not by Intertec,
> and not by the AI provider we use. Intertec does not train or fine-tune any
> model on customer data. AI features process your data only to produce the
> answer you asked for, and a person always reviews the result before
> anything is saved.

## Which features use AI

Arcus has **one** AI feature today: **"Draft with AI"** on a problem record.
A problem manager presses the button. Arcus sends the problem's details and
its linked incidents, changes and configuration items to a large language
model, and shows a draft root cause, workaround and resolution. The draft is
not saved until the problem manager edits and saves it.

No other part of Arcus sends data to an AI service. Nothing is sent in the
background or automatically.

## What is sent, and what is not

| Sent | Not sent |
|---|---|
| The problem's title and description; the linked incidents' titles, descriptions and **public** case logs; suspect changes and affected configuration items (names and timings) | **Private** (internal) case logs, unless your installation turns them on (`RCA_AI_PRIVATE_LOGS=on`; off by default and off in Intertec SaaS) |
| | **Email addresses and phone numbers**: replaced by `[email]` and `[phone]` before sending |
| | **Who wrote** each log entry: authors are removed |
| | Attachments, passwords, user accounts, and any other records |

Long texts are shortened before sending. Redaction is automatic and pattern
based. It catches email addresses and phone numbers, **not names or other
identifiers written in free text**. Users should not put sensitive personal
data in ticket text.

## Where it is processed

| Installation | AI provider | Region | Model |
|---|---|---|---|
| Arcus SaaS (Intertec-hosted) | Anthropic Claude models through **Amazon Bedrock**, under Intertec's AWS account | **us-east-1 (USA)** | `anthropic.claude-sonnet-5` (setting `BEDROCK_MODEL_ID`) |
| Intertec-operated Azure installation (IRAOPS) | Amazon Bedrock | **us-east-1 (USA)** | `anthropic.claude-sonnet-5` |
| Deployed (customer-run) | **Off** until the customer adds its own provider key: the Anthropic API or Amazon Bedrock, in a region the customer chooses | Customer's choice | Customer's choice |

Sources: `deploy/aws/scripts/init-settings.ps1`,
`deploy/azure/scripts/init-settings.ps1`.

**This means AI drafting sends data outside the UAE, even for the UAE-hosted
installation.** See the data residency statement (DPP-04). Customers who do
not accept this can have AI turned off (below).

## Retention: prompts and outputs

| Where | What is kept | How long |
|---|---|---|
| **The AI provider (Amazon Bedrock)** | Under AWS's Bedrock terms, prompts and outputs are **not stored or logged by Bedrock, not used to train any model, and not shared with the model provider** (Anthropic). *[Legal: confirm against the current AWS Service Terms and Bedrock data-protection documentation, and that the Bedrock endpoint the product uses (Bedrock SDK "Mantle" client) is covered.]* | Not retained by the provider, beyond transient processing |
| **Bedrock model-invocation logging** (an optional AWS feature that would store prompts in our account) | **Not enabled** by Intertec's infrastructure code (no logging configuration in `deploy/aws/terraform`). *[Cloud Operations: confirm it is off in the console.]* | — |
| **Arcus audit log** | For every request: who asked, which problem, the model, token counts, a SHA-256 fingerprint, **and the full redacted text that was sent**. The AI's answer is not logged; only its token counts are | **Today: no limit** (server container logs are not rotated). *[Cloud Operations to set a limit, proposed 30 days, before publishing. Product to decide whether to keep the full text or only the fingerprint.]* |
| **Arcus records** | Only what the problem manager chooses to save into the problem record | As the rest of your data |
| **Anthropic API** (deployed installations that choose it) | Governed by Anthropic's commercial terms: by default API data is not used for training, and it is kept for a limited period for trust and safety. The customer holds that contract | Per the customer's Anthropic agreement |

## Your controls

* **Turn AI off** for your organisation: in SaaS, ask Intertec support. We add
  your organisation to the disabled list (`RCA_AI_DISABLED_TENANTS`) and the
  button disappears for your users. *[Product: a self-service switch in tenant
  administration is not built yet.]*
* **Edition**: AI is part of Professional and Enterprise
  (`backend/src/platform/licensing/editions.ts`). Essentials has none.
* **Usage**: every AI request counts as an AI action and is shown on your
  licence and usage page.
* **Deployed installations**: AI stays off unless you configure it
  (`RCA_AI=off`, or no provider key).

## Changes

We will update this statement, and give notice under the sub-processor terms
of the DPA (DPP-03 §4.2), before we:
* add a new AI feature that sends customer data;
* change the AI provider or the region; or
* turn on private-log sending in SaaS.

| Date | Change |
|---|---|
| 2026-12-03 | First draft |
