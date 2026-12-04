# LEG-11 and LEG-12: VAT and invoicing questions; revenue-recognition questions

**Status: QUESTION LISTS for Finance and the external tax adviser / auditor.**
Not tax or accounting advice. Version 0.1, 2026-12-04. *Internal.*

**Owner:** Finance (with the tax adviser for LEG-11 and the external auditor
for LEG-12). **Decisions needed:** the answers. **Action:** answer each
question (or send to the adviser), record the answer and date in the table, and
feed the results back into the order form (LEG-03), the price list (LEG-09) and
the billing set-up.

---

## LEG-11: VAT and invoicing

### Background facts for the adviser

* Seller: Intertec [legal entity], UAE, VAT-registered [TRN].
* Products: SaaS subscriptions (hosted on AWS in the USA and Azure in the UAE),
  software licences for customer-run installations (subscription and
  perpetual), annual maintenance, professional services (implementation,
  training, hypercare — on-site in the customer's country or remote), premium
  support.
* Customers: UAE businesses and government bodies; GCC (KSA, Qatar, Bahrain,
  Oman, Kuwait); possibly others. Some may buy through Azure Marketplace (GTM-07)
  or resellers.
* Order form shows VAT at [5] % (LEG-03 §4) and says fees exclude VAT.

### Questions

| # | Question | Answer | Date |
|---|---|---|---|
| V1 | Is a SaaS subscription supplied from the UAE a supply of **services** for UAE VAT, and where is its place of supply for (a) a UAE customer, (b) a customer in another GCC state, (c) a customer outside the GCC? | | |
| V2 | When can **zero-rating for exports of services** apply to non-UAE customers, and what evidence must we keep (customer location, not having a UAE establishment, use outside the UAE)? | | |
| V3 | Are **perpetual licences** for downloadable software goods or services for VAT? Does delivery by download change that? | | |
| V4 | Treatment of **professional services performed in the customer's country** (e.g. on-site implementation in KSA): UAE VAT, local VAT, or reverse charge? Do we need to register in KSA (or elsewhere) if we send staff there? Permanent establishment risk? | | |
| V5 | **KSA:** Saudi VAT is 15 %; does the Saudi customer self-account (reverse charge) for our services? Is **withholding tax** deducted by Saudi customers on payments to a non-resident service provider, and at what rate for software / technical services? Do we need to gross up prices? | | |
| V6 | Same questions as V5 for **Oman, Bahrain, Qatar, Kuwait** (VAT status differs by country; withholding tax rules exist in some) | | |
| V7 | **UAE government customers:** any special VAT treatment, invoicing portal, or e-invoicing requirement we must meet? | | |
| V8 | **UAE e-invoicing:** when does the mandatory e-invoicing regime apply to us, which accredited service provider route, and what must our invoice data contain? *[Finance: check the Ministry of Finance timeline for our size of business.]* | | |
| V9 | **KSA e-invoicing (ZATCA / FATOORA):** does it apply to us at all if we are not registered in KSA? If we register, which wave? | | |
| V10 | **Tax invoice content** for UAE VAT: confirm our template contains everything required (TRN, customer TRN where applicable, date of supply, line VAT, AED amounts when invoicing in USD, exchange rate source) | | |
| V11 | **Invoicing in USD:** must the VAT amount also be shown in AED, and which exchange rate (Central Bank of the UAE)? | | |
| V12 | **Annual in advance billing** of multi-year deals: tax point for each year's invoice; treatment of advance payments | | |
| V13 | **Mid-term additions pro-rata** (LEG-03 §5) and **credit notes** for downgrades or cancellations: required content and timing | | |
| V14 | **Marketplace sales (Azure):** who is the supplier for VAT — Microsoft or Intertec? Does Microsoft collect and remit tax in the UAE/GCC, and what self-billing or invoice do we receive? | | |
| V15 | **Reseller / partner sales:** VAT on the margin model vs. buy-sell model | | |
| V16 | **Imported services we buy** (AWS, Microsoft, Amazon Bedrock, GitHub): reverse charge set-up and recovery | | |
| V17 | **Free items** (bundled training days, evaluation licences, discounts in exchange for a case study GTM-03): any deemed supply? | | |
| V18 | **Corporate tax (UAE, 9 %)**: any free-zone qualifying-income issue with our entity and customer mix? Transfer pricing if IP sits in another entity? | | |
| V19 | Record keeping: how long, which format, which language | | |

### Invoicing set-up checklist (after answers)

- [ ] Invoice template(s): UAE standard-rated, zero-rated export, reverse charge, KSA (if registered)
- [ ] Customer master data: country, TRN / VAT number, government flag, withholding flag
- [ ] Billing calendar driven by the order form's term and billing frequency
- [ ] Pro-rata and credit-note process
- [ ] Link from the order (`order_ref`) to the licence issued and the invoice
- [ ] E-invoicing readiness (V8)

---

## LEG-12: Revenue recognition

### Background facts for the auditor

* Reporting framework: [IFRS 15] *[Finance: confirm]*.
* Contracts bundle some of: SaaS subscription; deployed software licence
  (subscription or perpetual) with maintenance; implementation package
  (12 / 30 / 55 days, IMP-02) often fixed price; training; hypercare (4 weeks);
  premium support; packs (CIs, AI actions, storage); 30-day trial and
  evaluation licences; possible discounts across lines.
* Licences are delivered as signed licence files; a deployed install works
  without Intertec after activation, gets updates under maintenance.
* Usage above entitlement is not billed unless ordered (LEG-03 §5).

### Questions

| # | Question | Answer | Date |
|---|---|---|---|
| R1 | **SaaS subscription:** confirm one performance obligation recognised **ratably** over the term | | |
| R2 | **Deployed term (subscription) licence:** is the licence a right to use (point in time when delivered) with maintenance separate (over time)? How to split the price when we sell it as one annual fee? | | |
| R3 | **Perpetual licence + annual maintenance:** point-in-time licence revenue; maintenance over time; how to set stand-alone selling prices (SSP) when maintenance is priced as a % of licence | | |
| R4 | **Implementation services** sold with SaaS: distinct performance obligation (recognised as delivered, e.g. by days or milestones) or combined with the subscription because the customer cannot benefit without it? | | |
| R5 | **Fixed-price implementation packages:** input method (days used vs. planned) or output method (milestones)? Treatment of overruns | | |
| R6 | **Training and hypercare:** recognise on delivery? Unused bundled training days at contract end (breakage)? | | |
| R7 | **Premium support:** over time, stand-ready obligation | | |
| R8 | **Packs (CIs, AI actions, storage):** over the term as part of the subscription, or usage-based? AI actions reset monthly — does unused allowance matter? | | |
| R9 | **Allocation of discounts** across bundled lines by relative SSP; how do we evidence SSP before we have a sales history? | | |
| R10 | **Multi-year deals billed annually:** contract liability / unbilled receivable; is there a significant financing component when billed upfront for multiple years? | | |
| R11 | **Free trials and evaluation licences:** no revenue; confirm no contract exists until the order | | |
| R12 | **Material rights:** renewal price caps, free months, or discounts on future purchases — do any create a material right? | | |
| R13 | **Contract modifications:** mid-term additions (pro-rata), edition upgrades, downgrades at renewal | | |
| R14 | **Marketplace and reseller sales:** principal vs. agent; gross or net of marketplace fees (GTM-07) | | |
| R15 | **Discount in exchange for a case study / reference (GTM-03):** consideration payable to a customer, or a reduction of price? | | |
| R16 | **Costs to obtain a contract** (sales commissions): capitalise and amortise over the expected customer life? | | |
| R17 | **Costs to fulfil** (implementation for SaaS when not distinct): capitalise? | | |
| R18 | **Service credits** (none today; LEG-05 §7): if introduced, variable consideration | | |
| R19 | **Perpetual licence with an expiry of updates but a licence check:** does activation/grace logic affect the transfer of control? | | |

### Outputs Finance should produce

- [ ] Revenue policy note (one page per offering)
- [ ] SSP table per SKU (feeds LEG-09)
- [ ] Order-form wording that makes performance obligations clear (feed to LEG-03)
- [ ] Billing-vs-revenue schedule template for multi-element deals
