# LEG-03: Order form template

**Status: DRAFT — needs approval by Legal and Finance.** This is a template,
not legal advice. Square brackets are blanks or choices. SKUs come from the
SKU catalogue (LIC-16).

*Customer-facing once approved.* Version 0.1, 2026-12-03.

---

## ARCUS ORDER FORM

**Order reference:** [ORD-YYYY-NNNN] (this becomes `order_ref` on the licence)
**Date:** [date]  **Valid until:** [date; the quotation expires if not signed]

### 1. Parties

| | Supplier | Customer |
|---|---|---|
| Legal name | [Intertec entity] | [Customer legal name] |
| Registered address | [address] | [address] |
| Trade licence / registration no. | [ ] | [ ] |
| VAT registration (TRN) | [ ] | [ ] |
| Partner (if sold through one) | [partner name] | |

### 2. Contacts

| Role | Name | Email | Phone |
|---|---|---|---|
| Customer: commercial / notices | | | |
| Customer: technical administrator | | | |
| Customer: data protection contact | | | |
| Customer: billing | | | |
| Intertec: account manager | | | |
| Intertec: notices | | | |

### 3. Subscription

| Item | Value |
|---|---|
| Edition | ☐ Essentials ☐ Professional ☐ Enterprise |
| Deployment | ☐ SaaS (hosted by Intertec) ☐ Deployed (run by the Customer) |
| Licence type | ☐ Subscription ☐ Perpetual + maintenance ☐ Non-production |
| SaaS hosting region | [as stated in the Data Residency Statement in force: today United States (AWS us-east-1)] |
| Start date | [date] |
| Term | [1 / 3] year(s) |
| Renewal | ☐ Renews automatically for the same term unless either party gives [60] days' notice before the end ☐ Does not renew automatically |
| Support tier | ☐ Standard ☐ Premium (SUP-01) |
| AI drafting | ☐ On ☐ Off. *Professional and Enterprise only. When on, redacted ticket text is processed by Amazon Bedrock in the United States (AI-08). The Customer can change this later by asking support* |

### 4. Items ordered

| # | SKU | Description | Qty | Unit | Unit price | Discount | Annual / one-off amount |
|---|---|---|---|---|---|---|---|
| 1 | ARC-…-AGT-… | Named agents | | agent / year | | | |
| 2 | ARC-PK-CI | Configuration item pack (+1,000) | | pack / year | | | |
| 3 | ARC-PK-AI | AI action pack (+5,000 / month) | | pack / year | | | |
| 4 | ARC-PK-STO | Storage pack (+100 GB, SaaS) | | pack / year | | | |
| 5 | ARC-AO-… | Add-on | | | | | |
| 6 | ARC-SVC-… | Services (onboarding, hypercare, training) | | | | | |
| | | | | | | **Subtotal** | |
| | | | | | | **VAT [5]%** | |
| | | | | | | **Total** | |

**Resulting entitlements** (to be filled in from LIC-16 §5; these appear on
the licence): named agents [ ], concurrent seats [ ], CI limit [ ], AI actions
per month [ ], storage [ ] GB, add-ons [ ].

### 5. Fees and payment

* Currency: [AED / USD]. Invoiced [annually in advance / on signature for
  one-off items].
* Payment due [30] days from invoice.
* Fees exclude VAT and other taxes, which the Customer pays.
* Additional entitlement ordered mid-term is invoiced pro rata to the end of
  the current term.
* Usage above the entitlement: the product warns at 80% and 100%, allows 10%
  more, then pauses new use of that kind. Overage is invoiced only if ordered
  *[Finance: confirm]*.
* Price changes on renewal: at most [x]% or [index], with [60] days' notice.

### 6. Special terms

[Any negotiated terms, for example a pilot, phased start, or an agreed
alternative governing law. If none, write "None".]

### 7. Agreement

This Order Form is governed by, and incorporates, these documents. If they
conflict, they apply in this order:
1. this Order Form (its special terms only, for the matters they expressly
   cover);
2. the Data Processing Agreement (DPP-03) on data protection matters;
3. the Service Commitments Schedule (LEG-05) and the Support Policy (SUP-01);
4. the **Terms of Service** version [saas-terms-YYYY-MM-DD] (SaaS) or the
   **End-User Licence Agreement** version [eula-YYYY-MM-DD] (deployed).

*[Legal: the current Terms and EULA are interim texts (LEG-01, LEG-02 pending).
Check the precedence clause here against Terms §16.2.]*

### 8. Signatures

| For [Intertec entity] | For [Customer] |
|---|---|
| Name: | Name: |
| Title: | Title: |
| Signature: | Signature: |
| Date: | Date: |

---

### Internal checklist before sending (remove from the customer copy)

- [ ] SKUs and quantities valid for the edition (no AI packs on Essentials,
      no storage packs on deployed, no premium support SKU on Enterprise)
- [ ] Prices approved by Finance; discount within the approved band
- [ ] Hosting region and AI transfer disclosed and accepted (DPP-04, AI-08)
- [ ] DPA attached for SaaS or for support access to a deployed installation
- [ ] Licence issued from the same order (`order_ref`) once signed
