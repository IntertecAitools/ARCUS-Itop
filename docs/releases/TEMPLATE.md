# Arcus Service Desk <VERSION>

*Release date: <YYYY-MM-DD> · Kind: feature / maintenance / hotfix / major
(PAT-01) · Supported until: <date or "while current + 2 minors"> (PAT-02)*

<!--
PAT-08 template. Copy to docs/releases/<version>.md in the pull request that
bumps the version. Customer-facing: never name the underlying engine; say
"the service-management engine". Keep each line to what a customer
administrator or agent notices. Delete sections that are empty, except
"Upgrade notes" and "Known issues" (write "None.").
-->

## Highlights

One to three sentences: what this release is about.

## New

- **<Feature>** — what users can now do, and where (screen or setting).
  *Edition:* <all / Professional / Enterprise>.

## Improved

- <Change users will notice.>

## Fixed

- <Symptom as the user saw it.> (<internal ref, e.g. #123>)

## Security

- <Severity per PAT-03>: <component> — <what was fixed, without exploit
  detail>. <CVE if public.>

## Security review

<!-- Internal: delete this section before publishing to customers. SEC-01 §7. -->

- Threat models reviewed: <TM-0x, … or "none touched"> (`docs/security/threat-models/README.md`, review log updated)
- Open findings past PAT-03 targets: <none / list with approved exception>
- SBOM and image signatures: <present>
- Signed: <Security lead or delegate>, <date> — <no blocking issues / issues and decision>

## Deprecated and removed

- **Deprecated:** <thing> — use <replacement>; removed no earlier than
  <version / date> (PAT-02 §2).
- **Removed:** <thing> (deprecated in <version>).

## Upgrade notes

For SaaS customers: "Nothing to do." unless stated.

For dedicated installations:

1. **Before upgrading:** <backups, prerequisites, minimum current version>.
2. **New or changed settings:**

   | Setting | Default | Action |
   |---|---|---|
   | `EXAMPLE_SETTING` | `off` | Optional. Set to `on` to … |

3. **Data changes:** <tables created on first start, migrations, how long they
   take>.
4. **After upgrading:** <checks: `/healthz`, sign in, …>.
5. **Rollback:** <how, and whether data written since the upgrade survives>.

## Known issues

- <Issue> — workaround: <…>. Fix planned in <version>.

## Compatibility

| Component | Version in this release |
|---|---|
| Service-management engine | <x.y> |
| Database | MySQL <x.y> |
| Browsers | Current Edge, Chrome, Firefox, Safari |
