# PAT-08: Release notes and upgrade notes

**Status: DRAFT — needs approval by Product.**

*Internal.* Version 0.1, 2026-12-04.

---

## 1. The rule

Every release (PAT-01) ships with notes in `docs/releases/<version>.md`,
written from [the template](../releases/TEMPLATE.md) in the same pull request
that bumps the version. The pipeline approver reads them before approving.

* **Release notes** (sections Highlights to Deprecated) are for every
  customer: what changed, in the users' words.
* **Upgrade notes** are for administrators of dedicated installations: new or
  changed settings, data changes, the steps in order, how to roll back. A
  release that needs an administrator to act is at least a minor release; one
  that needs them to change something they rely on is a major release
  (PAT-02).

## 2. Writing rules

* Customer-facing text never names the underlying engine: say "the
  service-management engine".
* Describe the effect, not the implementation: "Agents can now…", "Fixed:
  the SLA dashboard showed…".
* Security items give the severity (PAT-03) and the component, never exploit
  detail; advisories follow once customers are patched.
* Every new environment setting appears in the upgrade-notes table with its
  default, and in `backend/README.md` / `.env.example`.
* Say "Nothing to do." explicitly when there is nothing to do.

## 3. Where the notes go

| Audience | Channel |
|---|---|
| SaaS customers | Release notes page / email to customer admins on release day |
| Dedicated installations | Same, plus the upgrade notes, with the signed image digests |
| Support | The draft 5 business days before release (PAT-01 §6) |

## 4. Current notes

- [0.1.0](../releases/0.1.0.md) — the baseline of everything built so far.
