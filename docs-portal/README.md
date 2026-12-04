# Docs portal (DOC-08)

The customer documentation site for Arcus Service Desk, built with
[Docusaurus](https://docusaurus.io/) 3. The pages are the user guides in
[`../docs/delivery/guides`](../docs/delivery/guides) (DOC-02): edit them
there, not here. Plan and decisions: [`../docs/delivery/DOC-08-docs-portal.md`](../docs/delivery/DOC-08-docs-portal.md).

Customer-facing: never name the engine underneath in a guide.

```
npm ci                 # once
npm start              # English preview on http://localhost:3000
npm run start:ar       # Arabic (right-to-left) preview
npm run build          # static site in build/ (English at /, Arabic at /ar/)
npm run serve          # serve build/ locally
```

## At each release

```
npm run version:cut -- 1.0.0     # freezes the guides as version 1.0.0
```

This copies the guides into `versioned_docs/version-1.0.0/` (and the Arabic
translations into `i18n/ar/.../version-1.0.0/`) and adds the version to
`versions.json`. Commit those files with the release. From the first cut on,
the guides on `main` show as "Next" with an "unreleased" banner, and the
newest cut version is the default. Fix a released version's page in its
`versioned_docs/` copy.

## Arabic

Translated pages go in `i18n/ar/docusaurus-plugin-content-docs/current/`
with the same file names as the English guides (and images in an `img/`
folder beside them if the screenshots are retaken in Arabic). A page with no
translation is shown in English inside the Arabic (right-to-left) site.
`npx docusaurus write-translations --locale ar` refreshes the interface
strings in `i18n/ar/`.
