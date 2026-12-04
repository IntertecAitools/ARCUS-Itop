# API deprecation policy

**Audience:** customers and partners integrating with the public API · **Owner:** Product · **Status:** in force from API v1 (PAT-13) · **Last updated:** 2026-12-04

We change the public API without breaking your integrations. When we must remove or change something incompatibly, you get at least **12 months' notice**, a warning on every affected call, and a migration path.

## What counts as a breaking change

Breaking (only with the process below, normally in a new version such as `/v2`):

- Removing an endpoint, a parameter, a response field, an event type or a scope.
- Renaming any of them, or changing a field's type or meaning.
- Making an optional parameter required, or tightening validation of a value that was accepted.
- Changing authentication, or the signature scheme of webhooks.

Not breaking (may happen at any time, without notice):

- New endpoints, optional parameters, response fields, event types, scopes or error codes.
- New values in a list of allowed values (statuses, types). Treat unknown values gracefully.
- Changes to the order of fields in JSON, or to human-readable `message` texts.
- Tightening of security (for example refusing a weak TLS version) or of rate limits applied to abuse.

Build clients that ignore fields they do not know.

## The process

1. **Announce.** We publish a notice in the changelog and the release notes, and email the technical contact of every customer with an active API client. It says what changes, why, what replaces it and the sunset date.
2. **Mark.** From the announcement, every answer from the deprecated endpoint carries:
   - `Deprecation: @<unix time of the announcement>` ([RFC 9745](https://www.rfc-editor.org/rfc/rfc9745)),
   - `Sunset: <HTTP date of removal>` ([RFC 8594](https://www.rfc-editor.org/rfc/rfc8594)),
   - `Link: <notice URL>; rel="deprecation"`.

   Watch for these headers in your logs or monitoring.
3. **Keep working.** For **at least 12 months** after the announcement the endpoint keeps working as before. The replacement is available from day one, so you can move at any time.
4. **Remind.** We remind affected customers 6 months, 3 months and 1 month before the sunset, and tell those still calling the deprecated endpoint.
5. **Retire.** After the sunset date the endpoint answers **410 Gone** with a pointer to the notice.

A **version** (`/v1`) is supported for at least 12 months after its successor is generally available, under the same process for the whole version.

## Exceptions

A security or legal issue can force a faster change. We then give as much notice as the issue allows, explain why, and help affected customers directly. Such changes are rare and are recorded in the changelog.

## Where the policy is enforced

The register of deprecations is in the service itself: every entry must give at least 12 months between announcement and sunset or the service refuses to start, and the headers and the 410 are added automatically. Today nothing in v1 is deprecated.
