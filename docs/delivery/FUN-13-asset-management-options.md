# FUN-13 — IT asset management: options paper

**For:** Product (decision) · **Status:** for decision · **Date:** 2026-12-03

**Question:** customers ask for IT asset management: tracking hardware through its life, stock, and the contracts and licences around it. Do we build it, rely on what the product already has, or integrate another tool?

**Recommendation in one line:** sell and deliver what exists today as **"asset tracking in the CMDB"** (option A, no build), and build a focused **Asset lifecycle** module (option B, about 6–8 weeks) for Professional and Enterprise next. Use sync sources for discovery tools (option D) per customer. Do not start a full ITAM suite (option C).

---

## 1. What the product already has

The system of record's CMDB already stores most asset data, and our generic record screens, import, sync, queries, export and audit already work on it.

| Need | Today | Where |
|---|---|---|
| Hardware register (PCs, servers, network devices, phones, tablets, peripherals…) | ✅ | Configuration management screens |
| Asset number, serial number, brand, model, model end of support | ✅ | Fields on every physical device |
| Lifecycle status | ✅ partly: four values — *stock*, *implementation*, *production*, *obsolete* | `status` on physical devices |
| Purchase date, end of warranty, date moved to production | ✅ | Fields on physical devices |
| Location (an office or a stockroom) | ✅ | `location` |
| Who uses it | ⚠️ only through the general contacts list (no single "assigned to" field, no role) | `contacts_list` |
| Supplier contracts with cost, dates, coverage, linked devices | ✅ | Provider contracts |
| Software licences: key, start / end date, perpetual, usage limit, installed instances | ✅ data; ⚠️ no compliance count on screen | Software / OS licences |
| Bulk load and repeated feeds | ✅ | Data import (CSV/Excel, dry run), sync sources |
| Reports ("warranty ends in 90 days", "in stock by location") | ✅ as saved queries and export (Professional) | Queries |
| Data quality ("devices with no serial", "no location") | ✅ | Audit rules (Enterprise) |
| Asset request (new laptop) | ✅ as a request form with approval (Professional) | Request forms, approvals |
| Impact of a device on services | ✅ | Impact view |

**What is missing:** an "assigned to" person with check-out / return history; lifecycle actions with rules (receive → deploy → return → retire); stock **quantities** (consumables, spares by model); expiry **alerts** (warranty, contract, licence end dates: notification rules today fire on ticket events, not on dates in configuration items); licence compliance (installed vs. allowed); cost and depreciation on the device; procurement (purchase orders, receiving); barcode / QR scanning; discovery agents.

## 2. Options

| | A. Workaround with what exists | B. Asset lifecycle module | C. Full ITAM suite | D. Integrate a discovery / ITAM tool |
|---|---|---|---|---|
| **What** | Configure and document the CMDB as an asset register: stockrooms as locations, status for lifecycle, saved queries for expiries and stock, audit rules for data quality, a new-hardware request form, import from the customer's spreadsheet | An **Assets** area in our app over the existing classes: asset register with lifecycle actions; assigned user and history; stockroom view (counts by model and location, low-stock threshold); expiry dashboard and daily email digest (warranty, contracts, licences); licence compliance view; "fulfil from stock" on a hardware request | Everything in B plus procurement and purchase orders, receiving, consumables with quantities, depreciation and cost centres, mobile barcode scanning, software metering, disposal certificates | Pull devices and software from a tool the customer already runs (discovery or ITAM) into the CMDB through a sync source, on a schedule |
| **Effort** | 2–3 days per customer (delivery), plus 3 days once for a standard configuration pack and guide | **6–8 weeks** for one developer + 1 week QA/docs (estimate in section 3) | 4–6 months, a small team | 1–3 weeks per connector, depending on the tool's export |
| **Needs a system-of-record extension?** | No | Small one: "assigned to" person and a cost field on physical devices (the README rule: a field the datamodel lacks is a small extension, never an edit to the engine) | Several | No (uses sync sources) |
| **Risk** | Low; honest only if sold as tracking, not ITAM | Medium; fits the existing module pattern (like auto-close, dispatch) | High; long, competes with specialist tools | Low per connector; each tool's export differs |
| **Customer value** | Covers small customers and audits | Covers what most mid-size service desks ask for | Covers procurement-led buyers | Removes manual inventory |
| **Competitive gap closed** | Small | Most of it for our segment | All | Discovery, which we will not build |

## 3. Option B in more detail (effort estimate)

| Piece | Days |
|---|---|
| Datamodel extension: assigned-to person, cost and currency on physical devices; install and upgrade notes | 3 |
| BFF module `assets`: register list with filters; lifecycle actions (receive into stock, deploy to a person, return, send for repair, retire) with required fields and history; rules (e.g. cannot deploy without serial) | 8 |
| Stockroom view: counts by model × location, low-stock threshold per model, "fulfil from stock" picker on a hardware request | 6 |
| Expiry dashboard + daily digest job (warranty, provider contracts, licences ending in 30/60/90 days), per tenant, reusing the mailer and the auto-close job pattern | 5 |
| Licence compliance: allowed (usage limit) vs. installed instances per licence and software, with drill-down | 3 |
| Frontend screens (register, asset page with lifecycle actions, stock, expiry, compliance), mock handlers, Arabic strings | 10 |
| Edition gating (licence feature), tenancy, rights (Configuration Manager edits; agents read) | 2 |
| Tests (unit, live e2e script, browser journey), docs, UAT scripts (IMP-05), training module (SUP-11) | 5 |
| **Total** | **≈ 42 days ≈ 8 weeks**, one developer; 6 weeks with two |

Assumptions: builds on existing record screens, import, sync and notifications; no procurement, no depreciation, no scanning; English and Arabic UI.

## 4. Edition placement (proposal)

| Edition | Asset scope |
|---|---|
| Essentials | Asset register as today (CMDB fields, import, export) |
| Professional | Option B: lifecycle actions, assigned user, stock, expiry digest, licence compliance |
| Enterprise | As Professional, plus stock and expiry views across organisations; audit rules for asset data |

This needs a new licence feature (for example `assets`) in the edition table, decided with Sales.

## 5. Recommendation and decisions needed

1. **Now (no build):** adopt option A as the standard answer. Delivery writes a one-page "asset tracking with the CMDB" configuration pack (stockrooms as locations, status meanings, the six saved queries, two audit rules, the new-hardware form). Sales and the website say **"asset tracking in the CMDB"**, not "IT asset management", until B ships (see FUN-02).
2. **Next quarter:** approve option B (≈ 8 developer-weeks) and its place in Professional.
3. **Per customer:** offer option D when they run a discovery or inventory tool; price as integration days.
4. **Not now:** option C. Revisit if procurement-led deals become a pattern (track lost deals that cite it).

Decisions for Product: approve 1–4; choose the licence feature name; confirm the edition placement.
