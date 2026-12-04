# Readiness prep: inputs for tasks only people or outside firms can finish

**Status: DRAFTS, version 0.1, 2026-12-04, from `main` at `4cf86b5a`.**
Nothing in this folder has been sent to anyone. Each document says on its first
lines who owns it, what they must decide, and what to do next. None of it is
legal, tax, accounting or certification advice: it is the brief and the
groundwork so the right person or firm can start straight away.

> **This repository is public on GitHub.** Do not add real prices, discount
> bands, customer names, contact details, test-account passwords or vendor
> quotes to these files. Keep filled-in copies in the owner's own document
> store.

**Naming rule** (as in `docs/policies/README.md`): customer-facing text says
"Arcus Service Desk" or "the service-management engine", never the upstream
product's name.

## Index

| Task | Owner | Decision or action needed | Ready document | Customer-facing parts |
|---|---|---|---|---|
| **SEC-17** Independent penetration test | Security lead | Decide test environment (no staging today), scope, budget, whether customers get a summary; invite 3 vendors under NDA; sign; book the window (proposed second half of January 2027) | [SEC-17 pen-test scope pack](SEC-17-pentest-scope-pack.md): scope, URLs, roles and test accounts, in/out of scope, rules of engagement, timing, report expectations, vendor shortlist criteria | Part F: customer summary letter template |
| **CMP-01** ISO/IEC 27001 | ISMS owner (management, to be named) + Security lead | Name the ISMS owner, approve the scope, choose a certification body (and consultant); work the gap list | [CMP-01 gap list and draft Statement of Applicability](CMP-01-iso27001-gap-list-and-soa.md): clauses 4–10 and all 93 Annex A controls (13 Met, 56 Partly, 23 Gap, 1 excluded) | — (SoA is shared under NDA only after approval) |
| **CMP-02** ISO/IEC 27017 / 27018 | Security lead, DPO | Whether to add both to the first ISO 27001 audit; confirm current editions | [CMP-02 control notes](CMP-02-iso27017-27018-notes.md) | — |
| **CMP-08** SOC 2 Type II | ISMS owner, Security lead | Whether SOC 2 is needed at all (ISO 27001 first is recommended); criteria; auditor | [CMP-08 readiness checklist](CMP-08-soc2-type2-readiness.md) | — |
| **CMP-06** KSA NCA ECC / CCC | Compliance lead (proposed) + Legal | Whether and how to sell in KSA; check every ⚑ ID against the official NCA / CST texts; CST registration question | [CMP-06 mapping outline and in-Kingdom hosting note](CMP-06-ksa-nca-ecc-ccc-outline.md) | — |
| **LEG-06** Liability, indemnity, insurance | Legal (clauses), Finance + broker (cover) | Choose cap, exclusions, data-loss and indemnity options; get broker quotes sized to the caps | [LEG-06 options paper and insurance checklist](LEG-06-liability-indemnity-insurance.md) | — |
| **LEG-08** Trademark | Legal | Confirm owning entity, marks (word, logo, Arabic), classes; choose an agent; send the brief; decide after clearance | [LEG-08 brief for a trademark agent](LEG-08-trademark-brief.md) (classes 9 and 42, UAE, KSA and GCC) | Brief goes to the agent |
| **LEG-09** Price-list approval | Finance, Product, Head of Sales | Fill in prices, bands and approvers **outside this repo**; sign off | [LEG-09 price-list approval template and discount matrix](LEG-09-price-list-approval-and-discount-matrix.md) | — |
| **LEG-11** VAT and invoicing | Finance + tax adviser | Answer V1–V19 | [LEG-11/12 question lists](LEG-11-12-vat-invoicing-and-revenue-recognition.md#leg-11-vat-and-invoicing) | — |
| **LEG-12** Revenue recognition | Finance + external auditor | Answer R1–R19 | [LEG-11/12 question lists](LEG-11-12-vat-invoicing-and-revenue-recognition.md#leg-12-revenue-recognition) | — |
| **SUP-02** Escalation matrix, L1/L2/L3 | Support lead | Fill in names and contacts; confirm timings | [SUP-02/05/10 support model](SUP-02-05-10-support-model.md#sup-02-escalation-matrix-and-l1l2l3-model) | Contacts later feed SUP-01 §6 |
| **SUP-05** 24×7 Sev-1 on-call rota | Support lead + Cloud Ops lead + HR | Rota members, allowance, paging tool; start before the first Premium customer | [SUP-05 section](SUP-02-05-10-support-model.md#sup-05-247-severity-1-on-call-rota-template) and the "Sev1 rota" sheet | — |
| **SUP-10** Staffing model | Support lead + Finance | Replace placeholder inputs with the sales forecast; set costs | [SUP-10 staffing calculator (xlsx)](SUP-10-staffing-calculator.xlsx), built by [`tools/build_staffing.py`](tools/build_staffing.py) | — |
| **IMP-09** Internal training and certification | Delivery lead + Support lead | Name cohort 1 and lead trainer; set up the training tenant; make the missing materials | [IMP-09 training and certification plan](IMP-09-internal-training-certification-plan.md) (uses the SUP-11 course pack) | — |
| **GTM-03** Reference customers | Marketing + account executives | Pick candidates; send the email; interview; get written approval | [GTM-03 case-study template and request email](GTM-03-reference-customer-and-case-study.md) | Request email; case-study template |
| **GTM-07** Azure Marketplace | Marketing, Product, Finance, Cloud Ops | Choose offer type ("Contact me" first is recommended); Partner Center account and verification; media | [GTM-07 listing text and checklist](GTM-07-azure-marketplace-listing.md) | Listing text |

## Findings that owners should know

These come out of preparing the packs; each is explained in the document named.

1. **No staging environment exists**, so a pen test either runs against
   production (two test tenants, gentle limits) or needs the staging Terraform
   applied first, which costs money and needs approval (SEC-17 A1).
2. **The 24×7 rota is not sustainable with today's likely team.** With the
   placeholder forecast, the calculator needs 5 support FTE for the workload but
   12 people for three rota lines at one week in four. Decide early who joins
   the rota (managers on the duty-manager line) or whether Premium waits
   (SUP-10 Model sheet).
3. **Any marketplace listing or customer letter must say SaaS data is in the
   USA**; only the dedicated Azure installation keeps data in the UAE, and AI
   drafting calls a US region for both (GTM-07, DPP-04). KSA government
   customers cannot be served from either today; the deployed edition on their
   own infrastructure is the practical first route (CMP-06 §4).
4. **"ARCUS" is a common word** and may be taken in classes 9/42; run the
   trademark clearance before spending on branding and the marketplace listing
   (LEG-08 D6).
5. **Liability caps and insurance must be decided together** (LEG-06).
6. Several documents reference work from PRs #93 (security/release
   policies), #94/#96 (deployed and Kubernetes packs), #95 (compliance
   register), #97 (sales/support docs) and #98 (public API). All are now merged
   into `main`; the referenced files exist. Statuses taken from the compliance
   register should be refreshed when its `controls.py` changes.

## Things to verify against official sources

Marked in the documents with ⚑ or *[check …]*: ISO standard editions and control
titles (buy the standards); SOC 2 criteria version (auditor); NCA ECC / CCC
IDs and the CST cloud framework (nca.gov.sa, cst.gov.sa); AWS and Microsoft
penetration-testing rules; Azure Marketplace limits, offer types and fees
(Partner Center docs); GCC trademark routes (agent); VAT, withholding tax and
e-invoicing rules (tax adviser).

## Regenerating the staffing workbook

```
python docs/readiness/prep/tools/build_staffing.py
```

It rewrites `SUP-10-staffing-calculator.xlsx` and prints the default results
computed in Python (`--check` prints them without rebuilding), so they can be
compared with Excel after it recalculates.
