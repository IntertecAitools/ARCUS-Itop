# LEG-09: Price-list approval template and discount matrix

**Status: DRAFT TEMPLATE for Finance, Product and Sales management.**
Version 0.1, 2026-12-04. *Internal.*

**Owner:** Finance (approval), Product (SKU list), Head of Sales (discount
policy). **Decisions needed:** fill in section 2 and the bands in section 3;
sign section 4. **Action:** Finance completes the price list **outside this
repository**, management signs, then Sales loads it into the quote tool
(`docs/delivery/GTM-06-quick-quote.xlsx`, "Price list" sheet) and the order
form (LEG-03).

> **This repository is public on GitHub.** Real prices, discount bands and
> approval thresholds must **not** be committed here. Keep the approved copy
> in Finance's document store. The tables below show the structure with
> placeholders only.

---

## 1. Inputs already available

| Input | Where |
|---|---|
| SKU list and entitlements | LIC-16 (`docs/policies/LIC-16-sku-catalogue.md`) |
| Quote arithmetic (term discounts, volume tiers, billing uplift) | GTM-06 workbook |
| Implementation packages (12 / 30 / 55 days) | IMP-02 (PR #97) |
| Training days per edition (starting point) | SUP-11 "Commercial" |
| Support tiers | SUP-01 |

## 2. Price list approval form

**Price list version:** [PL-2027-01] **Effective from:** [date] **Valid until:**
[date or "until replaced"] **Currencies:** [AED primary / USD]
**Exchange rule for USD:** [fixed, reviewed quarterly / pegged at 3.6725]

| SKU (LIC-16) | Description | Unit | List price AED | List price USD | Billing | Min qty | Cost basis (Finance only) | Target margin | Notes |
|---|---|---|---|---|---|---|---|---|---|
| `ARC-ESS-SAAS-AGT-SUB` | Essentials SaaS named agent | agent / year | | | Annual in advance | | | | |
| `ARC-PRO-SAAS-AGT-SUB` | Professional SaaS named agent | agent / year | | | | | | | |
| `ARC-ENT-SAAS-AGT-SUB` | Enterprise SaaS named agent | agent / year | | | | | | | |
| `ARC-*-DEP-AGT-SUB` (×3) | Deployed subscription | agent / year | | | | | | | |
| `ARC-*-DEP-AGT-PERP` (×3) | Deployed perpetual | agent, one-off | | | | | | | |
| `ARC-*-DEP-MNT` (×3) | Maintenance for perpetual | % of perpetual / year | | | | | | | |
| `ARC-*-CON-*` | Concurrent seats | seat / year | | | | | | | Ratio to named price: [ ] |
| `ARC-PK-CI` | +1,000 CIs | pack / year | | | | | | | |
| `ARC-PK-AI` | +5,000 AI actions / month | pack / year | | | | | | | Check against AI provider cost per action |
| `ARC-PK-STO` | +100 GB storage | pack / year | | | | | | | Check against storage cost |
| `ARC-AO-DED` | Dedicated instance | instance / year | | | | | | | Must cover hosting + ops cost (see note) |
| `ARC-AO-PSUP` | Premium support | tenant / year | | | | | | | Must cover 24×7 rota (SUP-10 calculator) |
| `ARC-AO-BYOK` | Bring your own key | tenant / year | | | | | | | **Not built** — do not price until it is |
| `ARC-*-DEP-NP`, `ARC-DEP-STBY` | Non-production / standby | install | | | | | | | |
| `ARC-SVC-ONB` / `-HYP` / `-DAY` / `-TRN` | Services | day / fixed | | | | | | | Day rate; package prices from IMP-02 |

**Commercial rules on this price list** (tick or fill):

- [ ] Term discounts: 1 year [0] %, 2 years [ ] %, 3 years [ ] %
- [ ] Volume tiers (agents): [1–24] / [25–99] / [100–249] / [250+] at [ ] % / [ ] % / [ ] % / [ ] %
- [ ] Monthly billing uplift: [ ] %
- [ ] Minimum agents per edition: ESS [ ] / PRO [ ] / ENT [ ]
- [ ] Renewal uplift cap: [ ] % or [index]
- [ ] Partner / reseller margin: [ ] % (see LIC-16 open question 5)
- [ ] Education / non-profit / government pricing: [yes/no, rule]

**Cost checks Finance must sign off** (so no SKU sells below cost):

- [ ] Hosting cost per tenant and per dedicated instance (AWS / Azure bills)
- [ ] AI provider cost per AI action at the edition's included allowance
- [ ] Support cost per agent incl. 24×7 premium (SUP-10 staffing calculator)
- [ ] Third-party licence costs (e.g. any commercial component licence decided under CMP-09)
- [ ] Marketplace fees where sold through a marketplace (GTM-07)

## 3. Discount matrix (approval authority)

Discount = reduction from the list price on the approved price list, after
standard term and volume discounts (those are automatic in the quote tool and
need no approval).

| Additional discount | Subscription / licence | Services (day rate) | Who approves | Conditions |
|---|---|---|---|---|
| 0 – [A] % | | | Account executive | Standard terms only |
| [A] – [B] % | | | Sales manager | Written reason in the CRM |
| [B] – [C] % | | | Head of Sales + Finance | Deal review; margin check |
| > [C] % | | | General Manager / CEO | Strategic reason (reference customer, new sector, competitive displacement) |
| Free items (training days, packs) | | | Same band as their value as % of the deal | |

**Non-price concessions that need approval regardless of value:**

| Concession | Approver |
|---|---|
| Payment terms longer than [30] days, or quarterly/monthly billing for annual SKUs | Finance |
| Price lock beyond the term / renewal cap below policy | Head of Sales + Finance |
| Liability cap above the standard (LEG-06 §6) | Legal |
| Service credits or an availability SLA | Legal + Cloud Ops lead (none approved today) |
| Data residency or hosting commitments (UAE, KSA) | Cloud Ops lead + DPO (DPP-04) |
| Source code escrow, unlimited users, custom development | Product + Legal |
| Reference / case study in exchange for discount (GTM-03) | Head of Sales; must be written in the order form |

Rules: discounts are by deal, not by line, unless Finance agrees; approval is
recorded before the quote is sent; discounts do not carry over to renewal
unless written in the order form.

## 4. Sign-off

| Role | Name | Decision | Date | Signature |
|---|---|---|---|---|
| Product | | Approve SKU list | | |
| Finance | | Approve prices, cost checks | | |
| Head of Sales | | Approve discount matrix | | |
| Legal | | Approve price list terms | | |
| General Manager | | Final approval | | |

## 5. After approval

- [ ] Load prices into GTM-06 workbook (Finance store copy, not this repo)
- [ ] Remove "DRAFT" shading in the quote tool copy used by Sales
- [ ] Brief Sales on the matrix
- [ ] Set a review date (suggested: every 6 months, or on SKU change)
