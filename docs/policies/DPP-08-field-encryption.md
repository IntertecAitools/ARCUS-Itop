# Field-level encryption (DPP-08)

> **Status: DRAFT**, owner Security lead, approver Data Protection Officer.
> Audience: customers (security questionnaires) and internal. Describes
> the code in `backend/src/platform/field-encryption/` as of this branch.
> **Off by default**: it needs a key setting and the `field_encryption`
> feature flag for the tenant.

## At a glance

On top of disk and backup encryption, a customer can choose **individual
fields** (for example an employee number, a national ID kept in a custom
field, or a sensitive note) to be stored **encrypted with a key of their
own tenant**. The service-management engine and its database only ever
hold ciphertext for those fields; the application decrypts them for
signed-in users who may see the record. A copy of the database, a backup
or a database administrator sees ciphertext.

## How it works (envelope encryption)

| Layer | What | Where |
|---|---|---|
| Key-encryption key (KEK) | one per installation: an AWS KMS key (`FIELD_ENCRYPTION_KMS_KEY_ID`), or a 256-bit key held in the server's secret settings (`FIELD_ENCRYPTION_KEY`) | KMS (never leaves it), or the secrets store |
| Data key (DEK) | **one per tenant**, random 256-bit, stored only **wrapped** by the KEK; with KMS, the wrap is bound to the tenant (encryption context `tenant=<id>`), so one tenant's wrapped key cannot be unwrapped as another's | the platform's own database |
| Field value | AES-256-GCM with a fresh 96-bit IV per value; the tenant and key id are authenticated with it (a value copied to another tenant fails to decrypt) | the record, as `enc:v1:<tenant>.<key>:<iv>:<ciphertext>` |

- **Which fields**: text fields (short text, text, long text) a person
  writes. Not lifecycle, computed, reference, date, number or list fields.
  The administrator chooses per record type
  (`PUT /api/admin/field-encryption`); the screen lists the candidates.
- **Writes** of a chosen field are encrypted before they leave the
  application. **Reads** are decrypted for the caller, after the normal
  access checks.
- **Existing values** are encrypted by a backfill (dry run first:
  `POST /api/admin/field-encryption/backfill`).
- **Rotation**: `POST /api/admin/field-encryption/rotate` creates a new
  data key for the tenant; new writes use it, old values stay readable
  with the old key (kept wrapped) until rewritten. Rotating the KEK is
  done in KMS (automatic yearly rotation keeps old versions).
- **Crypto-shredding**: deleting a tenant's wrapped data keys makes every
  encrypted value of that tenant unreadable, including in backups. This
  complements, and does not replace, the deletion at contract end.

## What it does not do (be honest in questionnaires)

- **Encrypted fields cannot be searched, sorted or filtered** in lists
  and reports (the database holds ciphertext). Choose fields people look
  up by record, not search on.
- **Bulk export and import** through the engine's own tools would carry
  ciphertext; the product's exports decrypt for the caller.
- **The record's change history** in the engine stores what was written:
  ciphertext after encryption was switched on, **plain text from before**
  (the backfill does not rewrite history). Switch encryption on before
  the field is used, where possible.
- It protects against reading the **database or backups**. It does not
  protect against a signed-in user who may see the record, or against
  someone who controls the running application server.
- With a local key (no KMS), the KEK sits in the server's secrets: anyone
  with both the secrets and a backup can decrypt. KMS is recommended for
  production.

## Settings

`FIELD_ENCRYPTION_KMS_KEY_ID` (+ `FIELD_ENCRYPTION_KMS_REGION`), or
`FIELD_ENCRYPTION_KEY` (+ `FIELD_ENCRYPTION_KEY_ID`). Not both. Without
either, no field can be chosen and the screen says why. The KMS key and
the server role's `kms:Encrypt`/`kms:Decrypt` permission are **not
created yet** (a Terraform change, needs approval).

## Tested

`backend/test/field-encryption.test.ts`: round trip, tamper and
cross-tenant refusal, KMS wrapping with the tenant context (a fake KMS),
policy validation (only writable text fields), encrypted on write and
decrypted on read through the client, rotation, backfill. **Not tested**:
against a real KMS key, or on the live engine.
