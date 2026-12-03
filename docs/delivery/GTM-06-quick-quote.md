# GTM-06 — Quick quote tool

**Status:** DRAFT — prices are placeholders until Finance approves · **File:** [GTM-06-quick-quote.xlsx](GTM-06-quick-quote.xlsx) · **Rebuild:** `python docs/delivery/tools/build_quote.py`

A spreadsheet that turns an order (edition, hosting, agents, term, billing, packs, add-ons, services) into the licence entitlements and a priced quote.

## Sheets

| Sheet | What it holds |
|---|---|
| Read me | How to use it, where the rules come from, what is not decided |
| **Quote** | Yellow input cells with drop-downs; the entitlements the licence will carry; price lines; term / volume / billing adjustments; subscription per month, per year and over the term; one-off services; total contract value and first-year invoice; red checks for invalid orders |
| **Price list** | Every price, discount and minimum — **all DRAFT placeholders**, shaded red; currency cell (USD placeholder); suggested SKU codes; the edition limits copied from the product |
| Editions | Which features each edition includes |

## Rules built in (from the product's edition table)

- Editions Essentials / Professional / Enterprise and their features: `backend/src/platform/licensing/editions.ts` (confirmed by Product and Sales, 2026-11-17).
- CI limit = edition's included CIs (2,500 / 10,000 / 50,000) + 1,000 per CI pack.
- AI actions a month = agents × 0 / 300 / 500 + 5,000 per AI pack. AI packs are refused on Essentials.
- Storage (SaaS only) = 100 / 250 / 500 GB + 100 GB per storage pack. A dedicated installation is not limited.
- Premium support is included in Enterprise; Dedicated instance applies to SaaS only.
- Agents are named staff accounts with an agent profile; requesters and portal users are free.

## Checked

Recalculated in Microsoft Excel on 2026-12-03 with the default inputs (Professional, SaaS, 50 agents, 3 years annual, 15 implementation days, 1 admin + 2 agent courses): CI limit 10,000; AI actions 15,000; storage 250 GB; list 2,450.00 / month; 10 % term discount; net 2,205.00 / month, 26,460.00 / year, 79,380.00 over the term; services 19,500.00; total contract value 98,880.00 — the same as a hand calculation with the placeholder prices.

## Needs Finance / Commercial

All prices and the currency; term discounts and volume tiers; minimum agents; monthly-billing uplift; perpetual licence price and annual maintenance %; training days included per edition (SUP-11 suggests a starting point); the SKU list (LIC-16).
