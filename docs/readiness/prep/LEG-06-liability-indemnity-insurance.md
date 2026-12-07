# LEG-06: Liability cap, indemnity and data-loss clause options; insurance checklist

**Status: DRAFT OPTIONS PAPER for Legal and Finance.** Not legal advice: these
are options and market observations for Intertec's lawyers to decide on and
draft. Version 0.1, 2026-12-04. *Internal.*

**Owner:** Legal (clauses), Finance with an insurance broker (cover).
**Decisions needed:** sections 1–4 (one choice per row). **Action:** Legal
chooses, drafts into the Terms of Service (LEG-01), EULA (LEG-02) and DPA
(DPP-03 §9 refers to "the limits in the Terms"); Finance gets broker quotes for
the cover in section 5, **sized to the caps chosen**.

> The caps and the insurance must match. A super-cap for data breaches that is
> larger than the cyber policy limit leaves Intertec uninsured for the gap.

## Facts that shape the choice

* Arcus is multi-tenant SaaS on a single server in one region today; RPO ≤ 24 h,
  RTO ≤ 8 h, no restore test yet recorded (`docs/operations/disaster-recovery.md`).
  LEG-05 deliberately has **no uptime SLA and no service credits**.
* SaaS data is in the USA (DPP-04); some Gulf customers will push for higher
  data-breach caps because of that.
* The product contains AGPL and possibly GPL components (CMP-09). That affects
  how broad an IP indemnity Intertec can safely give.
* Customers include government and regulated buyers, who often table their own
  paper with **unlimited** liability. A fallback position is needed.
* Governing law: the order form leaves room for an alternative. Typical choices:
  UAE onshore law with UAE courts, or DIFC/ADGM law and courts (common-law,
  English-language). *[Legal: note that onshore UAE law limits how far liability
  can be excluded for some heads, e.g. fraud or gross negligence; check how a
  cap is treated under the chosen law.]*

## 1. General liability cap (each party)

| Option | Text idea | Pros | Cons |
|---|---|---|---|
| **1A** | Fees paid or payable in the **12 months** before the claim | Market standard for SaaS; easy to insure | Small for small customers; buyers push back |
| 1B | Greater of 12 months' fees and a fixed floor [AED X] | Fair to small customers | Floor must be insured |
| 1C | **Total fees** under the order (multi-year) | Easier to sell to government | Bigger exposure on 3-year deals |
| 1D | Fixed amount per order regardless of fees | Predictable | Out of step with deal size |

**Suggested starting position:** 1A, with authority for Sales to move to 1B or
1C only with Legal approval (see section 6).

## 2. Exclusions from the cap (uncapped or super-capped)

| Head | Usual market position | Suggested |
|---|---|---|
| Fraud, wilful misconduct, death/personal injury caused by negligence | Uncapped (often cannot be limited by law) | Uncapped |
| Customer's payment obligation | Uncapped | Uncapped |
| Breach of confidentiality | Sometimes uncapped; often super-cap | Super-cap (section 3) |
| Data protection breach / data security | Super-cap is now the norm | Super-cap (section 3) |
| IP indemnity (section 4) | Often uncapped, sometimes super-cap | Super-cap at 2–3× general cap, or uncapped for in-house code only |
| Customer's misuse / content indemnity | Uncapped or super-cap | Mirror Intertec's IP position |
| Indirect / consequential loss, lost profits, lost data, reputation | Excluded both ways | Excluded, **except** the data-loss remedy in section 3 |

## 3. Data-loss and data-breach options

| Option | What it says | Notes |
|---|---|---|
| **3A** Exclusive remedy: restore | Intertec's only obligation for lost or corrupted Customer Data is to restore from the latest backup at its own cost (LEG-05 §2.5 already says this) | Simple and matches what we can actually do (daily backups, 90 days). Buyers may say it is too thin |
| **3B** Restore + reasonable re-keying costs, within the general cap | Adds out-of-pocket cost of re-entering data lost since the last backup | Fairer; still capped |
| **3C** **Data super-cap**: data-protection and security breaches capped at [2–3×] 12 months' fees or a fixed [AED X] (whichever is higher) | Covers regulatory fines where insurable, notification costs, forensic costs, third-party claims | The common compromise. Size to the cyber policy |
| 3D | Uncapped data liability | Government/bank ask. **Avoid**, or only for a dedicated installation with a much higher price and specific insurance |

Also decide:
* whether **regulatory fines** are recoverable at all (often uninsurable or
  limited by law — Legal to advise);
* whether the cap is **per claim**, **per year**, or **aggregate over the
  term** (aggregate per contract year is easier to insure);
* whether the customer must keep its own exports for critical data (shared
  responsibility; the export tool exists).

**Suggested:** 3A for ordinary data loss + 3C for breaches of the DPA/security
obligations, with the super-cap number set **after** the broker quotes.

## 4. Indemnities

| Indemnity | Options | Suggested |
|---|---|---|
| **IP infringement by Intertec** | (a) Full IP indemnity for the Service; (b) indemnity for Intertec-written code and the Arcus brand only, open-source components "as is" under their licences; (c) none | **(b)**, with the usual remedies (modify, obtain a licence, or terminate and refund prepaid fees) and carve-outs (customer modifications, combinations, use outside the documentation, customer content) |
| Customer content / misuse | Customer indemnifies for its data, its users' conduct, and use in breach of the acceptable-use rules | Yes |
| Data protection | Mutual indemnity for each party's breach of data protection law | Within the data super-cap (3C), not uncapped |
| Third-party sub-processors | Intertec responsible for its sub-processors as for itself (DPA) | Yes, within the caps |
| Procedure | Prompt notice, control of defence, cooperation, no settlement without consent | Standard |

## 5. Insurance cover checklist (for Finance and the broker)

Give the broker: revenue forecast, number and type of customers (government,
banks, health), data volumes and where hosted (USA SaaS, UAE Azure), the caps
chosen above, the controls in place (MFA, backups, scans) and the gaps
(no ISO 27001 yet, no pen test yet, single region).

| Cover | What to ask for | Limit to consider | Check |
|---|---|---|---|
| **Cyber liability — first party** | Incident response and forensics, breach notification, data restoration, business interruption (including cloud provider outage — "dependent business interruption"), extortion/ransomware | ≥ the data super-cap | Sub-limits for BI and ransomware; waiting period (hours) |
| **Cyber liability — third party** | Privacy liability, network security liability, regulatory defence and fines **where insurable**, PCI not needed | ≥ the data super-cap | Territory covers UAE, GCC and the USA (data location); regulatory cover under UAE PDPL and KSA PDPL |
| **Professional indemnity / Tech E&O** | Errors, omissions, failure of the software or service to perform, implementation services, negligent advice | ≥ the general cap × [number of large contracts] | Covers SaaS **and** deployed software **and** implementation; contractual liability assumed under the caps; IP infringement extension |
| IP infringement extension | Defence costs for third-party IP claims | Matches IP super-cap | Open-source exclusions? |
| Crime / social engineering | Funds transfer fraud | Company decision | — |
| Directors and officers | Management liability | Company decision | — |
| General / public liability, employer's liability, medical | Statutory and office risks | As required in UAE | Usually exists already |

Questions to put to the broker:
- [ ] Are contractual liabilities above the legal default covered (we accept caps)?
- [ ] Is our US hosting and US AI processing (Amazon Bedrock) covered?
- [ ] Are customer-run (deployed) installations covered for software failure?
- [ ] What controls does the insurer require (MFA, offline backups, EDR, patching SLAs)? Which do we fail today?
- [ ] Retroactive date and run-off cover.
- [ ] Can customers be named as additional insured / receive certificates?
- [ ] Cost of raising limits (to price the "uncapped" ask in deals).

## 6. Negotiation fallback table (to agree once, then give Sales)

| Customer asks for | First answer | Fallback with Legal approval | Never |
|---|---|---|---|
| Higher general cap | 12 months' fees (1A) | 1B or 1C | Uncapped general liability |
| Uncapped data liability | Super-cap 3C | Higher super-cap, priced, if insured | Uncapped |
| Full IP indemnity incl. open source | 4(b) | Super-cap raised | Uncapped open-source indemnity |
| Service credits | None (LEG-05 §7) | Credits only once an availability SLA is approved | Credits with no cap |
| Their own paper | Our Terms | Their paper with our liability schedule attached | Their paper unreviewed |
