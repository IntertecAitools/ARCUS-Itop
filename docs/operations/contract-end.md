# Contract end: export window, deletion, certificate (BKP-14)

> **Status: procedure DRAFT (needs approval by the business owner and
> legal); tooling built and unit-tested, not yet run against a live
> install.** Code: `backend/src/platform/data-rights/contract-end.ts`,
> commands `npm run data -- delete-plan | delete`.

## The commitment

| Day | What |
|---|---|
| **0** | Contract ends. Access for the customer's users continues **read-only on request** for the export window; agents stop working tickets. |
| **0–30** | **Export window.** On the customer's request (or by default on day 1) we produce the full export (`data-export.md`) and hand it over. The customer confirms receipt and completeness. |
| **31–60** | **Deletion.** Every record of the customer is deleted from the live service, and a **deletion certificate** is issued. Target: day 35; limit: day 60. |
| **≤ day 60 + backup retention** | Copies in backups expire on their own (no restore of a single customer is possible from a full backup without restoring everyone). The certificate states the date by which the last copy expires. |

Backup retention today is 90 days (the S3 backups bucket); with the
immutable vault and `backup_retention_days` lowered to 35, the last copy is
gone by day 96 at the latest (35 + 1 after a day-60 deletion). See
`backup-immutable.md`, section 3. A restore of the whole platform from an
older backup within that time would bring the deleted customer back: the
DR runbooks say to re-run this deletion after any such restore (the
certificate's statement commits to it).

## Procedure

**Owner:** the service manager. **Performs:** a platform operator. A
second person checks the counts before step 4 (four-eyes).

1. **Day 0: freeze.** Disable the tenant for agents (`npm run tenants --
   disable <id>` stops all sign-ins; re-enable read-only access only if the
   customer asked for it), stop its mail intake and integrations.
2. **Export** (`data-export.md`) and hand it over; record the manifest
   SHA-256 and the customer's confirmation. If the customer declines an
   export, record that in writing.
3. **Plan** the deletion and keep the output:
   ```powershell
   npm run data -- delete-plan --tenant acme
   ```
   Check with the second person that the organisations and counts are
   right (and that no other customer shares an organisation).
4. **Delete** (cannot be undone; `--confirm` must repeat the tenant id):
   ```powershell
   npm run data -- delete --tenant acme --confirm acme --by "Jane Operator" `
     --contract-end 2027-01-31 --manifest D:\exports\acme\manifest.json `
     --certificate-out D:\exports\acme-deletion
   ```
   In production run it in the `bff` container with the folders mounted
   (as for the export). Set `BACKUP_RETENTION_DAYS_MAX` to the longest
   backup retention in force (default 90) so the certificate's
   "backups expire by" date is right.

   It deletes, through the system of record, in this order: tickets (with
   their attachments, logs and links), remaining attachments, CIs,
   documents, contracts, services, user accounts, contacts, locations,
   organisations; then the platform's own rows for the tenant (settings,
   drafts, worklogs, licence and usage rows, the tenant itself). Then it
   counts again.
5. **Certificate.** The command writes `DEL-<date>-<tenant>.json` and `.md`:
   customer, contract end, export date and checksum, deletion date, who
   performed it, deleted and remaining counts per type, the backup expiry
   date, a statement, and its own SHA-256. If anything remains (a record
   the system refused to delete, e.g. referenced by another customer's
   record) the certificate says **INCOMPLETE** and the command exits 2: fix
   the cause and run `delete` again (it only deletes what is left).
6. **Send** the `.md` (as PDF, signed by the service manager) to the
   customer; file both certificate files and the plan output in the
   contract record. Keep the certificate (it holds no customer data).
7. **Other copies:** delete the export folder and archive from our side,
   any support mailbox exports, and tickets in our own internal desk that
   carry the customer's data, per the internal checklist.

## Without tenancy (a dedicated install)

For a customer on its own install, the end of contract is the end of the
install: export with `--all`, then delete the whole environment (server,
volumes, backups bucket after its retention, settings). The certificate is
written by hand from the same template (`certificateMarkdown` in the code
shows the fields), with the cloud resource deletion dates.

## What is not deleted

- Our own records about the customer as a company (contract, invoices,
  licence register entries): kept under our own retention for finance and
  licensing.
- The deletion certificate itself.
