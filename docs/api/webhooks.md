# Webhooks

**Audience:** integration engineers · **Status:** built (FUN-17)

A webhook tells your system the moment something changes: the service desk POSTs a signed JSON message to an HTTPS address of yours. Webhooks belong to your organisation and only ever carry your organisation's records.

## Setting one up

An administrator adds webhooks under the administration API, or an API client with the `webhooks:manage` scope adds them through the public API:

| Public API | Administration | What it does |
|---|---|---|
| `GET /api/public/v1/events` | `GET /api/admin/integrations/options` | Event types |
| `GET /api/public/v1/webhooks` | `GET /api/admin/integrations/webhooks` | Your webhooks |
| `POST …/webhooks` | same | Create: `{ "url", "events": ["incident.created", …] or ["*"], "description"?, "format"? }`. Answers with the signing `secret`, shown once |
| `PATCH …/webhooks/{id}` | same | Change the address, events, or `status: "disabled"` |
| `POST …/webhooks/{id}/rotate-secret` | same | New secret (shown once) |
| `POST …/webhooks/{id}/ping` | same | Send a `ping` now and answer with the delivery |
| `GET …/webhooks/{id}/deliveries` | same | The delivery log, newest first |
| `POST …/webhooks/{id}/deliveries/{deliveryId}/redeliver` | same | Send one delivery again |
| `DELETE …/webhooks/{id}` | same | Remove it and its log |

The address must be `https` and reachable on the internet: private, loopback and link-local addresses are refused, both when you save it and each time a message is sent.

## Events

| Event | When |
|---|---|
| `incident.created`, `incident.updated`, `incident.status_changed` | An incident is raised, edited, or moved through its lifecycle |
| `request.created`, `request.updated`, `request.status_changed` | The same for service requests |
| `problem.*`, `change.*` | The same for problems and changes |
| `contact.created`, `contact.updated` | A contact is added or edited |
| `ci.created`, `ci.updated`, `ci.status_changed` | A configuration item is added or edited |
| `ping` | A test you asked for |

Changes made within about a second of each other on one record are one event: a ticket created and at once routed to a team is one `incident.created`.

## The message

```http
POST /hooks/servicedesk HTTP/1.1
Content-Type: application/json
webhook-id: msg_2b8c0f4e5a7d9c1b3e6f8a0d
webhook-timestamp: 1765012345
webhook-signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=

{
  "type": "incident.status_changed",
  "timestamp": "2026-12-04T09:15:42.120Z",
  "data": {
    "resource": "incidents",
    "id": 4211,
    "type": "Incident",
    "label": "I-004211",
    "action": "ev_resolve",
    "fields": { "ref": "I-004211", "title": "Mail is down", "status": "resolved", "org_id": 3, … }
  }
}
```

`data.fields` is the record as `GET /api/public/v1/{resource}/{id}` returns it, after the change.

## Checking the signature

Signatures follow the [Standard Webhooks](https://www.standardwebhooks.com) specification, so its libraries (Node, Python, Go, Java, C#, PHP, Ruby, Rust…) verify them as they are. By hand:

1. Take the secret after `whsec_` and base64-decode it: that is the key.
2. Compute HMAC-SHA256 over `<webhook-id>.<webhook-timestamp>.<raw body>`; base64-encode it.
3. Compare it, in constant time, with each space-separated `v1,<signature>` in `webhook-signature`.
4. Refuse a `webhook-timestamp` more than 5 minutes from your clock (replays).

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, headers, rawBody) {
  const id = headers["webhook-id"], ts = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = Buffer.from("v1," + createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64"));
  return headers["webhook-signature"].split(" ").some((s) => {
    const given = Buffer.from(s);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

Verify the **raw** body, before any JSON parsing re-formats it.

## Delivery and retries

- Answer with any `2xx` within 10 seconds. Do the work afterwards.
- Anything else (another status, a timeout, no connection) is retried after about 30 seconds, 2 minutes, 10 minutes, 1 hour, 6 hours and 24 hours (±10%): seven attempts over about 31 hours. Redirects are not followed.
- Delivery is **at least once**: the same message can arrive twice. Every attempt of one message carries the same `webhook-id`; use it to ignore repeats.
- Order is not guaranteed. Use `timestamp`, or read the record, when order matters.
- The delivery log keeps each message, its attempts (time, status code or error, duration) and its outcome for 30 days.

## Microsoft Teams channels

To post events in a Teams channel instead, create a webhook with `"format": "teams"` and, as its address, the URL of a Teams **Workflows** flow ("Post to a channel when a webhook request is received"). Each event arrives as an Adaptive Card with the ticket's reference, title, status, priority and an "Open" button. See [teams.md](teams.md).
