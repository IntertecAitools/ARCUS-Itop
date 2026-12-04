# DPP-15: Privacy notice and cookie notice for the self-service portal

**Status: DRAFT — needs approval by Legal, the Data Protection Officer and
Product.** The text below is a draft for review, not legal advice. The same
text is shown in the product at **`/privacy`** with a visible "Draft" banner.
Approval means: approve this text, then remove the banner
(`frontend/src/features/legal/privacy-notice.ts`, `DRAFT = false`) and add
the approved Arabic translation.

*Customer-facing.* Version 0.1, 2026-12-03.

---

## Why the notice is written this way

In SaaS, the **customer organisation** that gives people portal access is the
**controller** of their data, and Intertec is its **processor** (DPP-01). So
the notice tells portal users that their organisation is responsible, and
describes what the service itself does. Customers who want their own wording
can link to their own privacy notice instead. *[Product: a per-tenant "privacy
notice link" setting is a possible follow-up, not built.]*

The cookie facts below were checked in the code. The product sets **only
strictly necessary cookies**, and uses **no analytics, advertising or
third-party tracking**. So no consent banner is needed under a "strictly
necessary" approach. *[Legal to confirm for the UAE and any customer
jurisdiction.]*

| Name | Type | Purpose | Lifetime | Source |
|---|---|---|---|---|
| `intertec_sid` | Cookie, HttpOnly, SameSite=Lax, Secure when the installation sets secure cookies (`cookieSecure`) | Keeps you signed in | Ends after 60 minutes idle or at most 12 hours (installation settings `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS`); removed on sign-out | `backend/src/platform/auth/sign-in.flow.ts` |
| `intertec_sso` | Cookie, HttpOnly, path `/api/auth/sso` only | Protects single sign-on against forgery during the round trip to your identity provider | 10 minutes | `backend/src/platform/auth/sso.routes.ts` |
| `arcus.lang` | Browser local storage | Remembers your language | Until you clear it | `frontend/src/lib/i18n/index.ts` |
| `arcus.theme` | Browser local storage | Remembers light or dark mode | Until you clear it | `frontend/src/app/providers/ThemeProvider.tsx` |
| Column and view choices | Browser local storage | Remembers table columns and views you picked (staff screens) | Until you clear it | `frontend/src/features/records/lib/export-columns.ts`, `features/sla/pages/ServiceLevelsPage.tsx` |

---

## Draft text (as shown at `/privacy`)

### Privacy notice

**Who is responsible for your data.** This service desk is provided to you by
your organisation (the organisation that gave you access). Your organisation
decides why and how your personal data is used, and is responsible for it.
Intertec runs the service for your organisation and processes your data only
on its instructions.

**What we process.** Your name, email address, phone number, organisation and
location; your sign-in details (password stored only as a secure hash, or your
organisation's single sign-on); the requests, messages and attachments you
send and the replies you receive; the approvals you give; and technical
information such as your IP address, browser and times of access, which keeps
the service secure.

**Why.** To let you raise and follow requests, receive notifications, find
help articles and approve requests; to keep the service secure and working;
and to meet legal obligations. Your organisation chooses the legal basis, for
example your employment or service contract.

**Who else sees it.** The support staff and approvers at your organisation who
handle your requests. Intertec and the cloud and email providers it uses to
run the service (listed in the data processing agreement with your
organisation). If your organisation has turned on AI-assisted drafting, text
from some tickets may be sent, with email addresses and phone numbers removed,
to an AI service to help staff analyse recurring problems. Your data is never
used to train shared AI models.

**Where.** Your data is stored in the region your organisation's service runs
in. *[Approver: state the region, for example "in the United States (Amazon
Web Services)" for SaaS today, or "in the United Arab Emirates" for UAE-hosted
installations. See DPP-04.]*

**How long.** For as long as your organisation keeps its service and its
records. Backups are kept for up to 90 days.

**Your rights.** Under UAE data protection law you can ask for access to your
data, a copy of it, correction, erasure, restriction, or to object to its
processing. Contact your organisation's service desk or data protection
contact. Intertec will help your organisation answer you. You can also
complain to the UAE Data Office.

**Contact.** Your organisation's service desk. Intertec's data protection
contact: *[DPO email, to be added]*.

### Cookie notice

This service uses **only the cookies and browser storage it needs to work**.
There are no analytics, advertising or tracking cookies, and no third-party
cookies.

* **`intertec_sid`** keeps you signed in. It is deleted when you sign out, or
  after a period without activity.
* **`intertec_sso`** protects single sign-on. It lasts 10 minutes.
* Your browser's **local storage** remembers your language, light or dark
  mode, and the table columns you chose. You can clear it in your browser
  settings at any time.

Because these are strictly necessary, we do not ask for consent. If you block
cookies, you cannot sign in.

*Last updated: [date of approval].*
