# IRAOPS on Azure

IRAOPS is a second, independent installation of the same product, under the
name IRAOPS. It runs on **one Azure VM** with Docker
(`docker/docker-compose.prod.yml`, the same file as Intertec), behind **Azure
Front Door** (HTTPS), in **UAE North**. It has its own databases, its own
secrets, its own licence key and its own backups.

One code base, several installations. A merge to `main` is built and tested
**once** (`.github/workflows/azure-release.yml`). IRAOPS and the test site get
a version only when someone starts a release for them, and approves it:

```
merge to main ─▶ scans, tests, images ─▶ Azure registry ─▶ Approval ─▶ Servicedesk production
                                              │
         started by hand on GitHub ───────────┴──────────▶ Approval ─▶ IRAOPS, or the test site
```

The product's name comes from `deploy/azure/server/names.env`
(docs/deployment.md, "The product's name"). The images are the same.

| What | Where |
|---|---|
| The app | `terraform -chdir=deploy/azure/terraform output app_url` (an `*.azurefd.net` address until a domain is added) |
| Releases | GitHub → Actions → **Azure release to IRAOPS or the test site** |
| Server | Azure portal → resource group `iraops-prod` → VM `iraops-server`. No SSH: **Run command**, or `az vm run-command invoke` |
| Settings and secrets | Key Vault `iraops-kv-*`: `prod--*` (prod.env) and `itop--*` (itop.env). Names use `-` for `_`. Reachable only from the server and `operator_ips` |
| Deploy logs | the workflow run's Deploy step |
| Backups | Storage account `iraopsbackups*`, container `daily` (90 days); daily VM backups in the vault `iraops-backup-vault` (14) |
| Images | The Servicedesk's Azure registry (read only, with the server's own identity) |

## How it fits together

- **The deploy** is `server/deploy-servicedesk.sh`, the same as production's:
  backup, pull, settings from Key Vault (with `names.env` first), start, iTop
  upgrade when it changed, health check and smoke test, and back to the
  previous release on a failure. Azure starts it on the server (a managed run
  command); no port is open for it, and no password is stored.
- **Licences** are issued from the IRAOPS operator Licences page. They are to
  be signed with IRAOPS's own key in its Key Vault (kid `iraops-2026-1`,
  `licence_key_enabled`). Until that key exists and its public half is in the
  code, the settings still name the AWS key, and issuing needs AWS.
- **Before 2026-12-29** releases, images and the licence key came from AWS
  (`server/release-agent.sh`, `server/deploy.sh`, `docker-compose.azure.yml`,
  `pipeline/buildspec-*`, `aws/`). The first release from GitHub turns the
  agent off; those files are kept until then.
- **Front Door** forwards to the VM's port 8088 over HTTP. The VM's network
  security group admits only Front Door (`AzureFrontDoor.Backend`); port 22
  is closed.

## Day to day

**Releasing:** GitHub → Actions → **Azure release to IRAOPS or the test
site** → Run workflow → pick the site. Leave the version empty for the newest
on `main`; it must be built already. Then approve. About 2 minutes of
downtime, or about 15 when iTop changed.

**When a deploy fails:** the server switches back to the previous release by
itself and the workflow run turns red, with the log.

**Rolling back on purpose:** run the same workflow with the earlier version.
An iTop upgrade only goes forward.

**Changing a setting:** set it, then release (the same version is fine):

```powershell
.\deploy\azure\scripts\set-setting.ps1 -KeyVault <vault> prod SMTP_HOST -Value smtp.office365.com
.\deploy\azure\scripts\set-setting.ps1 -KeyVault <vault> prod SMTP_PASSWORD -Secret
```

**Running a command on the server** (for example the tenant tools):

```powershell
az vm run-command invoke -g iraops-prod -n iraops-server --command-id RunShellScript --scripts "docker ps"
```

## Restoring a backup

On the server (Run command, as root):

```bash
cd /opt/arcus/releases/$(cat /opt/arcus/state/app_tag)
export ARCUS_REGISTRY=<the image_base of the release> ARCUS_VERSION=$(cat /opt/arcus/state/app_tag) ARCUS_ITOP_VERSION=$(cat /opt/arcus/state/itop_tag)
export ARCUS_ENV_FILE=/opt/arcus/shared/prod.env ITOP_ENV_FILE=/opt/arcus/shared/itop.env
alias dc='docker compose -f docker/docker-compose.prod.yml -f deploy/azure/server/docker-compose.azure.yml --env-file /opt/arcus/shared/prod.env'
dc run --rm backup restore                      # lists the backups
dc stop itop itop-cron bff web
dc run --rm backup restore 20261103T020000Z      # the one to restore
dc up -d --no-build
```

A backup older than the server's copy is in Storage:
`AZCOPY_AUTO_LOGIN_TYPE=MSI azcopy copy "https://<account>.blob.core.windows.net/daily/<folder>" /opt/arcus/backups --recursive`.

## Building it from nothing

Written for the AWS release path of 2026. Today: step 1, then add the server to
`release_servers` in `servicedesk.tfvars` and apply that, then steps 5 and on
with a release from GitHub in place of `iraops-release`.

Once; this is how it was first built. Needs the Azure CLI (`az login`), the
AWS CLI signed in to the Intertec account, and Terraform.

```powershell
# 1. Azure: state storage, then everything else (about 30 resources)
.\deploy\azure\scripts\bootstrap-state.ps1 -SubscriptionId <subscription>
cd deploy\azure\terraform
"subscription_id = `"<subscription>`"`noperator_ips = [`"<your public IP>/32`"]`nnotify_emails = [`"approver@example.com`"]" | Set-Content terraform.tfvars
terraform init -backend-config=backend.hcl
terraform apply

# 2. AWS: the server's role, the release bucket, the iraops-release pipeline
cd ..\aws
"azure_tenant_id = `"$(terraform -chdir=../terraform output -raw tenant_id)`"`nazure_server_principal_id = `"$(terraform -chdir=../terraform output -raw server_principal_id)`"`nnotify_emails = [`"approver@example.com`"]" | Set-Content terraform.tfvars
terraform init
terraform apply

# 3. Azure again: tell the server where AWS is
cd ..\terraform
"aws_role_arn = `"$(terraform -chdir=../aws output -raw server_role_arn)`"`naws_release_bucket = `"$(terraform -chdir=../aws output -raw release_bucket)`"" | Add-Content terraform.tfvars
terraform apply

# 4. The licence key may sign for IRAOPS (deploy/aws: one line in licensing.auto.tfvars)
#    licence_extra_signers = ["<server_role_arn>"]   then plan (only the key policy changes) and apply

# 5. Settings
cd ..\..\..
.\deploy\azure\scripts\init-settings.ps1 -KeyVault (terraform -chdir=deploy/azure/terraform output -raw key_vault) `
  -AppUrl (terraform -chdir=deploy/azure/terraform output -raw app_url) -TimeZone Asia/Dubai
```

Then:

1. **Confirm the subscription email** AWS sends to each approver.
2. **Release change** on `iraops-release`, and approve. The first deploy
   installs iTop (about 15 minutes after approval).
3. Sign in as `admin` with the password from Key Vault
   (`itop--ITOP-ADMIN-PASSWORD`), and set up MFA.
4. Multi-customer mode needs a tenant: create the first organisation, then
   `tenants set` (docs/licensing-go-live.md) through Run command, and issue
   its licence on the Licences page.

## Intertec Servicedesk production on Azure

The same Terraform files also build Intertec's own production server, with
separate names (`servicedesk-*`), network, secrets, backups and state. In a **separate
checkout** (never the folder whose `.terraform` points at IRAOPS):

```powershell
cd deploy\azure\terraform
# terraform.tfvars (not in Git): subscription_id, operator_ips, notify_emails
terraform init -backend-config=servicedesk.backend.hcl
terraform plan -var-file=servicedesk.tfvars -out=tfplan   # must name no iraops resource
terraform apply tfplan
```

Its release agent is off (`release_agent_enabled = false`): it does not take
releases from the AWS release bucket. Its images are in its own registry
(`registry_enabled = true`), under `servicedesk/`.

On the server, `servicedesk` is `docker compose` for the running release
(`servicedesk ps`, `servicedesk logs bff`). The final AWS backup is kept in the
storage container `aws-final`, which has no expiry (`daily` keeps 90 days).

Mail, automatic closing and `itop-cron` have run here since 2026-12-28 11:10
UTC. Only one installation may read the support mailbox: never start the AWS
server's application, or a local copy with the production mail settings.

After changing a setting in Key Vault: `servicedesk-settings`, then
`servicedesk up -d`.

### Its web address

The Azure address is the permanent one (`terraform output app_url`); no own name
is used (decided 2026-12-28). To add one later:

`custom_domain` registers the name with Front Door; `terraform output
dns_records` gives the two records the domain's owner adds. Once the
certificate is issued, set `prod--APP-BASE-URL` and `prod--CORS-ORIGINS` to the
new address (links in emails use it) and apply the settings as above.

The notification templates hold the address in their text, so changing the
setting does not change them: replace the old address in `priv_action_email`
(`body`) and `priv_action_newsroom` (`url`) too. After the move from AWS, 17 and
1 of them still had the old one (put right on 2026-12-29).

Removing a name takes two applies: first the routes without it, then the name.
Azure refuses to delete one that a route still uses.

### Releases

`.github/workflows/azure-release.yml` replaces the AWS pipeline: each push to
`main` is scanned, tested and built, waits for approval, then
`deploy/azure/server/deploy-servicedesk.sh` backs up, deploys, checks, and goes
back to the previous release on a failure. To turn it on, in this order:

1. A repository administrator creates the environment `production` (Settings >
   Environments) with **required reviewers**, limited to the `main` branch.
   Without reviewers every push would deploy unapproved.
2. Set `github_repository` in `servicedesk.tfvars` and apply: two identities
   that only this repository can use. No password is stored.
3. Put the two ids of `terraform output github_client_ids` in the workflow file.

Each release's server files travel as the image `servicedesk/release:<tag>`;
GitHub has no access to the backup storage or the key vault.

### The licence key

`licence-key.tf` makes the signing key in Key Vault (kid `servicedesk-2026-1`).
The server signs with it since 2026-12-29: `prod--LICENCE-SIGNER` is `keyvault`,
with `prod--LICENCE-KEY-VAULT-KEY` (`terraform output licence_key`) and
`prod--LICENCE-KEY-VAULT-KID`. Licences signed in AWS (`arcus-2026-1`) keep
verifying. An installation accepts new licences only from a release that has
the new public key (6a8274d8309d or later).

### AI drafting

Off since the move: the settings name Amazon Bedrock and there is no key. To
turn it on without AWS, set `prod--RCA-AI-PROVIDER` to `anthropic`,
`prod--ANTHROPIC-API-KEY` and `prod--RCA-AI-MODEL`, then apply the settings as
above. With Claude in Microsoft Foundry (billed on the Azure account), also set
`prod--RCA-AI-BASE-URL` to `https://<resource>.services.ai.azure.com/anthropic`;
the model is then the deployment's name. Not tried yet on this installation.

## The test site

`intertec-test-server` (resource group `intertec-test`), built by hand. Its
settings are files on the server (`/opt/arcus/shared`), not in a Key Vault, and
its backups stay on it; a release leaves both alone. Its mail settings must
keep reading only the folder "Servicedesk Test". On the server, `arcus-dc` is
`docker compose` for the running release.

## Mail and a domain, later

Mail: the same settings as Intertec (`deploy/aws/README.md`, "Mail"), set with
`set-setting.ps1` (`prod`/`itop` instead of `prod-env`/`itop-env`).

A domain: add it to Front Door (custom domain with a managed certificate) in
`terraform/frontdoor.tf`, add the DNS record Front Door asks for, then set
`APP_BASE_URL` and `CORS_ORIGINS` to `https://<domain>` and **Release change**.

## Costs

About USD 130–160 a month: the VM (B2ms) and its 128 GB premium disk, Front
Door Standard, VM backups, Storage, Key Vault.
