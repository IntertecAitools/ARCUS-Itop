# Database changes: the expand/contract rule

Arcus upgrades by rolling update: for a few minutes the old and the new release run **at the same time against the same database**, and `helm rollback` must work after an upgrade. So every release must work with the database as the previous release left it, and the previous release must work with the database as this release leaves it.

This applies to both databases: the BFF's tables (`bff_*`, created and altered in `backend/src`) and the engine's data model (the XML in `itop-extensions/` and `docker/*.xml`, compiled by the engine's setup step).

## The rule

**A release may only expand.** Allowed in any release:

- a new table;
- a new column that is nullable or has a DEFAULT;
- a new index (online: `ALGORITHM=INPLACE, LOCK=NONE`);
- a new engine class, field (with a default) or value in a list;
- reading a new column while tolerating its absence or NULL.

**Contracting is a separate, later release.** These need two releases or more:

| Change | Release N (expand) | Release N+1 or later (contract) |
|---|---|---|
| Rename a column `a` → `b` | add `b`; write both; read `b`, fall back to `a`; backfill | stop writing `a`; then drop `a` |
| Change a column's type | add a new column of the new type; write both; backfill | switch reads; then drop the old column |
| Drop a column / table / field | stop using it (code no longer reads or writes it) | drop it |
| Make a column NOT NULL | add it nullable or with a DEFAULT; backfill | add the constraint |
| Remove a value from a list (status, priority) | stop offering it; migrate rows | remove it |

The contract step must be marked in the code, within three lines above the statement:

```ts
// contract-step: bff_drafts.legacy_body unused since 1.3.0 (expand in #123)
await pool.query("ALTER TABLE bff_drafts DROP COLUMN legacy_body");
```

```xml
<!-- contract-step: field legacy_code unused since 1.3.0 -->
<field id="legacy_code" _delta="delete"/>
```

Release notes say "contract release: rollback past this release needs the backup", and the offline update bundle's `UPGRADE.md` repeats it.

## The check

`node scripts/check-expand-contract.mjs --base origin/main` (CI runs it on every pull request) looks at the lines a branch adds and fails on unmarked: `DROP COLUMN/TABLE/INDEX`, `RENAME`, `CHANGE/MODIFY COLUMN`, `ADD COLUMN ... NOT NULL` without `DEFAULT`, and engine XML `_delta="delete"` or `<field ... _delta="redefine">`. Its tests: `node --test scripts/check-expand-contract.test.mjs`.

It is a guard, not a proof: a change written so the patterns do not see it (SQL built from pieces, a behaviour change in the code) still needs the reviewer. Review question for every database change: *can the previous release run against this database for an hour?*

See also [../operations/zero-downtime-upgrades.md](../operations/zero-downtime-upgrades.md).
