# Arcus Service Desk — Administrator guide

**Version:** draft 0.1 (English) · **For:** the customer's service desk administrators and process owners · **Reviewed against release:** not yet (to do at the first release cut, see the end of this guide)

This guide covers the work of an administrator: people and accounts, the service catalogue, service levels, routing and notifications, the rules for problems, changes and knowledge, data import, reporting, branding and the licence. It assumes you know the agent's screens (see the [Agent guide](agent-guide.md)). Sections that need the **Professional** or **Enterprise** edition are marked; screens your edition does not include are not shown in your menu.

Everything in this guide is done in the product. You never need another tool. Your platform settings (sign-in method, mail server, backups, the web address) are set at installation by Arcus or your IT team; ask your Arcus contact to change them.

---

## 1. The Administration menu

Administrators see two extra groups in the sidebar:

| Group | Screens |
|---|---|
| **Administration** | Users, Organisation admin (Enterprise), Notifications, Request forms (Professional), Service levels, Business hours, Assignment rules, Auto-close, Change plan rules, Change risk questions, Change blackouts (Professional), Knowledge reviewers, Licence |
| **Data administration** | Data import and sync sources, Records (every record type), Audit (Enterprise) |

Press **Ctrl + K** and type a screen's name to jump to it.

**Records** is the general-purpose editor: it lists every kind of record (organisations, locations, people, teams, services, contracts, configuration items and more) with filters, export, and a form to create or change one. Several sections below say "in Records": open **Records**, pick the record type, then **New** or open an existing one.

## 2. Organisations, locations, people and teams

| Record | What it is | Where |
|---|---|---|
| **Organisation** | Your company and, if you serve others, each client company. Contracts, people, CIs and tickets belong to one | Records → Organization |
| **Location** | A site or office of an organisation | Records → Location |
| **Person** | Anyone who raises or works tickets. Every account belongs to a person | Records → Person |
| **Team** | A group of agents that tickets are dispatched to (for example *Service Desk*, *Network*) | Records → Team; add members on the team's **Members** tab |

Tips:

- Keep one person per real person, matched by **email**: email is how email-to-ticket and single sign-on recognise people.
- A person's **manager** is used by approval rules ("the requester's manager").
- To load many at once, use **Data import** (section 10).

**Enterprise, several client organisations:** **Organisation admin** lists the organisations you manage, their teams and people, the **email domains** each one claims (so emails from `@client.com` land in that client's tickets and, if enabled, its staff can register themselves) and its **branding**.

## 3. Accounts and access

**Users** lists every account: who can sign in, with which profiles and to which organisations.

### Creating an account

1. **Users → New user.**
2. Choose the **person** (create the person first if needed).
3. Enter the **login** (usually the email address) and, for password sign-in, a first password; or leave the password empty when the person signs in with single sign-on.
4. Pick the **profiles** (below).
5. Optionally limit the account to some **organisations**; empty means all.
6. **Save.** The user signs in and, with password sign-in, sets up the authenticator app on first sign-in if MFA is required.

### Profiles

| Profile | Can |
|---|---|
| **Portal user** | Raise and follow their own requests in the portal |
| **Portal power user** | Also see the requests of colleagues in their organisation |
| **Support Agent** / **Service Desk Agent** | Work incidents and requests |
| **Problem Manager** | Work problems and known errors |
| **Change Implementor**, **Change Supervisor**, **Change Approver** | The change roles (Professional) |
| **Configuration Manager** | Maintain configuration items |
| **Service Manager** | Maintain services, contracts and SLAs |
| **Administrator** | Everything, including the Administration menu |

Staff profiles make an account a **named agent**, which counts against your licence (section 13). Portal users never count.

### Changing and removing access

- Changing an account's profiles or organisations takes effect at once: the user is signed out everywhere and signs in again with the new rights.
- **Disable** an account when someone leaves; their history stays. Do not delete people who have tickets.
- **Password:** an administrator can set a new password; the user is signed out everywhere.
- **Lost authenticator:** the user signs in with a recovery code; if they have none left, an administrator resets their MFA from the user's page so they set it up again.
- **Break-glass account:** one administrator account that can sign in with a password when single sign-on is down. Keep its password and MFA in your vault; every use is logged.

## 4. Service catalogue

The catalogue decides what the portal offers and which services tickets are logged against.

| Record | Example | Where |
|---|---|---|
| **Service family** | *Workplace* | Records → Service Family |
| **Service** | *Laptops and desktops* | Records → Service |
| **Service subcategory** | *New laptop*, *Laptop repair* | Records → Service Subcategory (on the service) |
| **Customer contract** | *Contoso — standard support* | Records → Customer Contract: links an organisation to the services it may request, and to their SLA |

A portal user sees a service only if their organisation has a customer contract that includes it. After adding a service, add it to the right contracts, then check the portal as a test user.

## 5. Service levels

| Concept | Meaning |
|---|---|
| **SLA target (SLT)** | One target: for example *TTR 8 hours for priority 2 incidents* |
| **SLA** | A set of targets (TTO and TTR for each priority and ticket type) |
| **Contract link** | Each service on a customer contract runs under one SLA |
| **Business hours** | The coverage window and holidays the clocks count in |

1. **Service levels**: create the targets and group them into an SLA; then pick, for each customer contract's service, the SLA it runs under.
2. **Business hours**: create the coverage window (for example Sunday–Thursday 08:00–17:00) and holidays, and attach it.
3. Raise a test ticket and read its deadlines on the ticket. Clocks stop while a ticket is pending.

The **SLA dashboard** shows how tickets are doing against these targets; agents see it too.

## 6. Request forms (Professional)

**Request forms** adds questions to a service or subcategory, asked when someone raises a request in the portal (for example *Which laptop model?*, *Cost centre*, *Start date*). For each question choose its type (text, number, choice, date, yes/no), whether it is required, and the order. **Preview** shows the form as a requester sees it. Answers appear under **Request details** on the ticket.

## 7. Approvals (Professional)

Approval rules say which requests need someone's approval before work starts, and who approves: a named person, the requester's manager, or a team. Rules are attached to services or subcategories (Records → approval rule). Approvers can name a **stand-in** while away. Approvers decide from **Approvals** in the staff app, the portal, or the link in the email. Test each new rule by raising a request as a portal user.

## 8. Routing: assignment rules and team queues

**Assignment rules** send new tickets to a team automatically, by ticket type, organisation, service, subcategory and category. Rules are checked top to bottom and **the first match wins**, so put specific rules above general ones and keep a catch-all at the end (for example *everything else → Service Desk*). Use **Test** to see which rule a sample ticket would match before saving.

Tickets dispatched to a team wait in **My team's queue** for its members to take. A team's members are maintained on the team record (section 2).

## 9. Notifications, auto-close and email to ticket

### Notifications

**Notifications** decides who gets an email when something happens. Each rule has:

- **When:** a ticket is created, updated or deleted, enters or leaves a status (for example *assigned* or *resolved*), reaches an SLA threshold (for example 75 % or 100 % of its TTR), or someone is mentioned;
- **To whom:** the caller, the agent, the team, the team's manager, named people;
- **Only when:** conditions (for example priority 1 or 2 only);
- the **message**, with field tokens (reference, title, link to the ticket).

Create new rules in **Test** mode: their emails go only to the test address you give, not to the real recipients. Check them, and **Recently sent**, then switch the rule **On**. **Off** keeps the rule without sending.

### Auto-close

**Auto-close** sets how many days after resolution a ticket closes by itself, and when the caller gets a reminder first. **Run now** applies it immediately and shows what it closed.

### Email to ticket

Emails to your support mailbox become tickets under the sender's name; replies that keep the reference in the subject are added to the same ticket. Senders who are not yet in the directory are matched by their email domain to an organisation (Organisation admin, email domains). The mailbox itself is configured at installation.

## 10. Data import and sync sources

**Data import** loads people, organisations, teams, locations, configuration items and software from a file (up to 2,000 rows and 10 MB). Excel (old and new), CSV, LibreOffice, JSON and XML files work, and so does a table in a Word or PDF document. Pictures, scanned documents and files with a password do not: the screen says why.

1. Choose what to import and upload the file. If it has several sheets, pick the one to load. Title lines above the headings are skipped.
2. **Map** each column to a field. For references, match on a field of the other record: for example *Organization → by name*, *Manager → by email*.
3. Choose the **keys** a row is matched on (people by email, most others by name within their organisation): a row that matches an existing record updates it; otherwise it is created.
4. **Preview** (dry run): each row shows *create*, *update*, *unchanged* or *error*, with the reason. Nothing is written. Dates, numbers and choices are shown as they will be saved; a date such as 03/04/2026 is read day first (3 April). Check every row of a PDF.
5. Fix errors in the file and preview again, then **Run**. The **report** of each run is kept and can be downloaded.

Import parents before children: organisations, then locations and teams, then people, then configuration items, then software on them. Tickets are not imported with the wizard; Arcus can script a ticket migration if your project needs one. Ready-made templates are in the migration toolkit your Arcus project team provides.

**Sync sources** (Enterprise) keep records in step with another system on a schedule (for example servers from your monitoring tool): define the source and its fields, **Simulate** a run, then run it. Records that disappear from the source can be marked obsolete.

## 11. Changes, problems and knowledge settings

**Professional:**

- **Change plan rules:** which plans (implementation, rollback, test) each change type needs before it can be planned or implemented.
- **Change risk questions:** the weighted questions that score a change's risk, and the score above which a routine change must go through the CAB as a normal change.
- **Change blackouts:** periods closed to changes (quarter-end, holidays); changes planned inside one are flagged on the change calendar.

**All editions:**

- **Knowledge reviewers:** which profiles review articles before publication, and after how many days published articles come up for review again.

## 12. Reporting and data quality

- **Dashboards** show key figures for everyone; **Queries** (Professional) saves searches over any record type with chosen columns, to run, share and export.
- Every list exports to CSV, Excel or PDF.
- **Audit** (Enterprise) runs data-quality checks on the configuration database (for example *servers with no owner*, *PCs with no location*) and lists the records that fail each one.

### Scheduled reports and customer satisfaction

#### Customer satisfaction on the dashboard

When requesters confirm that a resolved request is fixed in the self-service portal, they can rate it from 1 (unhappy) to 4 (very happy) and leave a comment. The **Customer Satisfaction** card on the dashboard sums these ratings up for the period chosen at the top of the dashboard (at least the last 7 days):

- **Average score**, out of 4.
- **Satisfied**: the share of ratings that scored 3 or 4.
- **Responses**: how many ratings were given.
- **Ratings by score**, a **weekly average**, the busiest **teams** with their average, share satisfied and number of ratings, and the **most recent comments**.

Only real ratings count: a request that was closed without a rating is left out. Each customer only ever sees its own requests.

#### Emailing reports on a schedule

**Administration → Scheduled reports** emails a built-in report to a list of people every day, week or month. Each email has a short summary in its body; tick **Attach the rows as a CSV file** to also get the rows as a spreadsheet file.

The reports:

| Report | What it covers |
|---|---|
| SLA & volume summary | Incidents and requests raised and resolved in the period, how many are open now, resolution-time breaches and the share that met the target. |
| Customer satisfaction summary | The ratings given in the period: average, share satisfied, count per score, per team, and the comments. |
| Open backlog by team | Open incidents and requests per team, by priority, with the age of the oldest one. |

A daily report covers the last 24 hours, a weekly one the last 7 days and a monthly one the last 30 days, counted back from when it is sent.

To add a schedule, select **New schedule** and fill in:

- **Name**: it is also the email's subject.
- **Report** and **Frequency**. A weekly report goes on the **day of the week** you pick; a monthly one on the **day of the month** (1 to 31). In a month without that day (31 in April, 30 in February) it goes on the month's last day.
- **Time** (24-hour) and **Time zone** (for example `Asia/Dubai`). The time stays the same when clocks change for daylight saving.
- **Recipients**: email addresses, separated by commas or new lines.
- **Send on schedule**: untick it to pause a schedule without deleting it.

The list shows when each schedule sends next and how its last send went. **Send now** emails the report straight away (useful to check it) and does not change the next scheduled send. If an address could not be reached, the last send shows **Failed** with the address that failed; the others still get the report.

If the page says no mail server is configured, or that the background sender is off, ask your platform operator: reports can only be emailed once outgoing email is set up.

## 13. Branding, languages and the licence

- **Branding:** name, accent colour and logo of the staff app and portal (Organisation admin → Branding on Enterprise; otherwise set at installation).
- **Languages:** every user chooses English or Arabic (right to left) at the top right; nothing to configure.
- **Licence** shows your edition, the named agents in use against your limit, configuration items, AI actions and storage, warnings at 80 % and 100 %, and when the licence ends. On a deployed installation, **Install licence** takes a new key from Arcus. If a limit is exceeded by more than 10 %, new use pauses until you free seats or extend the licence; existing work is never lost.

## 14. What to change yourself, and when to call Arcus support

| You can do it | Ask Arcus support |
|---|---|
| People, accounts, profiles, teams | Sign-in method (single sign-on), MFA policy |
| Services, contracts, SLAs, business hours | Mail server and support mailbox |
| Forms, approvals, assignment, notifications, auto-close | Web address, certificates, backups, restores |
| Change, problem and knowledge rules | Upgrades, licences, editions, add-ons |
| Imports, queries, exports, audits | Anything that looks like a fault in the product |

When raising a support ticket, include: what you did, what you expected, what happened, the ticket reference or screen, the time, and a screenshot.

---

*Screenshots marked in this guide are to be taken with the guide screenshot script on the demonstration data before the guide is published. Arabic version: to follow after native review of the agent and portal guides. Before each release cut, check this guide against the release notes and update the "Reviewed against release" line.*
