# Component version register (PAT-10)

Generated 2026-12-04 by `node security/component-register.mjs` from the versions pinned in the repository and the vendor dates in `security/component-eol.json` (reviewed 2026-12-04). Do not edit by hand: change the pin or the EOL file and run it again. The monthly image rebuild keeps a dated copy with its record; `--check` runs in CI.

Status: **supported**; **ending** = end-of-life within 180 days, plan the upgrade (SUP-12 §5, PAT-02); **end-of-life**; **review** = the pinned version left the tracked line, update the EOL file; **no date** = the vendor publishes none (see the note). *Gate*: a gated component past end-of-life fails CI.

| Component | Vendor | Version | Line | Vendor end-of-life | Days left | Status | Gate | Pinned in | Note |
|---|---|---|---|---|---|---|---|---|---|
| Node.js (BFF runtime, web build) | OpenJS Foundation | 24.22.1 | 24 | [2028-04-30](https://github.com/nodejs/release#release-schedule) | 513 | ✅ supported | yes | `backend/Dockerfile` |  |
| Alpine Linux (BFF and web base OS) | Alpine Linux | 3.24 | 3.24 | [2028-05-01 (approx.)](https://alpinelinux.org/releases/) | 514 | ✅ supported | yes | `backend/Dockerfile` |  |
| nginx (web server) | F5 / nginx.org | 1.30.7 | 1.30 | [2027-04-30 (approx.)](https://nginx.org/en/download.html) | 147 | ⚠️ ending | yes | `frontend/Dockerfile` | Stable branches are fixed until the next stable branch (about a year). |
| PHP (engine runtime) | The PHP Group | 8.4 | 8.4 | [2028-12-31](https://www.php.net/supported-versions.php) | 758 | ✅ supported | yes | `docker/itop-prod/Dockerfile` | Active support ends 2026-12-31; security fixes until 2028-12-31. |
| MySQL (database) | Oracle | 8.4.13 | 8.4 | [2032-04-30](https://www.oracle.com/us/support/library/lifetime-support-technology-069183.pdf) | 1974 | ✅ supported | yes | `docker/docker-compose.prod.yml` | 8.4 LTS: premier support to April 2029, extended to April 2032. |
| iTop (engine, internal component) | Combodo | 3.4.0 | 3.4 | [none published](https://www.itophub.io/wiki/page?id=latest:release:start) |  | — no date |  | `iTop/core/config.class.inc.php` | Built from source in this repository; supported by us. Track Combodo's 3.x LTS notices for security fixes to merge. |
| Ubuntu Server (production EC2 host) | Canonical | 24.04 | 24.04 | [2029-05-31](https://ubuntu.com/about/release-cycle) | 909 | ✅ supported | yes | `deploy/aws/terraform/server.tf` | Standard support; ESM to 2034. |
| Kubernetes (supported cluster versions) | CNCF | 1.36 | 1.36 | [2027-06-28 (approx.)](https://kubernetes.io/releases/) | 206 | ✅ supported | yes | `docs/deployment/platform-matrix.md` | The oldest minor we support; each minor gets about 14 months of patches. 1.37 is supported to about 2027-10. |
| Fastify (BFF framework) | OpenJS Foundation | 5.2.1 | 5 | [none published](https://fastify.dev/docs/latest/Reference/LTS/) |  | — no date |  | `backend/package.json` | Current major; a major is supported for 6 months after the next one ships. |
| React (web app) | Meta | 19.0.0 | 19 | [none published](https://react.dev/versions) |  | — no date |  | `frontend/package.json` | Current major. |
| Helm (CI rendering of the chart; customers' own tool) | CNCF | 3.18.4 | 3 | [2026-11-11](https://helm.sh/blog/helm-4-released/) | -23 | ❌ end-of-life |  | `.github/workflows/ci.yml` | Helm 3 security fixes ended 2026-11-11; move CI to Helm 4 (the chart is unchanged). |
| Trivy (scanner) | Aqua Security | 0.76.1 | 0.76 | [none published](https://github.com/aquasecurity/trivy/releases) |  | — no date |  | `security/versions.env` | Rolling: only the latest release is supported; upgraded under security/versions.env. |
| Cosign (image signing) | Sigstore | 2.6.5 | 2 | [none published](https://github.com/sigstore/cosign/releases) |  | — no date |  | `security/versions.env` | Rolling. |
