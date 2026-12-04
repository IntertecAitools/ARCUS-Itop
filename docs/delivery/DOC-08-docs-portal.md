# DOC-08 — Documentation portal, versioned per release

**Status:** tool chosen and site set up over the existing user guides (builds locally); **not hosted yet** (hosting needs a decision and a cloud change) · **Owner:** Product (documentation) · **Audience:** internal

Customers need to read the guides for the version they run: SaaS customers are always on the latest release, but a dedicated installation may be up to two minor releases behind (PAT-02 / SUP-12). They also need the guides in Arabic (SUP-04). This document picks the tool, describes what is set up, and lists what is left.

---

## 1. Decision: Docusaurus 3

| Need | Docusaurus 3 | MkDocs + Material | Zensical |
|---|---|---|---|
| A version per release, with a version picker | **Built in** (`docs:version`, `versions.json`) | Through the `mike` plugin, which publishes each version to a Git branch (awkward to host on our own CDN) | Not available yet (0.1.x when checked) |
| Arabic, right to left | **Built in**: one site per locale, `direction: rtl`, translated interface strings shipped for Arabic | Possible: a separate build per language | Unknown |
| Uses the existing Markdown guides unchanged | Yes (`format: detect`: `.md` is plain CommonMark) | Yes | Yes, but refused docs outside its project folder, so the guides would have had to move |
| Still maintained | Yes (Meta, version 3.10 in December 2026) | **Material for MkDocs announced its own end of life for 5 May 2027** (printed by the build) | Successor to Material, very early |
| Stack | Node, like our frontend | Python | Python / Rust |
| Output | Static files: host anywhere | Static | Static |

**Chosen: Docusaurus 3.** It is the only one with both per-release versioning and Arabic right-to-left built in, and it runs on the same Node toolchain as the frontend. MkDocs Material was built and worked, but it reaches end of life in five months.

## 2. What is set up (in this repository)

| Item | Where |
|---|---|
| Site configuration | [`docs-portal/docusaurus.config.js`](../../docs-portal/docusaurus.config.js), [`sidebars.js`](../../docs-portal/sidebars.js), pinned dependencies in `package.json` / `package-lock.json` |
| Pages | The DOC-02 guides, read in place from `docs/delivery/guides/` (agent guide, portal guide) plus a new home page `index.md`. There is only one copy of the current guides |
| Languages | English (default, `/`) and Arabic (`/ar/`, right to left). The Arabic home page is translated; the guides show in English inside the Arabic site until they are translated |
| Versions | No version cut yet: the product is at 0.1.0 (pre-release), so the site shows one version labelled "Pre-release". A trial cut of 0.1.0 built correctly (0.1.0 at `/`, "Next" at `/next/`) and was then removed |
| How to run it | [`docs-portal/README.md`](../../docs-portal/README.md) |

Checked on 2026-12-04: `npm run build` builds both locales with broken links set to fail the build; the Arabic pages carry `lang="ar" dir="rtl"`.

## 3. How versioning works

1. The guides on `main` are always the **next** release.
2. When a release is cut (PAT-01), the release manager runs `npm run version:cut -- <version>` in `docs-portal/` and commits the result with the release. This freezes a copy of the guides (and their Arabic translations) for that version.
3. The site's default version is the newest release. `main` shows as **Next**, with an "unreleased" banner.
4. **Which versions to keep:** the supported ones (current plus the previous two minors, PAT-02 §3), and the last minor of the previous major for 12 months. When a version reaches end of support (SUP-12), delete its folder and its line in `versions.json`; the site then sends readers to the newest version.
5. Patch releases (x.y.**z**) do not get their own version: fix the minor's copy instead.
6. Release notes (`docs/releases/<version>.md`, PAT-08) belong on the portal too: add them as a second docs section once PAT-08 is approved.

Suggested first cut: **1.0.0**, the first generally available release (PAT-02).

## 4. Arabic

- Translators put each translated guide in `docs-portal/i18n/ar/docusaurus-plugin-content-docs/current/` with the English file name.
- Screenshots: keep the English ones until the Arabic staff screens are complete (only the shell, sign-in, portal, dashboard and Organisation admin are in Arabic today); retake the portal guide's screenshots in Arabic first, since the portal is fully translated. The screenshot script (`docs/delivery/tools/shoot-guides.mjs`) is the place to add an Arabic run.
- Every Arabic page is reviewed by a native speaker before it is published (same rule as SUP-04).

## 5. Hosting (not done: needs a decision)

The build is a folder of static files. Options:

| Option | Notes |
|---|---|
| **A. S3 bucket + CloudFront** in our AWS account, e.g. `docs.<our domain>` | Fits the current stack; a few dollars a month; needs a Terraform change in `deploy/aws` and a pipeline step. **Changes AWS and costs money: needs approval first.** |
| B. GitHub Pages from this repository | Free (the repository is public) and quick, but on a `github.io` address or a custom domain pointed at GitHub, outside our own CDN and monitoring |
| C. Ship inside the product image (`/docs` served by the frontend's nginx) | No new infrastructure; every installation, dedicated ones included, carries the guides for its own version, so versioning is automatic. Bigger image; the public cannot read the guides before buying |

**Recommendation:** C for the in-product Help button (the button exists with no target today, see the feature catalogue's gaps) and A for the public, versioned site. Both use the same build.

## 6. Remaining work

| # | Work | Owner |
|---|---|---|
| 1 | Approve hosting (section 5) and add the infrastructure and a pipeline step that builds `docs-portal/` on release | Product, Cloud Operations |
| 2 | Add a docs build to GitHub CI so a broken link in a guide fails the pull request (`npm ci && npm run build` in `docs-portal/`, about 2 minutes) | Engineering |
| 3 | Point the product's Help button at the portal (or the in-image copy) | Engineering |
| 4 | ~~Write the administrator guide and add it to the sidebar~~ — done 2026-12-04 (`admin-guide.md`, draft; screenshots and release review to do) | Product, Delivery |
| 5 | ~~Translate the portal and agent guides into Arabic~~ — drafts in `docs-portal/i18n/ar/…/current/` (2026-12-04); **native-speaker review and Arabic screenshots still to do** | Product, with a native reviewer |
| 6 | Cut the first version at 1.0.0 | Release manager |
| 7 | Add release notes (PAT-08). The API reference and integration guides (`docs/api`) are in the portal at `/api` since 2026-12-04 (DOC-03) | Product, Engineering |
| 8 | Add customer-facing policies once approved (support policy, SUP-04, SUP-12) | Support lead |
