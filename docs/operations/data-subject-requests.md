# Data subject requests (DPP-10)

> **Status: tooling built and unit-tested (BFF admin API); procedure DRAFT
> for approval by the data-protection officer.** No screen yet: an
> administrator calls the API (below), or the platform operator does it on
> a customer's behalf. Code: `backend/src/platform/data-rights/subject-requests.ts`.

The **customer** (the controller) receives the request from its employee
or end user and decides; we (the processor) carry it out within the
deadline the customer gives us, normally **within 30 days** of their
request (UAE PDPL and GDPR: one month, extendable). Customers with their
own administrators can do it themselves with the same API; it only reaches
their own people (tenant guard).

## 1. Receive and verify

1. Log the request as a ticket in our own desk: who asks, for which person,
   which right (access, correction, erasure), the deadline.
2. **Verify the identity** of the requester (through the customer: their
   HR or the person's known email). Never act on an unverified request.
3. Check for a legal hold or a reason to refuse erasure (open dispute,
   legal retention obligation): the customer decides.

## 2. Find the person

```
GET /api/admin/data-subjects?email=ann.lee@acme.example
→ { items: [ { id: 5, name: "Ann Lee", email, organization, status } ] }
```

More than one match (the same email in two organisations): confirm which
with the customer.

## 3. Access (a copy of their data)

```
GET /api/admin/data-subjects/5/export        → person-5-<date>.json
```

The JSON holds: the person's record; their accounts (without password or
token fields); their team memberships; the tickets they raised (title,
description, status, dates, public log) and the tickets they handled; and
what the platform keeps itself (sign-in log entries, sessions, language,
MFA enrolment date, drafts, worklogs, documents they last changed, licence
events they caused, priority overrides they made). Authenticator secrets,
session contents and token hashes are never included.

Attachments are not inside the JSON: they belong to the listed tickets;
add any the person asks for from the tickets. Tickets where the person is
only *mentioned* in free text are not found automatically: search their
name in the ticket list if the request covers that.

Deliver it encrypted (as for the full export, `data-export.md`).

## 4. Correction

```
PATCH /api/admin/data-subjects/5
{ "email": "ann.lee@acme.example", "phone": "+971 4 000 0000" }
```

Only `name`, `first_name`, `email`, `phone`, `mobile_phone`, `function`,
`employee_number` can be changed here; anything else is refused. The change
is written to the record's history with the comment "Data subject request:
correction". Corrections inside ticket text are done by hand on the ticket.

## 5. Erasure (by anonymisation)

Always dry-run first:

```
POST /api/admin/data-subjects/5/erase
{ "confirm": "5" }                       → dryRun: true (the default): what would change
POST /api/admin/data-subjects/5/erase
{ "confirm": "5", "dryRun": false }      → done
```

`confirm` must repeat the person's id. What happens:

| Where | Effect |
|---|---|
| Person record | name "Erased", first name "Person 5", email, phones, function, employee number emptied; notifications off; status inactive |
| Their accounts | disabled, login renamed to `erased-person-5-<account id>`; every session ended; MFA enrolment removed |
| Platform data | sessions, language, MFA and recovery codes, reset links, drafts deleted; sign-in log entries keep the event and time but the login becomes `erased-person-5` and the address and detail are removed; worklogs, document authorship, licence events and priority overrides show `erased-person-5` |
| Tickets | **kept** (business records of the customer); the caller now shows the anonymised person. The answer lists the tickets they raised (`reviewTickets`): check those for the person's name, phone or email in descriptions, logs and attachments, and edit or remove those by hand |
| Backups | not altered (immutable by design); the person's data leaves the backups as they expire (≤ 90 days, `backup-immutable.md`). If a backup is ever restored, re-run the erasure: keep the list of erased person ids in the request tickets for that |

Why anonymise and not delete: a ticket must have a caller, and the record
of who did what is the customer's business record. Anonymisation removes
every field that identifies the person; it is the accepted way to erase
data that other records depend on.

## 6. Close

Record in the request ticket: what was done, the dry-run and final
answers, the tickets reviewed by hand, the date; tell the customer. Keep
the request ticket (it holds the person id, not their data) for 3 years
as evidence that the request was handled.

## Gaps (follow-ups)

- An admin screen for these four calls (today: the API).
- Free-text search across ticket descriptions and logs for the person's
  name, to speed up the manual review.
