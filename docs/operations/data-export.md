# Full customer data export (BKP-13)

> **Status: built, unit-tested; not yet run against a live install** (Docker
> was unavailable on the build machine). Code:
> `backend/src/platform/data-rights/customer-export.ts`, command
> `npm run data -- export`.

## What existed

- Every list has **Export** (CSV, Excel, PDF) of the rows on screen with
  their filters (`GET /api/objects/:class/export`). Good for a slice; not a
  complete copy: one record type at a time, no attachments, no platform
  settings, and a 300 s limit per file.
- Nightly backups: complete, but a database dump is not an open format a
  customer can use.

## What is added

One command writes a customer's **whole data set** into a folder:

```
manifest.json                 format, date, customer, counts, every file with size + SHA-256
README.txt                    how to read the export (for the customer)
records/<Type>.json           every record of the type: {id, class, fields}
records/<Type>.csv            the same as a UTF-8 spreadsheet (formulas defused)
records/Attachment.json       every attachment: owning record, file name, type, date, path
attachments/<Type>/<id>/<attachment id>-<file name>   the files, byte for byte
platform/<table>.json         the customer's settings kept by the platform (branding,
                              request forms, assignment rules, documents, worklogs, licences)
```

Record types: Organization, Location, Contact (people and teams), User
(accounts **without passwords**), Ticket (all kinds, every field of the
actual kind, with their log and linked records), FunctionalCI (every CI
kind), Document, Contract, Service.

Each query is limited to the customer's organisations, and with tenancy on
it runs inside the tenant's scope as well, so the tenant guard applies on
top. An empty organisation list matches nothing (never "everything").

## Running it

```powershell
npm run data -- export --tenant acme --out D:\exports\acme            # one tenant
npm run data -- export --org 12 --org 13 --customer "Acme" --out ...  # without tenancy
npm run data -- export --all --out ...                               # a single-company install
npm run data -- export --tenant acme --out ... --no-attachments
```

In production, in the `bff` container, with the output on a mounted folder
(so the files land on the host, not inside the container):

```bash
dc run --rm -v /opt/arcus/exports:/exports bff node dist/cli/data.js export --tenant acme --out /exports/acme
```

It prints the count per type and the **manifest's SHA-256**. Keep that
value: the contract-end certificate quotes it.

## Handing it over

1. Zip the folder (`tar -czf acme-2027-02-01.tgz -C /opt/arcus/exports acme`)
   and encrypt it (7-Zip AES-256 or `age`) with a password sent by a
   different channel.
2. Share it through a time-limited link (S3 pre-signed URL, 7 days) or the
   customer's own SFTP. Never by email attachment.
3. The customer checks the files against `manifest.json` (README.txt says
   how). Delete our copy of the folder and the archive once they confirm,
   and record the handover (date, recipient, manifest SHA-256).

## On demand

Customers ask through support; the platform operator runs the command
(a large customer takes minutes to an hour, longer than a web request
should). Self-service for slices stays the list **Export** button. A
self-service "download everything" button would need a background job and
storage for the result: possible later, not needed for the readiness item.

## Limits

- One page is 500 records; attachments are fetched 20 at a time. Memory
  holds one record type at a time: a type with hundreds of thousands of
  records needs a server with headroom (or `--no-attachments` and a second
  run per type: not offered yet).
- Free text is exported as typed (HTML in descriptions and logs stays HTML).
