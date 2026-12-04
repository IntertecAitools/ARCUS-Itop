# IMP-08 — Change requests: work outside the implementation package

**Status:** draft for Delivery, Commercial and Legal review · **Owner:** Delivery lead · **Audience:** customer-facing once approved (sections 1–5); section 6 is internal

How we agree, price and record any work that is not in the customer's implementation package (**IMP-02**), so that neither side is surprised by cost or by a moved date.

> Customer-facing wording rule: the product is **Arcus Service Desk**. Never name the engine underneath.

---

## 1. When a change request is needed

A change request (CR) is needed for anything that changes the **scope, effort, cost or dates** of the signed project plan. For example:

| Situation | Example |
|---|---|
| More than the package limits | A sixth SLA set, a twelfth custom request form, a third trial load |
| A new practice or organisation | Adding change management to an Essentials-scope project; a fourth organisation in Enterprise |
| A new integration | A second identity provider; another sync source |
| Data not in the package | Loading ticket history (a scripted load) |
| A decision changed after sign-off | Re-designing the category tree after the solution design was signed |
| Customer delay | A pause of more than 10 business days on the customer's side; UAT taking longer than 10 business days |
| Extra rounds | A third round of comments on a document |
| Extra time on site | Additional on-site days, floor-walking beyond go-live day |

**Not a change request**
- Fixing something we configured wrongly, or a product fault: that is our cost (defect log or support).
- Clarifying a decision without changing it.
- Small configuration adjustments during hypercare, inside the allowance in IMP-02 (2 days Professional, 4 days Enterprise) and SUP-07.
- Swapping one item for another of the same size (for example one request form for another) before configuration starts. Record it as a decision in the RAID log.

A requested feature the product does not have is **not** solved by a change request on the project. It goes on the gap list in the solution design; Product decides whether and when it is built.

## 2. The process

| Step | Who | What | Time |
|---|---|---|---|
| 1. Raise | Anyone on either side | Describe the need on the CR form (section 5); delivery lead gives it a number and logs it | — |
| 2. Assess | Arcus delivery lead with the consultant | Effort in days, effect on dates, risks, options (including "don't do it" and "do it after go-live") | Within **5 business days** (2 for an urgent one) |
| 3. Decide | Customer sponsor (or the project lead up to the limit in section 3) | Approve, reject or defer; sign the form | Within **5 business days** |
| 4. Contract | Arcus commercial | If it adds cost: a purchase order or an order form amendment before the work starts | — |
| 5. Do | Arcus team | The work, tracked in the plan and status report | — |
| 6. Close | Delivery lead | Confirm done, update the plan, the RAID log and the CR log | — |

**No work on a change request starts before step 3 (and step 4 if it adds cost).** If something urgent must be done before the paperwork, the delivery lead and the customer project lead agree it by email, quoting the CR number, and the form follows within 2 business days.

Assessment is free for CRs up to 5 days of effort. Assessing a larger request (for example a new integration that needs a design) may itself be quoted as a small CR.

## 3. Who may approve

| Change | Approves (customer) | Approves (Arcus) |
|---|---|---|
| No cost, no date change | Customer project lead | Delivery lead |
| Up to **3 days**, no change to go-live | Customer project lead | Delivery lead |
| More than 3 days, or any change to the go-live date | Executive sponsor | Delivery lead and account executive |
| Changes the contract value beyond **20 %** of the package | Executive sponsor | Arcus management |

## 4. How it is priced

- **Effort** at the day rate on the order form (`ARC-SVC-DAY`). Price-list rate today: a DRAFT placeholder until Finance approves (GTM-06).
- **Fixed price** for a well-defined CR (most CRs); **time and materials with a cap** where the work cannot be sized yet.
- Unused package days cannot be swapped for CR work unless both sides agree in the CR (for example, a workshop that was not needed).
- A delay caused by the customer is charged only for the extra effort it causes (re-planning, re-running a trial load, keeping the team available). It is charged at the day rate, and only if the CR is approved.

## 5. Change request form

| Field | |
|---|---|
| CR number | `CR-<nn>` (given by the delivery lead) |
| Title | |
| Raised by / date | |
| Description | What is needed and why |
| Reason | `<new requirement / changed decision / package limit / customer delay / other>` |
| Urgency | `<normal / urgent (reason)>` |
| **Assessment** (Arcus) | |
| Effort | `<n>` days, by role: `<consultant n, integration engineer n, …>` |
| Price | `<fixed / T&M with cap>` · `<amount>` |
| Effect on dates | `<none / milestone X moves from … to …>` |
| Effect on other work | |
| Risks | |
| Options | `<e.g. do after go-live as a services order; smaller alternative>` |
| Assessed by / date | |
| **Decision** | |
| Decision | `<approved / rejected / deferred to <date or phase>>` |
| Customer approver / signature / date | |
| Arcus approver / signature / date | |
| PO or order amendment reference | |
| **Closure** | |
| Done on / confirmed by | |

## 6. CR log (internal, one per project)

Kept next to the RAID log; the open CRs are summarised in each status report.

| CR | Raised | Title | Reason | Days | Price | Dates affected | Status | Decided by / date | PO / amendment | Closed |
|---|---|---|---|---|---|---|---|---|---|---|
| CR-01 | | | | | | | Raised / Assessed / Approved / Rejected / Deferred / Done | | | |

**Internal rules**
- Raise a CR the first time an out-of-scope request comes up, even when we think the answer will be "no cost". Unrecorded favours are the main cause of fixed-price overruns.
- Sales may not promise scope beyond the package without a CR assessed by Delivery.
- Each quarter, Delivery reviews all CRs across projects: requests that come up again and again are candidates for the package definition (IMP-02) or for Product.
