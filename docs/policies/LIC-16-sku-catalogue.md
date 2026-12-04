# LIC-16: SKU catalogue

**Status: DRAFT — needs approval by Product and Finance.** All prices are
placeholders (`TBD`). SKU codes are proposals. The edition contents and limits
are the ones confirmed by Product and Sales on 2026-11-17 in the code.

*Internal (Sales, Finance, licence issuing).* Version 0.1, 2026-12-03. Source
of truth for entitlements: `backend/src/platform/licensing/editions.ts`, and
the licence envelope in `backend/src/platform/licensing/sdk/format.ts`.

---

## 1. Rules

1. **One SKU, one entitlement.** Every orderable SKU changes exactly one
   field (or one add-on flag) of the licence. Nothing on a licence comes from
   anywhere other than a SKU on the order, or the edition table that the base
   SKU selects.
2. **The base SKU fixes the licence header**: `edition`, `deployment` and
   `licence_type`. One order has exactly one base SKU line.
3. **Derived limits are not sold separately.** The included CIs, AI actions
   per agent and storage come from the edition table (§3) via
   `entitlementsFor()`. Only packs (§4.3) raise them.
4. Changing the edition table or pack sizes means changing `editions.ts`, then
   this catalogue, then the price sheet: in that order.

SKU format: `ARC-<edition>-<deployment>-<item>-<licence type>`
* edition: `ESS`, `PRO`, `ENT`
* deployment: `SAAS`, `DEP` (deployed)
* licence type: `SUB` (subscription), `PERP` (perpetual), `NP` (non-production)

## 2. Licence types by deployment

| Deployment | Licence types offered | Licence fields |
|---|---|---|
| SaaS | Subscription only | `licence_type=subscription`, `term_years`, `expires_at`; `binding=tenant:<id>` |
| Deployed | Subscription; or perpetual plus annual maintenance; non-production; evaluation | Perpetual: `expires_at=null`, `maintenance_until`. `binding=install:<uuid>`. `instances` counts production, nonprod and standby installs |

## 3. Edition table (what the base SKU brings)

| Edition | Features (`EDITION_FEATURES`) | CIs included | AI actions per agent per month | Storage (SaaS) | Add-ons included |
|---|---|---|---|---|---|
| Essentials (`ESS`) | service desk, service levels, knowledge, CMDB, import/export | 2,500 | 0 (no AI) | 100 GB | — |
| Professional (`PRO`) | Essentials + problem, change, approvals and forms, analytics, AI, SSO | 10,000 | 300 | 250 GB | — |
| Enterprise (`ENT`) | Professional + multiple organisations, audit and sync | 50,000 | 500 | 500 GB | premium support |

## 4. Catalogue

### 4.1 Base agent SKUs (named agents)

The unit is one named agent (an account with an agent profile, `AGENT_PROFILES`).
Requesters and portal users are free.

| SKU | Description | Licence field | Unit | Price |
|---|---|---|---|---|
| `ARC-ESS-SAAS-AGT-SUB` | Essentials, SaaS, named agent | header (ESS, saas, subscription) + `named_seats` | agent / year | TBD |
| `ARC-PRO-SAAS-AGT-SUB` | Professional, SaaS, named agent | header (PRO, saas, subscription) + `named_seats` | agent / year | TBD |
| `ARC-ENT-SAAS-AGT-SUB` | Enterprise, SaaS, named agent | header (ENT, saas, subscription) + `named_seats` | agent / year | TBD |
| `ARC-ESS-DEP-AGT-SUB` | Essentials, deployed, subscription | header (ESS, deployed, subscription) + `named_seats` | agent / year | TBD |
| `ARC-PRO-DEP-AGT-SUB` | Professional, deployed, subscription | header (PRO, deployed, subscription) + `named_seats` | agent / year | TBD |
| `ARC-ENT-DEP-AGT-SUB` | Enterprise, deployed, subscription | header (ENT, deployed, subscription) + `named_seats` | agent / year | TBD |
| `ARC-ESS-DEP-AGT-PERP` | Essentials, deployed, perpetual | header (ESS, deployed, perpetual) + `named_seats` | agent, one-off | TBD |
| `ARC-PRO-DEP-AGT-PERP` | Professional, deployed, perpetual | header (PRO, deployed, perpetual) + `named_seats` | agent, one-off | TBD |
| `ARC-ENT-DEP-AGT-PERP` | Enterprise, deployed, perpetual | header (ENT, deployed, perpetual) + `named_seats` | agent, one-off | TBD |

### 4.2 Concurrent agent seats and maintenance

| SKU | Description | Licence field | Unit | Price |
|---|---|---|---|---|
| `ARC-<ED>-SAAS-CON-SUB` (×3) | Shared (concurrent) agent session, SaaS | `concurrent_seats` | seat / year | TBD |
| `ARC-<ED>-DEP-CON-SUB` (×3) | Concurrent seat, deployed subscription | `concurrent_seats` | seat / year | TBD |
| `ARC-<ED>-DEP-CON-PERP` (×3) | Concurrent seat, perpetual | `concurrent_seats` | seat, one-off | TBD |
| `ARC-<ED>-DEP-MNT` (×3) | Annual maintenance (upgrades and standard support) for perpetual licences; quantity = agents + concurrent seats | `maintenance_until` (+1 year per term) | per seat / year | TBD (commonly a % of the perpetual price: Finance to decide) |

### 4.3 Packs

| SKU | Description | Licence field | Allowed with | Unit | Price |
|---|---|---|---|---|---|
| `ARC-PK-CI` | +1,000 configuration items (`PACK_SIZES.ci`) | `ci_limit` | all editions, both deployments | pack / year (subscription) or one-off (perpetual) | TBD |
| `ARC-PK-AI` | +5,000 AI actions per month (`PACK_SIZES.ai`) | `ai_actions_per_month` | **PRO and ENT only** (`orderProblems()` refuses it on ESS) | pack / year | TBD |
| `ARC-PK-STO` | +100 GB storage (`PACK_SIZES.storageGb`) | `storage_gb` | **SaaS only** (deployed has no storage limit) | pack / year | TBD |

### 4.4 Add-ons

| SKU | Description | Licence field | Allowed with | Unit | Price |
|---|---|---|---|---|---|
| `ARC-AO-BYOK` | Bring your own encryption key | `features: byok` | *[Product: which editions and deployments?]* | per tenant / year | TBD |
| `ARC-AO-DED` | Dedicated instance (single-tenant hosting) | `features: dedicated_instance` | SaaS | per instance / year | TBD |
| `ARC-AO-PSUP` | Premium support (SUP-01) | `features: premium_support` | ESS, PRO. **Included in ENT** (`EDITION_ADDONS`): never sell it to ENT | per tenant or install / year | TBD |

### 4.5 Non-production and evaluation

| SKU | Description | Licence field | Price |
|---|---|---|---|
| `ARC-<ED>-DEP-NP` | Non-production installation (test or staging), same edition as production | `licence_type=nonprod`; `instances.nonprod` | TBD (often free or a % of production) |
| `ARC-DEP-STBY` | Standby (disaster recovery) installation | `instances.standby` | TBD |
| `ARC-EVAL` | Evaluation licence | `licence_type=evaluation`, `expires_at` | Free |

A deployed installation with no licence runs a **30-day trial** without any
SKU (`trial` state in `licence.types.ts`).

### 4.6 Services (no licence entitlement)

These appear on the order form and invoice but never on the licence:

| SKU | Description | Unit | Price |
|---|---|---|---|
| `ARC-SVC-ONB` | Onboarding and configuration | fixed fee or day | TBD |
| `ARC-SVC-HYP` | Hypercare, 4 weeks (SUP-07). *[Product: included in onboarding, or sold separately?]* | fixed fee | TBD |
| `ARC-SVC-DAY` | Professional services day | day | TBD |
| `ARC-SVC-TRN` | Training session | session | TBD |

### 4.7 Licence fields that have no SKU

| Field | Why |
|---|---|
| `node_limit` | Kept for future event management, **not enforced** (`editions.ts`). Not sold; always 0 until the feature exists |
| `instances.production` | 1 per order by default. Additional production installs need a separate order *[Product to confirm]* |
| `grace_days` | Policy (normally 30), not sold |

## 5. Worked example

Order: Professional, SaaS, 25 agents, 2 CI packs, 1 AI pack, 1 storage pack,
3-year term.

| Line | SKU | Qty | Licence result |
|---|---|---|---|
| 1 | `ARC-PRO-SAAS-AGT-SUB` | 25 | edition PRO, deployment saas, subscription, `term_years=3`, `named_seats=25` |
| 2 | `ARC-PK-CI` | 2 | `ci_limit` = 10,000 + 2 × 1,000 = **12,000** |
| 3 | `ARC-PK-AI` | 1 | `ai_actions_per_month` = 25 × 300 + 5,000 = **12,500** |
| 4 | `ARC-PK-STO` | 1 | `storage_gb` = 250 + 100 = **350** |

The same arithmetic as `entitlementsFor()`, so the issuing CLI and this
catalogue cannot disagree.

## 6. Price sheet placeholder

Finance to fill in, one row per SKU above:

| SKU | List price (AED) | List price (USD) | Billing | Min qty | Discount band | Notes |
|---|---|---|---|---|---|---|
| `ARC-ESS-SAAS-AGT-SUB` | TBD | TBD | Annual in advance | TBD | TBD | |
| … | | | | | | |

## 7. Open questions

1. BYOK: which editions and deployments, and is it built? (It is a flag only
   today.)
2. Minimum agents per edition?
3. Do perpetual packs exist, or are packs subscription-only?
4. Is hypercare included in onboarding?
5. Partner and reseller SKUs or discounts?
