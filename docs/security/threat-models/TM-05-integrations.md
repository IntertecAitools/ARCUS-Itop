# TM-05: External integrations

**Owner:** Backend lead · **Scope:** `backend/src/platform/auth/sso*`,
`backend/src/modules/mail-intake/`, `backend/src/platform/auth/mailer.ts`,
`backend/src/platform/integrations/` (public API, webhooks, Teams),
`backend/src/modules/problems/rca-ai.ts`, `backend/src/platform/licensing/`
· **Last reviewed:** 2026-12-04 (initial draft, `0e494ffe`)

## What it is

Everything that crosses trust boundary 4: the customer's identity provider
(OIDC), mail in (IMAP, OAuth) and out (SMTP), the AI provider (Amazon
Bedrock or the Anthropic API), the public REST API with API tokens,
outgoing webhooks, Microsoft Teams, and the optional licence service
(activation, revocation list).

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Forged OIDC response or code interception | Authorization code flow with PKCE, state and nonce checked, issuer and audience validated by `openid-client` | `platform/auth/sso.service.ts` |
| S | Spoofed email creates tickets under someone else's name | Mail intake only from the configured mailbox; sender matched to a known person; an unknown sender is placed by its email domain (a tenant's claimed domain); acknowledgement goes to the real address | `modules/mail-intake/` |
| S | Stolen API client secret or token | Client credentials flow: client secrets shown once and stored as scrypt hashes; access tokens are short-lived HMAC-signed claims bound to client, tenant and scopes; disabling a client or rotating its secret voids issued tokens | `platform/integrations/clients.ts`, `tokens.ts` |
| T | Webhook receiver tricked by forged calls claiming to be Arcus | Outgoing webhooks signed (HMAC with a per-endpoint secret) and timestamped | `platform/integrations/webhooks.ts`, `docs/api/webhooks.md` |
| T | SSRF through webhook URLs (calling internal addresses) | Destination checked against private/link-local ranges before sending | `platform/integrations/network.ts` |
| R | Disputed API or AI actions | API requests and AI requests logged with caller and tenant | `platform/integrations/public-api.ts`, `platform/ai-budget/` |
| I | Personal data sent to the AI provider | Emails and phone numbers stripped, log authors removed, private logs excluded by default; provider does not train on inputs; can be switched off per tenant | `modules/problems/rca-ai.ts`, AI-08 |
| I | Prompt injection in ticket text steers the AI | Output is a draft a person reviews; nothing saved or sent automatically; no tool use | `modules/problems/rca-ai.ts`, AI-14 |
| I | Mail credentials leak | SMTP requires TLS (`SMTP_REQUIRE_TLS`); IMAP via OAuth; secrets from the environment | `config/env.ts` |
| D | AI cost run-up or abuse | Monthly and daily token budgets per tenant, hourly limit per user, alerts | `platform/ai-budget/` |
| D | Webhook receiver slow or down | Timeouts, retries with back-off, delivery log; never blocks the user's request | `platform/integrations/webhooks.ts` |
| E | API token used beyond its scope or tenant | Token bound to a tenant and scopes; the same tenancy enforcement as sessions | `platform/integrations/public-api.ts`, TM-02 |

## Open

| # | Item | Owner |
|---|---|---|
| I1 | Confirm the AI provider's data terms in writing (AI-08) | Legal |
| I2 | Mail intake: document SPF/DKIM/DMARC expectations for the customer's mailbox in the hardening guide (done: SEC-22 §7) and consider rejecting mail failing DMARC | Backend lead |
