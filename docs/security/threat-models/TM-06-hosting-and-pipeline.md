# TM-06: Hosting and the build / release pipeline

**Owner:** Cloud Operations lead · **Scope:** `deploy/` (AWS, Azure, Helm,
operator, gitops, preflight), `.github/workflows/`, `security/`,
`docker/docker-compose.prod.yml` · **Last reviewed:** 2026-12-04 (initial
draft, `0e494ffe`)

## What it is

Where the containers run and how they get there. Intertec SaaS: AWS
us-east-1, one EC2 host with Docker Compose behind CloudFront, deployed by
CodePipeline with a manual approval. IRAOPS: Azure UAE North behind Front
Door. Customer-deployed: the customer's VMs (or Kubernetes with the Helm
chart) from signed images. CI on GitHub Actions builds, tests, scans, signs.

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Attacker reaches the host directly | No SSH, no inbound ports except the web port from the CDN; access only via SSM Session Manager under IAM (SaaS) | `deploy/aws/terraform/main.tf` |
| S | Unsigned or substituted image deployed | Images signed (cosign, key in KMS) and verified before deploy | `security/sign-image.sh`, `verify-image.sh`, `deploy/aws/terraform/image-signing.tf` |
| T | Malicious change reaches production | PR review, CI, scans with gate, manual CodePipeline approval by a second person | PAT-01, `.github/workflows/ci.yml`, `deploy/aws/terraform/pipeline.tf` |
| T | Compromised build dependency (supply chain) | Pinned tool versions (`security/versions.env`), lock files, SBOM per release, image scanning | `security/README.md` |
| T | Secrets in the repository or images | Settings in SSM Parameter Store (KMS) / Azure Key Vault; source secret scanning | `deploy/aws/scripts/init-settings.ps1`, `security/scan-source.sh` |
| R | Untraceable operator actions | CloudTrail for AWS API calls; SSM session logs; pipeline approval records | `deploy/aws/terraform/` |
| I | Traffic between CDN and origin read inside the cloud network | Origin security group accepts only the CloudFront managed prefix list; **TLS to origin is open (X1)** | `deploy/aws/terraform/cdn.tf` |
| I | Shared AWS account: other workloads see ours | Our resources tagged and IAM-scoped; no shared credentials | `deploy/aws/README.md` |
| D | Volumetric attack | CloudFront in front (AWS Shield Standard); origin rate limits in the BFF | `deploy/aws/terraform/cdn.tf` |
| E | Container breakout from a compromised process | Containers run as non-root where the image allows (`www-data` for cron); internal network for the engine and DB; **no `read_only`/`cap_drop` yet (X4)** | `docker/docker-compose.prod.yml` |

## Open

| # | Item | Owner |
|---|---|---|
| X1 | TLS from CloudFront to the origin | Cloud Operations lead |
| X3 | Fixed retention for container logs | Cloud Operations lead |
| X4 | Add `read_only`, `cap_drop: [ALL]`, `no-new-privileges` per container where compatible; the hardening guide (SEC-22 §6) gives customers the same advice | Cloud Operations lead |
| H1 | GitHub branch protection and required reviews: confirm settings and export them as evidence (CMP-10) | Engineering lead |
