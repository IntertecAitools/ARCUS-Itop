# Public REST API (v1)

**Audience:** integration engineers at customers and partners · **Status:** v1, built (FUN-17, SEC-14) · **Spec:** [openapi.json](openapi.json) (OpenAPI 3.1), also served live at `GET /api/public/v1/openapi.json`

The public API lets your own systems work with the service desk: raise and update tickets from monitoring, keep contacts and configuration items in step with your HR and asset systems, read knowledge articles, and receive events through webhooks. Every call sees only your organisation's records.

| | |
|---|---|
| Base address | `https://<your service desk address>/api/public/v1` |
| Authentication | OAuth 2.0 client credentials → bearer token |
| Format | JSON (UTF-8); dates are ISO 8601 with an offset |
| Rate limit | Per client, set by your administrator (default 600 requests a minute) |
| Versioning | In the path (`/v1`). Breaking changes only in a new version, with 12 months' notice ([policy](deprecation-policy.md)) |

Contents: [Getting access](#getting-access) · [Getting a token](#getting-a-token) · [Scopes](#scopes) · [Resources](#resources) · [Lists, filters and fields](#lists-filters-and-fields) · [Writing](#writing) · [Errors](#errors) · [Rate limits](#rate-limits) · [Security](#security) · [Webhooks](webhooks.md) · [Microsoft Teams](teams.md) · [Deprecation policy](deprecation-policy.md)

## Getting access

An administrator of your organisation creates an **API client** for each system that will call the API (one client per integration, so each can be limited and revoked on its own). For each client they choose:

- **Scopes**: what it may do (see [Scopes](#scopes)). Give the fewest that work.
- **Rate limit**: requests per minute.
- **IP allow-list** (optional): the addresses or CIDR ranges it may call from, such as `203.0.113.0/24`. Empty means anywhere.

Creating the client shows its **client secret once**. Store it in your secret manager; it cannot be shown again, only replaced ("rotate secret"). Rotating the secret, disabling the client or removing a scope ends every token already issued to it at once.

Administrators manage clients in the API too (signed in as an administrator):

| Method and path | What it does |
|---|---|
| `GET /api/admin/integrations/options` | Scopes, event types and defaults |
| `GET /api/admin/integrations/clients` | Your organisation's clients |
| `POST /api/admin/integrations/clients` | Create: `{ "name", "scopes": [], "rateLimitPerMinute"?, "ipAllowList"?: [], "description"? }`. Answers with `clientSecret`, shown once |
| `PATCH /api/admin/integrations/clients/{id}` | Change name, scopes, limit, allow-list, or `status: "disabled"` |
| `POST /api/admin/integrations/clients/{id}/rotate-secret` | New secret (shown once); the old one stops working |
| `DELETE /api/admin/integrations/clients/{id}` | Remove the client |

Every change, every token issued or refused, and every write a client makes is recorded in the audit log.

## Getting a token

Exchange the client's id and secret for an access token at the token endpoint (RFC 6749, section 4.4):

```bash
curl -s https://desk.example.com/api/public/oauth/token \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d scope="tickets:read tickets:write"
```

```json
{ "access_token": "eyJjIjoiY2xp…", "token_type": "Bearer", "expires_in": 3600, "scope": "tickets:read tickets:write" }
```

- Send the credentials with HTTP Basic (preferred) or as `client_id` and `client_secret` form fields.
- `scope` is optional: leave it out to get every scope the client has, or ask for fewer.
- A token lasts an hour (`expires_in`, in seconds). Get a new one when it expires; there is no refresh token.
- Repeated failed attempts from one address are slowed down (HTTP 429, `slow_down`).

Then call the API with the token:

```bash
curl -s https://desk.example.com/api/public/v1/incidents?status=new \
  -H "Authorization: Bearer $TOKEN"
```

## Scopes

| Scope | Allows |
|---|---|
| `tickets:read` | Read incidents, service requests, problems and changes |
| `tickets:write` | Create and update them, and apply lifecycle actions |
| `contacts:read` / `contacts:write` | Read / create and update contacts |
| `organizations:read` | Read your organisations |
| `cis:read` / `cis:write` | Read / create and update configuration items |
| `knowledge:read` | Read knowledge articles |
| `webhooks:manage` | Manage your webhooks and read their delivery log |

A call without the scope it needs is refused with 403 and `WWW-Authenticate: Bearer error="insufficient_scope", scope="…"`.

## Resources

| Path | Record | Read scope | Write scope | Lifecycle actions |
|---|---|---|---|---|
| `/incidents` | Incident | `tickets:read` | `tickets:write` | yes |
| `/requests` | Service request | `tickets:read` | `tickets:write` | yes |
| `/problems` | Problem | `tickets:read` | `tickets:write` | yes |
| `/changes` | Change (create with `type`: `NormalChange`, `RoutineChange` or `EmergencyChange`) | `tickets:read` | `tickets:write` | yes |
| `/contacts` | Person | `contacts:read` | `contacts:write` | — |
| `/organizations` | Organisation | `organizations:read` | read only | — |
| `/cis` | Configuration item (create with `type`, e.g. `Server`) | `cis:read` | `cis:write` | — |
| `/knowledge` | Knowledge article (FAQ) | `knowledge:read` | read only | — |

Each resource has:

- `GET /{resource}`: a page of records.
- `GET /{resource}/{id}`: one record with every attribute.
- `POST /{resource}`: create (write scope).
- `PATCH /{resource}/{id}`: update (write scope).
- `POST /{resource}/{id}/actions/{action}`: a lifecycle action such as `ev_assign`, `ev_resolve` or `ev_close` (tickets; the spec lists the actions of each resource).

A record looks like this:

```json
{
  "data": {
    "id": 4211,
    "type": "Incident",
    "label": "I-004211",
    "fields": { "ref": "I-004211", "title": "Mail is down", "status": "assigned", "priority": "2", "org_id": 3, "org_name": "Acme", "start_date": "2026-12-04T09:12:00+04:00" }
  }
}
```

References to other records (`org_id`, `caller_id`, `team_id`…) are numeric ids; their display names come alongside (`org_name`, `caller_name`). Knowledge articles are shared by every customer of the service; everything else belongs to one organisation, and you only ever see your own.

## Lists, filters and fields

| Parameter | Meaning |
|---|---|
| `page`, `limit` | Paging: `limit` from 1 to 200 (default 50) |
| `q` | Free text across the record's text attributes |
| `fields` | Comma-separated attribute codes to return instead of the default summary, or `full` |
| `sort`, `order` | An attribute code, `asc` or `desc` |
| filters | Exact matches named per resource, e.g. `?status=new&team_id=12` (the spec lists them). An unknown parameter is a 400 |

```json
{ "data": [ { "id": 4211, "type": "Incident", "label": "I-004211", "fields": { … } } ], "page": 1, "limit": 50, "total": 132, "hasMore": true }
```

## Writing

Send the attribute codes and values in `fields`:

```bash
curl -s -X POST https://desk.example.com/api/public/v1/incidents \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{ "fields": { "title": "Disk full on srv-db-01", "description": "Monitoring: / at 98%", "org_id": 3, "caller_id": 118, "impact": "2", "urgency": "2" } }'
```

The answer is `201 Created` with the record and a `Location` header. Writes go through the same rules as the service desk's own screens: required fields, allowed values, the assignment rules, change approval gates, and your organisation's boundaries (a record cannot be created in, or pointed at, another customer's organisation). The record's history notes that it was changed "via API client <name>".

A lifecycle action may need fields (a resolution, for example):

```bash
curl -s -X POST https://desk.example.com/api/public/v1/incidents/4211/actions/ev_resolve \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{ "fields": { "solution": "Cleared old logs" }, "comment": "Closed by monitoring" }'
```

## Errors

Errors have one shape:

```json
{ "error": { "code": "not_found", "message": "No such record in your organisation.", "details": … } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `bad_request` | Malformed JSON, an invalid field or value, an unknown parameter |
| 401 | `unauthorized` | No token, an invalid or expired one, or one that was revoked |
| 403 | `forbidden` | Missing scope, an address outside the allow-list, a record outside your organisation, or a licence in read-only mode (`LICENCE_READ_ONLY`) |
| 404 | `not_found` | No such record in your organisation |
| 409 | `conflict` | The change conflicts with the record's state |
| 410 | `gone` | The endpoint was retired after its deprecation period |
| 429 | `rate_limited` | Over the client's rate limit; wait `Retry-After` seconds |
| 5xx | `upstream_*`, `internal_error` | Our side; retry with backoff |

The token endpoint answers in OAuth's own shape: `{ "error": "invalid_client", "error_description": "…" }`.

## Rate limits

Each client has its own limit in requests per minute (a sliding window). Every answer carries:

- `RateLimit-Limit`: the client's limit.
- `RateLimit-Remaining`: requests left in the current window.

Over the limit, the answer is 429 with `Retry-After` in seconds. Spread batch jobs out rather than retrying at once.

## Security

- **Transport:** HTTPS only.
- **Tenant isolation:** a client belongs to one customer organisation; every read and write is limited to its records, enforced on the server for every call.
- **Least privilege:** scopes per client, separate clients per integration, IP allow-lists.
- **Revocation:** disable a client, rotate its secret or narrow its scopes, and its tokens stop working at once (within 30 seconds on every server).
- **Secrets:** client secrets are stored only as salted scrypt hashes. Tokens are signed and short-lived.
- **Audit:** tokens issued and refused, every write, and every change to clients and webhooks are in the audit log, with the client and its address.
