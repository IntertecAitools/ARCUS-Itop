# PAT-02: Versioning and support window

**Status: DRAFT — needs approval by Product and the Support lead.** The
support window in §3 must match SUP-01 §7 ("the current release and the
previous [two] minor releases"); whichever number is approved goes into both.

*Customer-facing once approved.* Version 0.1, 2026-12-04.

---

## 1. Semantic versioning

Arcus uses **semantic versioning 2.0.0**: `MAJOR.MINOR.PATCH`.

| Part | Goes up when | Example |
|---|---|---|
| MAJOR | A change needs customers or integrators to act: an API field or endpoint removed or changed incompatibly, a feature removed, a setting renamed, an upgrade step that cannot be automated | 1.6.3 → 2.0.0 |
| MINOR | New features or settings, compatible changes to the API (new endpoints, new optional fields), deprecations announced | 1.6.3 → 1.7.0 |
| PATCH | Fixes and security fixes only, no new settings required | 1.6.3 → 1.6.4 |

Pre-release builds carry a suffix (`1.7.0-rc.1`) and are never deployed to a
customer's production.

**What counts as the public API** for versioning: the `/api/` endpoints the
web app and portal use, the import/export file formats, the email intake
behaviour, the documented settings (environment variables) of a dedicated
installation, and the licence file format. Screens and wording are not part
of it.

**Where the version lives.** `backend/package.json` and
`frontend/package.json` carry the same version; the BFF reports it as the
licence module's product version (`backend/src/config/env.ts`,
`packageVersion()`) and the release date through `ARCUS_RELEASE_DATE` at
image build. Release notes are in `docs/releases/<version>.md` (PAT-08).

**Today.** The code is at **0.1.0** (pre-1.0: everything may still change).
The first general-availability release will be **1.0.0**; from then on the
rules above apply in full.

## 2. Deprecation

A feature, endpoint or setting is first marked deprecated in a minor release
(release notes, and the API returns a `Deprecation` header where it applies),
stays working for at least **two further minor releases and 90 days**, and is
removed only in a major release.

## 3. Support window

| Version | Status | What you get |
|---|---|---|
| Current minor (e.g. 1.7.x) | **Supported** | Fixes, security fixes, support under SUP-01 |
| Previous **two** minors (1.6.x, 1.5.x) | **Supported (maintenance)** | Security fixes (PAT-03) and Severity 1 fixes as patch releases; support under SUP-01 |
| Older minors | **Unsupported** | Best-effort help to upgrade; no fixes. SUP-01 targets do not apply |
| Previous major (1.x after 2.0.0) | **Supported for 12 months** after 2.0.0, at its last minor | Security fixes only |

With a feature release about every four weeks (PAT-01), a minor stays
supported for roughly three months. Customers on the SaaS are always on the
current version. Dedicated installations should upgrade at least every
quarter.

**End of support** for a version is announced in the release notes of the
release that ends it, and to dedicated-installation customers by email at
least 30 days ahead.

## 4. Components we depend on

The service-management engine, the database and the base images are kept on
versions their vendors still support; when one approaches end of life, the
upgrade ships in a minor release before the vendor's date. A component's end
of life never shortens the window in §3 for Arcus itself.
