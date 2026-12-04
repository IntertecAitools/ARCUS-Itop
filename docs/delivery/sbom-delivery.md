# Giving customers the SBOM (SEC-04)

Every release has a software bill of materials (CycloneDX 1.5 JSON) for
each image and for the source dependencies. Customers receive them as one
package per release.

## The package

`arcus-<version>-sbom.tar.gz`, made by `security/package-sbom.sh`:

| File | What it lists |
|---|---|
| `README.txt` | What each file is and how to check the package |
| `manifest.json` | Release, date, every file with its SHA-256 |
| `images/arcus-web.cdx.json` | The web image (nginx and the built app) |
| `images/arcus-bff.cdx.json` | The API server image (Node.js and its packages) |
| `images/arcus-engine.cdx.json` | The service-management engine image (PHP, Apache and their packages) |
| `source/backend.cdx.json`, `source/frontend.cdx.json` | The npm dependencies of the source |

with `arcus-<version>-sbom.tar.gz.sha256` beside it. Customer-facing names
only: the engine is "arcus-engine" in the package.

## Where it is made

- **SaaS releases:** the AWS build writes the package next to each
  production release (`s3://<pipeline bucket>/bundles/<tag>/`).
- **Tagged releases** (deployed installations): `.github/workflows/release.yml`
  attaches it to the GitHub release `v<version>`, with the coverage report
  and the component version register.

## How a customer gets it

| Customer | How | Who |
|---|---|---|
| SaaS | On request through support: `.\deploy\aws\scripts\share-sbom.ps1` (the release production runs) or `-Tag <tag>` prints a download link valid for 7 days and the SHA-256 to send with it | Support, Security lead approves the first request per customer |
| Deployed | In the delivery pack of each release (`docs/delivery/deployed/PAT-09-11-patching.md`), from the GitHub release assets | Delivery |
| Security questionnaires | Name the package; offer it under NDA if the customer requires | Security lead ([SEC-23](../policies/SEC-23-security-questionnaire-pack.md)) |

Record each delivery in the customer's ticket: release, file name, SHA-256,
date, and who received it.

## How the customer checks it

```powershell
Get-FileHash arcus-1.4.0-sbom.tar.gz -Algorithm SHA256
```

must equal the value in the `.sha256` file (or sent with the link). Inside,
`manifest.json` lists the SHA-256 of every SBOM. The files load in any
CycloneDX tool (Dependency-Track, OWASP tools, most vulnerability scanners).

## What it does not contain

No source code, no secrets, no customer data. Packages of the operating
system base images are included (they are in the image SBOMs).
