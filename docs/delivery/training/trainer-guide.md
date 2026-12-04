# Trainer guide (SUP-11)

For Arcus trainers and the customer's internal trainers (course C). Read
with the course outlines (SUP-11) and the slide outlines.

## Before every delivery

| When | Do |
|---|---|
| 5 working days before | Confirm attendees, roles, edition; agree online or room; send joining instructions (bring a phone with an authenticator app if password sign-in is used) |
| 2 days before | Reset the training tenant (training-tenant.md); check `trainee01`…`trainee12` sign in; print exercise cards, knowledge checks, attendance sheet |
| Day before | Run through the demo script below on the training tenant; check projector / screen share; open the guides in the docs portal |
| On the day, 30 min before | Sign in to the trainer account and the demo portal account in two browsers; open the dashboard and the portal home |

## Timing rules

- Keep to the module times in SUP-11; if behind, shorten demos, never the exercises.
- Edition: drop (Pro) modules for Essentials, and (Ent) parts for non-Enterprise customers. Announce it at the start.
- Breaks: 15 minutes mid-morning and mid-afternoon; 45-minute lunch.

## Demo scripts

Each demo is 3–5 minutes on the training tenant. Accounts: `trainer.admin`
(Administrator), `trainer.agent` (Service Desk Agent, Change Implementor,
Problem Manager), `trainer.portal` (Portal user), `trainer.manager` (portal
user, approver).

### Agent course

| Module | Script |
|---|---|
| B1 | Sign in as `trainer.agent`; show dashboard figures, My Assignments, the bell; Ctrl+K "SLA"; switch to Arabic and back |
| B2 | Incidents → New; caller "Omar", service *Email*, subject "Outlook keeps asking for password"; impact Department, urgency High → priority shows; show possible duplicates; Save draft; reopen from My drafts; Submit |
| B3 | On that incident: Dispatch to team *Service Desk*; switch to `trainee` view: My team's queue → Take it |
| B4 | Pending with reason "Waiting for user", next-action date yesterday → overdue red at top of My Assignments; Resume; Resolve with code and text; open the portal as `trainer.portal` and show the Resolved request with Confirm / Reopen |
| B5 | Override priority with reason; Log time 30 min; Time logged |
| B6 | Portal as `trainer.portal`: request *New laptop* with form answers; staff side: Request details; (Pro) as `trainer.manager`: Approvals → approve |
| B7 | Declare incident major; link two children; send stakeholder update to all callers; show the dashboard banner; clear it |
| B8 | SLA dashboard: click "at risk" for Service Desk; open the oldest |
| B9 | Knowledge → new FAQ from a resolved ticket; Submit for review; as reviewer approve; show in portal |
| B10 | Problem trends → recurring group → Open a problem; link incidents; Root cause tab; Create known error |
| B11 | Change → normal; CAB & plans; risk questionnaire; Plan; Awaiting CAB decision; calendar clash |
| B12 | Filter incidents by priority; copy the address; export to Excel with 4 columns; CI impact view |

### Administrator course

| Module | Script |
|---|---|
| A2–A3 | Records → Person: new person; Users → New user with Service Desk Agent, limited to one organisation; sign in as them in a private window; disable; show refusal |
| A4 | Records → Service + 2 subcategories; add to a customer contract; portal shows it for that organisation only |
| A5 | Service levels: SLT TTR 8 h P2; SLA; contract link; Business hours Sun–Thu 08–17 + holiday; raise P2 Thursday 16:30, read deadline (next Sunday 15:30 if no holiday) |
| A8 | Assignment rules: rule "Service = Network → Network team" above catch-all; Test with a sample; raise by portal |
| A9 | Notification rule "High priority created → team" in Test mode, test address = trainer; trigger; Recently sent; switch On |
| A13 | Data import → Person, upload `sample-import/people-20.csv`; map; key email; Preview shows 2 errors; fix; run; download report |

## Common questions

| Question | Answer |
|---|---|
| Can we import old tickets? | Not with the wizard. Arcus can script a migration (quoted in the project); most customers re-raise open tickets and keep the old tool read-only. |
| Why can't I see Problems? | Professional edition and the Problem Manager profile are both needed. |
| Why did my SLA deadline jump to Sunday? | The clock counts only business hours of the contract's coverage window, and skips holidays. |
| Can a customer see private notes? | No. Only updates for the caller are visible in the portal and email. |
| Who can approve their own knowledge article? | Nobody; another reviewer must approve. |
| The rule I wrote doesn't fire | Assignment: first match wins, check order. Notifications: is it On, not Test? |
| Is AI saving things by itself? | Never. It drafts; a person saves. |
| Can I change the sign-in method / mailbox? | Ask Arcus support; these are installation settings. |

## After the delivery

Collect attendance, knowledge check scores and feedback forms; enter them in
the training record; issue certificates to those who passed (A: 70 % on both
checks; B: 70 % and the practical checklist); send the completion report to
the project manager within 2 working days.
