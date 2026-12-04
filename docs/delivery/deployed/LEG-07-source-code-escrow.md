# LEG-07: Source-code escrow option — outline for legal review

**Status: DRAFT OUTLINE — for Legal, Product and Finance. Not legal advice.**
This is the commercial and technical outline from which Legal writes (or
chooses an escrow agent's standard) agreement. Nothing here has been agreed
with an escrow agent. Prices are placeholders.

*Internal.* A customer-facing one-page summary (§8) can be issued once Legal
approves. Version 0.1, 2026-12-04.

---

## 1. Why customers ask for it

Deployed customers (especially government and regulated buyers) depend on
software they did not write and cannot maintain themselves. Escrow gives
them a way to keep it running if Intertec can no longer support it: the
source code and everything needed to build it are held by an independent
agent and released to the customer only if a defined event happens.

Escrow is an **option**, sold to deployed customers (subscription or
perpetual). It is not offered for SaaS (where the risk is continuity of the
service, covered by data export and exit: `docs/operations/data-export.md`,
`docs/operations/contract-end.md`).

## 2. Structure

| Choice | Proposal |
|---|---|
| Agreement type | **Multi-beneficiary (single deposit, many customers join)** as the default: one deposit kept current, each customer signs a joining form. A **single-beneficiary (three-party)** agreement only when a customer insists, at its cost. |
| Escrow agent | An established international agent with a Middle East presence. Shortlist for Legal and Procurement: NCC Group, Escrow London, Iron Mountain, EscrowTech, or a UAE-based agent if a customer's procurement requires one. |
| Governing law | *[Legal: the agent's standard law, or UAE / DIFC / ADGM to match our customer contracts.]* |
| Who pays | The customer pays the escrow fee for its beneficiary registration (and any verification it asks for), passed through with a handling fee; Intertec pays for the master deposit. *[Finance to confirm.]* |

## 3. What is deposited

| Item | Detail |
|---|---|
| Arcus source code | Frontend, application server (BFF), engine extensions, build files, database migration scripts, deployment files (compose, Helm when released), the release's settings templates |
| The engine as built | The exact open-source engine source at the version and commit we ship, with our changes, so the deposit builds without reaching upstream |
| Build instructions | A document that takes a competent developer from a clean machine to the same images we ship, including the pinned base images and how to get them |
| Third-party dependency list | The lock files and the licence inventory (`docs/policies/cmp-09/`). Optionally a mirror of the npm and composer packages, so the build works if a registry disappears |
| Technical documentation | Architecture, API reference, data model, operations and upgrade guides |
| Release notes and a version map | Which deposit matches which customer release |
| **Excluded** | Intertec's private signing keys and licence-issuing keys; credentials; customer data; Intertec's internal tooling unrelated to running the product. *[Legal and Product: on release, the customer needs a way to run without a licence from Intertec: see §5.3.]* |

**Deposit frequency:** every major release and at least **every 6 months**,
within 30 days of the release. The agent confirms receipt to each
beneficiary.

## 4. Verification levels (offered at the customer's choice and cost)

| Level | What the agent checks | Price |
|---|---|---|
| 1. Deposit check (standard) | Files arrived, readable, virus-free, an inventory matches the list in §3 | included in the agent's fee |
| 2. Build verification | The agent's engineers build the images from the deposit using our instructions, in a clean environment | TBD (agent's quote) |
| 3. Full verification | Level 2, plus the built software is installed and passes a functional test script (the UAT smoke set) | TBD (agent's quote) |

Intertec's effort to support a level 2 or 3 verification is charged as
professional services days (`ARC-SVC-DAY`).

## 5. Release events and the licence on release

### 5.1 Release events (proposed)

The agent releases the deposit to a beneficiary customer if:
1. Intertec becomes insolvent, enters liquidation or an equivalent process,
   or stops trading; or
2. Intertec stops supporting the product (announces end of life without a
   successor, or stops providing support and maintenance for the product
   generally), and does not cure within **60 days** of the customer's
   notice; or
3. Intertec materially fails to provide the support the customer has paid
   for, on a Severity 1 issue, and does not cure within **30 days** of the
   customer's written notice, *[Legal: decide whether to include this; it
   is the most disputed trigger]*; or
4. The product is sold to a third party who does not assume Intertec's
   support obligations.

**Not** release events: a price increase, a dispute about features, end of
the customer's own subscription, or Intertec ending support for an old
version while supporting a current one.

Disputed releases follow the agent's standard dispute process (usually expert
determination, short time limits).

### 5.2 Licence on release

On release the customer receives a **limited, non-exclusive,
non-transferable licence** to use, copy, modify and build the deposited code
**only to support and maintain its own licensed installation(s)**, for the
remaining term of its licence (subscription) or perpetually (perpetual
licence), with third parties (contractors) allowed under confidentiality.
No right to sell, sublicense or offer the software as a service to others.
Confidentiality continues.

### 5.3 Licence checking after release

A released customer cannot get new licences from Intertec. The licence
check must not stop it working. Options for Product and Legal:
* the deposit includes a documented switch (the existing `LICENSING=off`
  setting turns the check off entirely: `docs/deployment.md`, "Licensing"),
  and the licence on release permits using it; *recommended: simplest and it
  already exists;* or
* a long-validity "escrow" licence held by the agent with the deposit.

## 6. Open-source components

The service-management engine underneath Arcus is open source under the
**AGPL-3.0**, and the engine image includes other open-source components
under GPL-family licences (CMP-09). Customers who receive the software
already have rights to the source of those components under their licences,
regardless of escrow. Escrow adds what is not open source: Arcus's own code
and the build knowledge. Legal must make sure the escrow agreement and the
customer licence do not contradict the open-source licences (for example,
the confidentiality clause must exclude open-source code).

## 7. Prices (placeholders)

| SKU *(proposed)* | What | Price |
|---|---|---|
| `ARC-ESC-MB` | Join the multi-beneficiary escrow, per customer per year | TBD (agent's fee + Intertec handling) |
| `ARC-ESC-SB` | Single-beneficiary agreement set-up (one-off) and yearly fee | TBD |
| `ARC-ESC-VER2` / `VER3` | Build / full verification, per verification | TBD (agent's quote + Intertec days) |

## 8. Customer-facing summary (draft, for the proposal)

> **Source-code escrow (optional).** For customers who run Arcus Service Desk
> in their own environment, Intertec offers source-code escrow with an
> independent escrow agent. The Arcus source code, build instructions and
> documentation are deposited with the agent at every major release and at
> least every six months. If Intertec ceases to trade or stops supporting
> the product, the agent releases the deposit to you, with a licence to
> maintain your own installation. Build and full verification of the deposit
> are available at extra cost.

## 9. Decisions needed

1. Offer escrow at all, and to which customers (all deployed, or Enterprise
   only)?
2. Multi-beneficiary agent choice and the master deposit cost.
3. The release event list, especially trigger 3.
4. §5.3: confirm `LICENSING=off` as the post-release route.
5. Who in Engineering owns making and checking the deposit at each release
   (a pipeline job that produces the deposit archive is the reliable way).
