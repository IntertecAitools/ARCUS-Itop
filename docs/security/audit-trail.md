# Tamper-evident audit trail (SEC-15, AI-05)

Every sensitive action is written to an append-only audit trail in which
each entry carries the hash of the one before it. Changing, deleting or
re-ordering any entry breaks the chain from that point, and the verify
command says where.

## What is recorded

| Category | Actions |
|---|---|
| `sign_in` | Sign-ins, failures, sign-outs, MFA, password resets, break-glass use (mirrored from the sign-in audit). |
| `permission` | Changes to users, profiles, staff access, integration keys, and user/profile records. Records which profiles, organisations, status, scopes and hours were set. |
| `admin` | Other changes to settings and platform administration. |
| `export` | Every export or report download. |
| `ai` | Every AI draft: who asked, for which record, a fingerprint of the prompt (never its text), the tools the model was given (none), and the result (confidence, citations, a fingerprint of the answer, token usage). Refusals and failures too. |

Each entry has: sequence number, time, category, action, user, tenant,
outcome (`ok`, `refused`, `error`), the request id, details, the previous
entry's hash and its own hash. Request bodies are not stored: only the names
of the fields that were sent, and for permission changes the values above.

## The key

Set `AUDIT_TRAIL_KEY` (at least 32 random characters, e.g.
`openssl rand -base64 48`). The hashes are then HMACs: someone who can write
to the database cannot rebuild a valid chain after editing it. Keep the key
outside the database (env file or parameter store) and never change it: the
check uses the same key for every entry.

Without a key the chain still shows accidental damage and naive edits, but a
person with database access could recompute it.

## Checking the chain

On the server (or any machine that can reach the session database):

```bash
cd backend
npm run audit:verify            # from source
node dist/cli/audit-verify.js   # in the built image
```

It reads `SESSION_DB_*` and `AUDIT_TRAIL_KEY`, checks every entry, and prints
`Audit trail intact: <n> entries checked` or the first broken entry and why,
exiting 1.
Run it on a schedule and alert on failure; run it before handing audit
records to an assessor.

Administrators can also read the trail and run the check in the app:
`GET /api/admin/audit-trail` (filter by `category`, page with `before`) and
`GET /api/admin/audit-trail/verify`.

## Retention

Entries are never updated or deleted by the application. Keep the table
for the retention period your policy requires. To archive, export it in
sequence order with the hash of the last entry kept: the check of the
remaining entries starts from that hash.
