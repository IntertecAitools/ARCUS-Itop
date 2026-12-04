# MCP server for AI assistants (proposal, not built)

**Audience:** management, product owner, customers' IT and security teams, engineers · **Last updated:** 2026-12-03 · **Based on commit** 711c578a

> **Status: 🗺 Planned. This is a proposal. Nothing described here exists in Arcus ITSM today.** The product has no MCP server and no way for outside AI assistants to connect. The only AI inside the product is "Draft with AI" on problems ([06-agents.md](06-agents.md)). This document sets out what could be built, how it would be kept safe, and the decisions needed before work starts.

## At a glance

- **The idea:** let the AI assistants people already use (for example Claude) work with Arcus ITSM directly. An agent could ask "summarise I-004512", "what does this server affect?" or "log an incident for this chat", and the assistant would get the answer from Arcus instead of from copy-and-paste.
- **MCP (Model Context Protocol)** is an open standard for connecting AI assistants to business systems. One Arcus MCP server would work with every assistant that supports the standard.
- **Why:** faster ticket work, better answers from the knowledge base and CMDB, and an end to staff pasting ticket data into chat tools with no control or record.
- **Safe by design:** each person connects with their own Arcus sign-in. The assistant can only see and do what that person can already see and do in Arcus. Every call is logged.
- **Read-only first.** Changing anything (creating an incident, adding a comment) would be a separate, opt-in step, and the first write tools would only prepare drafts for a person to submit.
- **Small build:** it reuses the existing Arcus server and its permission checks. Rough estimate: 8 to 12 engineer-weeks across four phases, with a useful read-only version after about 4 to 5 weeks.
- **Decisions needed** on who may use it, which assistants are allowed, whether writes are allowed, and how it is licensed. See [Open decisions](#open-decisions).

## Contents

1. [MCP in plain terms](#mcp-in-plain-terms)
2. [Business case](#business-case)
3. [Use cases](#use-cases)
4. [Proposed tools, resources and prompts](#proposed-tools-resources-and-prompts)
5. [Security model](#security-model)
6. [Where it sits in the architecture](#where-it-sits-in-the-architecture)
7. [Phased delivery and effort](#phased-delivery-and-effort)
8. [Risks and mitigations](#risks-and-mitigations)
9. [Open decisions](#open-decisions)
10. [Related documents](#related-documents)

---

## MCP in plain terms

An AI assistant on its own knows nothing about your service desk. The **Model Context Protocol** is a published standard that lets an assistant connect to an outside system and use it, the way a USB port lets any device connect to any computer. The system offers three kinds of things:

| MCP term | Meaning | Arcus example |
|---|---|---|
| **Tools** | Actions the assistant may call, each with defined inputs and outputs | "search tickets", "get the impact of a CI", "create an incident draft" |
| **Resources** | Records the assistant may read, each with an address | the ticket `arcus://ticket/I-004512` |
| **Prompts** | Ready-made instructions a user can pick | "Summarise this ticket for a hand-over" |

The person stays in charge: the assistant asks the user before calling a tool that changes something, and the system (here Arcus) decides what that user is allowed to do. Arcus would not need an AI model of its own for this: the user's assistant does the reading and writing of text, and Arcus supplies data and actions.

## Business case

| Benefit | How |
|---|---|
| Faster ticket handling | Agents get summaries, related incidents, CI impact and knowledge answers in the assistant they already have open |
| Better use of the CMDB and knowledge base | "What depends on this server?" and "is there a known error for this?" become one question instead of several screens |
| Governed AI use | Today, staff who want AI help copy ticket text into chat tools. MCP replaces that with a connection that respects permissions, keeps customer data apart and logs every access |
| Product differentiation | ITSM buyers increasingly ask how a product works with their AI assistant. A standard MCP server answers that for every MCP-capable assistant at once |
| Low incremental cost | It reuses the BFF's services, permission checks, tenant guard and audit. No new data store for tickets, and no model costs for Arcus (the customer's assistant does the language work) |
| A base for later AI features | The same tools could later serve Arcus's own planned AI features, such as ticket categorisation ([06-agents.md](06-agents.md#planned-ai)) |

## Use cases

| # | A user says to their assistant | What happens | Tools used | Phase |
|---|---|---|---|---|
| 1 | "Summarise I-004512 for the night shift." | The assistant reads the ticket, its log and linked CIs, and writes a summary in the chat | `get_ticket` | 1 |
| 2 | "Is there a known fix for VPN drops after the client update?" | The assistant searches published FAQs and known errors and quotes the workaround with links | `search_knowledge`, `get_knowledge_article` | 1 |
| 3 | "What does SRV-DB-01 affect, and is anything changing on it this week?" | The assistant reads the CI, walks its impact graph, and lists open incidents and planned changes on the affected CIs | `get_ci`, `get_ci_impact`, `list_changes` | 1 |
| 4 | "Draft a reply to the requester on R-002233 explaining the workaround." | The assistant reads the ticket and matching knowledge, drafts the reply in the chat; in phase 3, the agent can ask it to add the reply to the ticket | `get_ticket`, `search_knowledge` (then `add_ticket_comment`) | 1, then 3 |
| 5 | "Log an incident from this Teams thread: payroll app down for Finance." | Phase 2: the assistant saves an incident **draft** in the agent's *My drafts*; the agent opens it in Arcus, checks it and submits. Phase 3: the assistant can create it directly after the user confirms | `find_similar_tickets`, `create_incident_draft` (then `create_incident`) | 2, then 3 |
| 6 | "What's in my queue, worst SLA first?" | The assistant lists the user's and their team's open tickets with SLA state | `my_queue` | 1 |
| 7 | "Why might problem P-000318 be happening?" | The assistant reads the rule-based evidence and ranked candidates and explains them | `get_problem_evidence` | 1 |

## Proposed tools, resources and prompts

Every tool runs **as the signed-in user**, through the same BFF services the web app uses, so iTop's rights, the tenant guard and the licence gates apply unchanged. "Who" below is the minimum; iTop can still refuse a particular record.

### Read tools (phase 1)

| Tool | Inputs | Output | Who | Reuses |
|---|---|---|---|---|
| `search_tickets` | text, type (incident, request, problem, change), status, assigned to me or my team, limit (max 50) | Reference, title, status, priority, team, agent, dates, link | Staff | Objects service and list views (`/api/objects/:class`) |
| `get_ticket` | reference or id; include private log (default no) | Fields, description, public log (private log only for staff with the `tickets:private` scope), linked CIs, SLA state, link | Staff | `/api/objects/:class/:id`, `/api/ticket-handling/:class/:id` |
| `my_queue` | scope (me, my teams), limit | Open tickets sorted by SLA risk | Staff | Inbox and SLA services |
| `find_similar_tickets` | reference, or a title | Possible duplicates with the matching reason | Staff | Duplicate suggestions (`/api/ticket-handling/…/duplicates`) |
| `search_knowledge` | text, kind (FAQ, known error), limit | Title, summary, status, link; published articles only unless the user is a knowledge reviewer | Staff | `/api/knowledge/articles` |
| `get_knowledge_article` | kind, id | Full article, workaround, related CIs | Staff | `/api/knowledge/articles/:kind/:id` |
| `get_ci` | name or id | Class, status, organisation, location, contacts, link | Staff | `/api/objects/:class/:id` |
| `get_ci_impact` | CI, direction (upstream, downstream), depth (max 3) | Impacted CIs, with open incidents and planned changes on them | Staff | Impact relation (`/api/objects/:class/:id/related`) |
| `list_changes` | CI or service, date window (max 100 days) | Changes, their windows, risk, clashes and blackout flags | Staff | Change calendar (`/api/changes/calendar`) |
| `get_problem_evidence` | problem reference | Rule-based evidence and ranked likely causes, with reasons | Staff | `/api/problems/:id/rca-evidence` |

### Write tools (phases 2 and 3, opt-in)

| Tool | Inputs | Effect | Who | Phase |
|---|---|---|---|---|
| `create_incident_draft` | title, description, caller, service, impact, urgency | Saves a draft in the user's *My drafts* (`bff_drafts`). **Nothing reaches iTop**: no SLA starts, nobody is notified until the user submits it in Arcus | Staff with the `drafts:write` scope | 2 |
| `create_request_draft` | as above, for a user request | As above | Staff with `drafts:write` | 2 |
| `add_ticket_comment` | reference, text, public or private | Adds a case-log entry as the user | Staff with `tickets:write` and write rights on the ticket | 3 |
| `create_incident` | as for the draft | Creates the incident as the user (SLA starts, notifications run) | Staff with `tickets:write` | 3 |

Status changes, assignments, deletions, approvals, user administration and anything under the administrator API are **out of scope** for MCP in every phase.

### Resources and prompts

| Kind | Name | Content |
|---|---|---|
| Resource | `arcus://ticket/{ref}` | The ticket as `get_ticket` returns it |
| Resource | `arcus://ci/{name}` | The CI as `get_ci` returns it |
| Resource | `arcus://kb/{kind}/{id}` | A knowledge article |
| Prompt | `handover-summary` | Summarise a ticket for the next shift: state, what was tried, next step |
| Prompt | `requester-reply` | Draft a reply to the requester in plain language, citing knowledge articles |
| Prompt | `major-incident-update` | Draft a stakeholder update for a major incident |

## Security model

| Principle | How it would work |
|---|---|
| **Per-user authentication (OAuth)** | The MCP authorisation specification builds on OAuth 2.1. The assistant opens the Arcus sign-in page in the browser; the user signs in exactly as today (single sign-on, or password plus MFA), sees which permissions the assistant asks for, and approves. Arcus then issues a short-lived access token and a refresh token for that user, tenant and assistant. No shared or service-account keys. |
| **Every call made as the user** | The token leads to a server-side grant record that holds what a session holds today (sealed with AES-256-GCM, like `bff_sessions`). Each tool call binds that user and tenant to the request exactly as the sign-in guard does, so iTop applies their profiles and organisations, the tenant guard applies, and iTop history shows their name. |
| **Read-only by default** | Write scopes (`drafts:write`, `tickets:write`) are off unless an administrator allows them for the tenant **and** the user approves them. Write tools carry MCP's "destructive" hints so assistants ask the user before each call. |
| **Least data** | Private logs only with a separate scope; attachments not exposed; result sizes capped; personal details of other people limited to name and team. |
| **Rate limits** | Per user and per token (for example 60 calls a minute, 2,000 a day), with lower limits on heavy tools such as impact graphs, held in the shared database so they apply across BFF instances. |
| **Audit of every call** | A new table records user, tenant, assistant (OAuth client), tool, a summary of the arguments, records returned, outcome and time. Administrators see it next to the sign-in audit; write calls also appear in iTop history as the user. |
| **No secrets exposed** | Tool outputs never include credentials, tokens, configuration or other users' account data. Tokens are stored only as hashes; the grant is sealed. |
| **Revocation** | Users can disconnect an assistant from their profile; administrators can revoke any grant; disabling an account or resetting its password revokes its grants, as it signs out its sessions today. |
| **Allowed assistants** | Administrators keep an allow-list of OAuth clients (for example only the company's enterprise assistant), per tenant. |
| **Licence and tenant switches** | A per-tenant switch (off by default) and an edition feature, following the existing licence gates. |
| **Untrusted content** | Ticket text can contain instructions written by anyone, including requesters. Tool results mark ticket text as data, write tools always need user confirmation, and no tool can trigger another. |

### Connecting an assistant and calling a tool

```mermaid
sequenceDiagram
    actor AG as Agent
    participant AST as AI assistant
    participant BFF as Arcus BFF (MCP module)
    participant IDP as Identity provider
    participant ITOP as iTop

    AG->>AST: Connect to Arcus
    AST->>BFF: Discover the MCP server and its sign-in details
    AST->>AG: Open the Arcus sign-in page in the browser
    AG->>BFF: Sign in (single sign-on or password plus MFA)
    BFF->>IDP: OIDC sign-in, as today
    IDP-->>BFF: Identity confirmed
    AG->>BFF: Approve the requested permissions (read only)
    BFF-->>AST: Access token and refresh token for this user and tenant
    AG->>AST: What does SRV-DB-01 affect?
    AST->>BFF: Call get_ci_impact with the access token
    BFF->>BFF: Check token, scope, rate limit, then bind user and tenant
    BFF->>ITOP: Impact relation, as the user
    ITOP-->>BFF: Only records the user may see
    BFF->>BFF: Write the audit record
    BFF-->>AST: Impacted CIs, open incidents, planned changes
    AST-->>AG: Answer with links back to Arcus
```

### The password question

iTop's REST API needs the user's credentials on every call. For staff who sign in with single sign-on, Arcus calls iTop with the external-login header and holds no password. For staff who sign in with a password, a grant would have to keep that password (sealed) for as long as the assistant stays connected, which could be weeks instead of today's 12-hour sessions. The proposal is therefore to **offer MCP in phase 1 only to staff who sign in with single sign-on**, or to cap a password user's grant at the session maximum. This is open decision 3.

## Where it sits in the architecture

The recommended design is a new module **inside the BFF**, not a separate service. It reuses the services, guards and audit the web app already uses, and needs no new network path to iTop.

```mermaid
flowchart LR
    subgraph Clients
        ASSIST["AI assistant<br/>(MCP client)"]
        WEB["Arcus web app"]
    end
    subgraph SERVER["BFF (one process)"]
        OAUTH["OAuth endpoints<br/>(new)"]
        MCP["MCP endpoint /api/mcp<br/>(new)"]
        GUARD["Sign-in guard<br/>(extended for tokens)"]
        SVC["Existing services:<br/>objects, knowledge, relations,<br/>changes, problems, drafts"]
        TEN["TenantScopedClient"]
        AUD["Audit (new table)"]
        MCP --> GUARD --> SVC --> TEN
        MCP --> AUD
    end
    ASSIST -->|"HTTPS, bearer token"| CDN["CloudFront / Front Door"]
    WEB -->|"HTTPS, session cookie"| CDN
    CDN --> NGINX["nginx"]
    NGINX -->|"/api/mcp"| MCP
    NGINX -->|"/oauth"| OAUTH
    NGINX -->|"/api/*"| GUARD
    TEN -->|"REST as the user"| ITOP["iTop"]
    OAUTH -.->|"sign-in as today"| IDP["Identity provider"]
    OAUTH --> DB[("arcus_bff: grants, audit")]
    AUD --> DB
```

| Part | What changes |
|---|---|
| `backend/src/platform/mcp/` (new) | MCP endpoint using the Streamable HTTP transport and the official TypeScript SDK; tool definitions with zod input schemas mapping to existing services |
| OAuth endpoints (new) | Authorization code flow with PKCE, consent screen, token and revocation endpoints, metadata the MCP specification requires; sign-in reuses the existing flow (`sign-in.flow.ts`, `sso.service.ts`, MFA) |
| Sign-in guard (extended) | Accepts a bearer token on `/api/mcp` only; everything else stays cookie-only |
| Database (new tables) | `bff_mcp_grants` (sealed, row-bound, like `bff_sessions`), `bff_mcp_audit`, and shared rate-limit counters |
| Admin and profile screens | Allowed assistants, tenant switch, grants list and revoke, MCP audit view |
| nginx and CDN | Nothing new if the endpoint lives under `/api/`; long-lived streaming connections may need longer proxy timeouts |
| Licensing | A feature in `editions.ts` and, optionally, a usage metric |

The alternative, a separate MCP service calling the BFF's HTTP API, would add a deployable component, a second token hop and a second place to get permissions wrong. It would only be worth it if MCP traffic had to scale separately from the web app.

## Phased delivery and effort

Estimates are rough, for one engineer who knows the BFF, and include tests and documentation. They assume the decisions below are made first.

| Phase | Scope | Effort | Outcome |
|---|---|---|---|
| **0. Decide and spike** | Answer the open decisions; prove the OAuth flow with one MCP client and one read tool against the local iTop | 1 week | Go/no-go with a working spike |
| **1. Read-only for staff** | OAuth endpoints and grants, MCP endpoint, the 10 read tools, resources and prompts, audit table and admin view, rate limits, tenant switch, licence feature, unit tests and an end-to-end script against the local iTop | 3 to 4 weeks | Use cases 1, 2, 3, 6 and 7 work; nothing can be changed |
| **2. Drafts** | `create_incident_draft`, `create_request_draft`; write scopes and consent; client allow-list per tenant | 1 to 2 weeks | Use case 5 as a draft the agent submits |
| **3. Direct writes** | `add_ticket_comment`, `create_incident`, with confirmation hints and extra audit | 2 to 3 weeks | Use cases 4 and 5 end to end |
| **4. End users (optional)** | Portal tools (my requests, raise a request, FAQs) under the portal scope, for self-service through an assistant | 2 to 3 weeks | Requesters can use assistants too |

Phases 0 to 3: about 8 to 12 engineer-weeks in total.

## Risks and mitigations

| Risk | Effect | Mitigation |
|---|---|---|
| Prompt injection through ticket text | A requester writes instructions into a ticket that an assistant follows | Read-only first; writes always confirmed by the user; tool results mark ticket text as data; no tool chains into another; narrow write tools only |
| Over-broad access | The assistant sees more than intended | Every call as the user through the existing guards; scopes; private logs and attachments off by default; result caps |
| Stolen tokens | Someone uses another person's connection | Short-lived access tokens; refresh tokens bound to the client and revocable; hashed at rest; revoked on password reset, disable and MFA reset; audit shows unusual use |
| Data leaving for the assistant's vendor | Ticket data processed by a third party | Client allow-list per tenant; the customer's AI policy decides which assistants are allowed; document the data flow for each customer (same considerations as [06-agents.md](06-agents.md#data-residency-and-provider-terms)) |
| Load on iTop | Assistants call tools in loops; iTop is slow on large queries | Per-user and per-tool rate limits; capped result sizes; impact depth capped at 3; caching of lookups |
| Wrong writes | An assistant creates the wrong incident or posts the wrong comment | Drafts before direct writes; confirmation; everything in iTop history as the user, so it can be found and corrected |
| Holding iTop passwords longer | Larger exposure for password users | Phase 1 for single-sign-on staff only, or cap grant life at the session maximum |
| A young, moving standard | Specification changes require updates | Use the official SDK; keep the module small; follow the specification's versioning |
| Support and expectations | Customers expect assistants to "do everything" | Publish the tool list and limits; start with a pilot customer |

## Open decisions

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | Who may use it first | Staff only; staff and end users | Staff only (phase 1–3); end users later |
| 2 | Which assistants may connect | Any MCP client; an allow-list per tenant | Allow-list per tenant, off by default |
| 3 | Password-signed-in staff | Allowed, with the password held for the grant's life; allowed, grant capped at 12 hours; single sign-on users only | Single sign-on users only at first |
| 4 | Writes | None; drafts only; drafts then direct writes | Drafts in phase 2; direct writes only after a pilot |
| 5 | Licensing | Every edition; Professional and above (with AI); a paid add-on; count calls as AI actions | Professional and above, with a usage report; not counted as AI actions (Arcus pays no model cost) |
| 6 | Hosting | Inside the BFF; a separate service | Inside the BFF |
| 7 | Private logs | Never; with a separate scope | Separate scope, administrator-controlled |
| 8 | Audit retention | Same as sign-in audit (forever); a set period | A set period agreed per customer |
| 9 | IRAOPS and data residency | Same as Arcus ITSM; off until the customer agrees | Off until the customer agrees which assistants may receive its data |
| 10 | Who builds and when | — | After the open security items in [10-authentication-security.md](10-authentication-security.md#known-gaps-and-recommendations) with the highest priority (HSTS, WAF, general rate limits) |

## Related documents

- [01-product.md](01-product.md): what Arcus ITSM is
- [03-architecture.md](03-architecture.md): the BFF this would extend
- [05-api.md](05-api.md): the endpoints the tools would reuse
- [06-agents.md](06-agents.md): the AI inside the product today
- [09-features.md](09-features.md): the features behind each tool
- [10-authentication-security.md](10-authentication-security.md): sign-in, sessions, tenancy and audit this proposal builds on
- [12-integrations.md](12-integrations.md): other external connections
- The Model Context Protocol specification, including its authorisation section: <https://modelcontextprotocol.io>
