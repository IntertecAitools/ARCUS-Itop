# SUP-12: End-of-life policy for versions, editions and offerings

**Status: DRAFT — needs approval by Product, the Support lead, Finance and
Legal.** Notice periods in square brackets are proposals. The version support
window is set in PAT-02 (Versioning and support window, in review with the
release policy); this policy uses it and must stay in step with it and with
SUP-01 §7.

*Customer-facing once approved.* Version 0.1, 2026-12-04.

---

## 1. What this policy covers

How and with how much notice Intertec stops:
1. supporting a **software version** of Arcus Service Desk (section 3);
2. selling or renewing an **edition, add-on, pack or licence type** (section 4);
3. offering a **hosting option** or supporting a **platform** a dedicated
   installation runs on (section 5);

and what happens to your service and your data when it does (section 6).

## 2. The stages

| Stage | Meaning |
|---|---|
| **Generally available** | Sold, supported, receives fixes and new features |
| **End of sale** | No longer sold to new customers. Existing customers keep it, can renew it and add agents or packs to it, until end of support |
| **Maintenance** (versions only) | Receives security fixes and Severity 1 fixes only |
| **End of support** | No more fixes or SUP-01 support targets. For a version: help to upgrade only. For an edition or offering: no more renewals |
| **End of life** | Nothing more is provided. For SaaS offerings, the service stops and the contract-end process applies (section 6) |

## 3. Software versions

The rules are in PAT-02. In short:

| Version | Status |
|---|---|
| Current minor release (for example 1.7.x) | Generally available |
| Previous **two** minor releases | Maintenance: security fixes (within the PAT-03 targets) and Severity 1 fixes |
| Older minor releases | End of support: best-effort help to upgrade, no fixes, SUP-01 targets do not apply |
| Previous major release (for example 1.x after 2.0.0) | Maintenance for **12 months** after the new major release, at its last minor; then end of support |

* **SaaS customers are always on the current version.** Version end of life
  does not affect them.
* **Dedicated installations** should upgrade at least once a quarter. End of
  support for a version is announced in the release notes of the release that
  causes it and **by email to the customer's administrators at least 30 days
  ahead** (PAT-02 §3). For the end of a **major** version, the notice is at
  least **[12] months**.
* A **deprecated feature** keeps working for at least two further minor
  releases and 90 days, and is removed only in a major release (PAT-02 §2).
* **Pre-1.0 releases** (0.x) are early-access builds and are supported only
  until 1.0.0 has been generally available for **[90] days**.

**Perpetual licences.** A perpetual licence never expires, but upgrades need
current maintenance. A release that came out after your maintenance ended
will not accept the licence (the product tells you to keep the earlier
release or renew maintenance). When the version you keep reaches end of
support, it keeps running, without fixes or support. Renewing maintenance
restores upgrade rights to the current release.

## 4. Editions, add-ons, packs and licence types

Today's editions are Essentials, Professional and Enterprise (LIC-16). When
one of them, or an add-on, pack or licence type, is withdrawn:

| Commitment | Proposed |
|---|---|
| Notice of end of sale | **[12] months**, by email to the customer's administrators and contract contact, and in the release notes |
| Renewal after end of sale | Existing customers may renew on the same terms (subject to the normal price review) for at least **[24] months** after the end-of-sale date |
| Migration path | Intertec names an equivalent or better edition or add-on. Moving to it within the notice period costs no more than **[the customer's current price for the same agents and features]**, and needs no new implementation fee for features the customer already used |
| During a subscription term | Intertec does not remove or materially reduce features of your edition during your paid term (Terms §2.2; LEG-05 §4.4). An edition can only reach end of support at a renewal date |
| Licence keys | Existing licence keys keep working until their own expiry. A renewed licence is issued under the migration path |

**Features moving between editions.** If a feature moves to a higher edition,
customers who already have it keep it for the rest of their term and at least
one renewal. If a feature moves to a lower edition, customers on higher
editions keep it.

**Free items.** Evaluation and trial licences (30-day trial, `ARC-EVAL`) can
change at any time; they carry no end-of-life commitment.

## 5. Hosting options and platforms

| Item | Commitment |
|---|---|
| A SaaS hosting option or region (for example moving the shared SaaS to another country) | At least **[90] days'** notice before the primary storage location of customer data moves (DPA §5.3). The customer may object as in the DPA |
| The shared SaaS offering itself | At least **[12] months'** notice, with a migration path (for example a dedicated installation) |
| Platforms for dedicated installations: operating system, container runtime, database, browsers | Supported while the platform's own vendor supports it. When a platform approaches its vendor's end of life, Intertec ships support for a successor in a minor release before that date, and announces the end of support for the old platform at least **[6] months** ahead (PAT-02 §4) |
| Integrations with third-party services (identity providers, mail) | When a provider retires an interface (for example a mail protocol), Intertec moves to the replacement before the provider's date where it can, and tells affected customers as soon as the provider announces it |

## 6. Your data at end of life

When an offering you use reaches end of life and you do not move to the
migration path, your contract ends and the **contract-end process** applies:
a **30-day export window** with the full export of your data, then deletion
from the live service within 60 days and a deletion certificate. Copies in
backups expire on their own after the backup retention period, and the
certificate gives that date. (Operations procedure BKP-14.)

Dedicated installations hold your data on your own infrastructure; end of
support does not touch it.

## 7. How we tell you

| What | How | Minimum notice |
|---|---|---|
| End of support for a minor version | Release notes; email to administrators of dedicated installations | 30 days |
| End of support for a major version | Release notes; email; quarterly service review (Premium) | [12] months |
| End of sale of an edition, add-on, pack or licence type | Email to administrators and the contract contact; release notes; account executive | [12] months |
| End of support of an edition (no more renewals) | Same | [24] months after end of sale |
| Hosting location change (SaaS) | Email to the notice contact | [90] days |
| Platform end of support (dedicated) | Release notes; email | [6] months |

Notices are sent in English and Arabic (SUP-04).

## 8. Open points for approval

1. All notice periods in square brackets.
2. The migration-path price rule in section 4 (Finance).
3. Whether pre-1.0 customers (any SaaS customer before general availability)
   need a special statement.
4. PAT-02 is in review in a separate change; if its window changes, update
   section 3 and SUP-01 §7 together.
