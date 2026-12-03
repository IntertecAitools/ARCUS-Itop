# GTM-01 — Demo tenant and demo scripts per edition

**Status:** drafted; the demo tenant is **not loaded anywhere yet** (needs a decision on where, see section 2) · **Owner:** Pre-sales

## 1. What exists

| Item | Where | Notes |
|---|---|---|
| Realistic demonstration data | `backend/scripts/demo-data/` (`content.mjs`, `seed.mjs`, `seed-app.mjs`) | An IT services provider running IT for **ten fictitious UAE client companies** (hospitality, logistics, healthcare, retail, engineering, property, shipping, schools, finance, utilities): offices, ~300 people, 8 IT teams, a service catalogue, Platinum / Gold / Silver service levels with business hours and UAE holidays, servers, PCs, network devices and applications, **six months of incidents and requests** (including major incidents), 10 problems with root causes, 12 change types (routine, normal, emergency), knowledge articles, saved reports, assignment rules, auto-close, time logged and drafts. Seeded and repeatable; writes a manifest so it can be removed again. |
| Where it is loaded today | The IRAOPS installation on Azure (customer-specific) | Not usable for other prospects: it carries the customer's name. |
| Provider name | Now settable | This delivery pack made the provider's name, email domain and tenant settable (`DEMO_PROVIDER`, `DEMO_DOMAIN`, `DEMO_TENANT`); defaults stay IRAOPS so that installation is unchanged. |
| Product sample data | `frontend/src/mocks` | Small built-in sample used for screenshots and UI work; not a demo environment. |

## 2. The demo tenant

**Recommendation:** one Arcus sales demo tenant per region, built from the same data under a neutral, obviously fictitious provider name.

| Setting | Proposed value |
|---|---|
| Provider (the installation's own organisation) | **Sandline IT Services** |
| Email domain | `sandline-it.example` (the `.example` domain is reserved, so no email can reach a real person) |
| Tenant id | `demo` |
| Host name | `demo.<our SaaS domain>` (to be decided) |
| Accounts | One per demo role, all with MFA: `demo.admin`, `demo.agent` (Support Agent), `demo.desk` (Service Desk Agent), `demo.problem`, `demo.change.sup`, `demo.change.impl`, `demo.change.approver`, `demo.portal` (Portal user), `demo.approver` (portal approver) |
| Reset | Weekly: remove with the manifest and seed again, so dates stay recent ("six months up to today") |

### Where to load it — needs a decision (not done)

Loading the data writes to a running installation, so it is **not done in this delivery pack**. Options:

| Option | Cost | Notes |
|---|---|---|
| A. A `demo` tenant on the SaaS production platform | No new infrastructure; shares production | Demo data sits beside customer tenants (separated by tenancy). Needs Operations approval. |
| B. A separate small demo installation | New cloud cost | Cleanest; can reset freely. Needs a cost approval. |
| C. Local Docker on a pre-sales laptop | None | For offline demos; follow `backend/README.md`, "Local iTop". |

### How to build it (once the place is approved)

On the target installation, with its `prod.env`, following the comments at the top of `seed.mjs` and `seed-app.mjs`:

1. Rename the installation's own organisation to *Sandline IT Services*.
2. Create the tenant: `tenants set demo --name "Sandline IT Services" --domain <host> --all-orgs` (after step 3 the client organisations exist; re-run `set` with `--all-orgs`).
3. Run `seed.mjs` with `DEMO_PROVIDER="Sandline IT Services" DEMO_DOMAIN=sandline-it.example`, then apply the `sla.sql` it writes.
4. Run `seed-app.mjs` with the same two settings and `DEMO_TENANT=demo`.
5. Set the branding (name, colour, logo) for the tenant, create the demo accounts, add one **approval rule** on the new-laptop subcategory with `demo.approver` as approver (the seed loads request forms but no approval rules), and issue a licence for the edition being shown (or one Enterprise licence and show only the modules of the edition in the script).
6. Run the IMP-06 day-one smoke test against it.

To remove: the manifest lists every record created.

## 3. Demo scripts

Every script follows the same story: **Sandline IT Services** runs IT for ten companies in the UAE. Keep to the prospect's world: for a hospital, use *Marjan Bay Medical Centres*; for a bank, *Corniche Capital Finance*; for logistics, *Wadi Crest Logistics*.

Before every demo: sign in to each account once (MFA), check the dashboard has recent data, close stray browser tabs, set the language the prospect expects (Arabic interface available).

### Essentials — 20 minutes ("a service desk that runs itself")

| Min | Show | Say |
|---|---|---|
| 0–2 | Portal home as `demo.portal` (a Marjan Bay employee) | "This is all an employee ever sees: in English or Arabic, on any phone." |
| 2–5 | Raise a request: *Network access → VPN*; note the **Expected by** date | "The service level of their company's contract sets this date, counting business hours and UAE holidays." |
| 5–8 | As `demo.agent`: the request arrived in **My team's queue** via an assignment rule; **Take it**; reply | "Nobody triaged it: the rule sent it to the right team. Whoever is free takes it." |
| 8–10 | Back in the portal: the reply shows; **Confirm and close** with a rating | |
| 10–13 | **Incidents**: open an existing P1; put **on hold** with a next-action date; show *overdue holds* | "Nothing waits forever: every hold has a date, and overdue ones jump to the top." |
| 13–15 | **Major incident** banner on the dashboard; a stakeholder update to all callers | "One outage, one update, everyone told." |
| 15–17 | **SLA dashboard**: breached / at risk by team and customer; drill into at-risk | "You see the breach coming, not after." |
| 17–19 | **Knowledge**: an article from review to the portal; **Configuration items**: a server and its impact view | |
| 19–20 | Wrap-up: Essentials includes all of this; Professional adds problems, changes, approvals, forms and SSO | |

### Professional — 35 minutes ("full ITSM, without the weight")

Everything in Essentials, shortened to 12 minutes (portal request, queue, SLA dashboard), then:

| Min | Show | Say |
|---|---|---|
| 12–16 | **Request forms**: the new-laptop form (start date, job title, device, accessories); raise it in the portal; it waits for **approval** | "Forms per service, approvals by rule. The approver answers from the email, the app or the portal." |
| 16–18 | As `demo.approver` in the portal: **Approve**; the request moves on | |
| 18–24 | **Problem trends** → *Recurring Wi-Fi driver crashes on Latitude 5440 laptops*; root cause, evidence; (AI draft if enabled); **Create known error** | "Repeats become one problem, one root cause, one workaround every agent can use." |
| 24–31 | **Changes**: *Emergency patch for VPN vulnerability* → CAB & plans, risk score, **CAB decision** as `demo.change.approver`; **Change calendar** with a clash and a blackout window | "Plans required by type, risk scored, the board decides on one screen, and the calendar shows what lands when." |
| 31–33 | **Post-implementation review** on a finished change; **PIR due** list | |
| 33–35 | Single sign-on (show the sign-in button), saved queries and export; wrap-up | |

### Enterprise — 45 minutes ("many organisations, one desk, full control")

Professional, shortened to 25 minutes, then:

| Min | Show | Say |
|---|---|---|
| 25–30 | **Multiple organisations**: sign in as an agent restricted to *Corniche Capital Finance*; only that company's tickets, CIs and dashboards | "Each organisation sees only its own. Separation is tested on every release." |
| 30–34 | The customer's **own administration** (Organisation page): branding, email domains, self-registration | "Each organisation can run its own branding and sign-up, within your platform." |
| 34–38 | **Data-quality audit**: run all; open a failing rule (e.g. servers with no owner) | "Audit rules keep the CMDB honest, written without code." |
| 38–41 | **Sync sources**: a repeated feed from an inventory tool; **Data import** with a dry run | |
| 41–43 | **Licence page**: edition, agents used, limits; premium support included | |
| 43–45 | Deployment choices: our SaaS, a dedicated installation in the UAE (for example on Azure UAE North) or the customer's own data centre; offline licence activation; wrap-up | |

### Do not demo or promise

Features not built today (see FUN-02): Microsoft Teams or Slack alerts, monitoring-tool alerts into incidents, LDAP / Active Directory people sync, a published customer API and webhooks, scheduled email reports, a chatbot, a status page. If asked, say "on the roadmap" only where Product has confirmed it.

## 4. Follow-ups

- Decide where the demo tenant runs (section 2) and who owns the weekly reset.
- Licence per edition for the demo (or a rule for showing only the edition's modules).
- A 2-minute recorded video of each script for the website and sales emails.
