# Secret rotation schedule and procedures (SEC-08, DPP-07)

> **Status:** schedule written; database-password rotation and the
> SESSION_SECRET impact tested locally (`ops/rotation/rotate-local.sh`,
> results in `docs/testing/TEST_LOG.md`). Not yet run against production:
> the first production rotation is the first scheduled one below.
> Customer-facing summary: `docs/product/10-authentication-security.md`, "Secrets management".

Where secrets live: SSM Parameter Store SecureString (AWS) or Key Vault
(Azure), written into the server's env files at each deploy. A rotation is
always: **new value in the vault → deploy (or restart) → check → retire the
old value**. `set-setting.ps1` (AWS or Azure) sets a value; secrets are typed
at a hidden prompt, never on the command line.

## Schedule

Owners are roles: **Ops** = platform operations (runs the change),
**Sec** = security lead (approves, keeps this table), **Cust** = the
customer's own administrator (deployed installs).

| Secret | Frequency | Also rotate when | Owner | How (section below) | Downtime |
|---|---|---|---|---|---|
| Database account passwords (`ITOP_DB_PASSWORD`, `SESSION_DB_PASSWORD`) | 12 months | an operator with access leaves; suspected exposure | Ops | [Database passwords](#database-passwords) | none (dual password) |
| MySQL root (`MYSQL_ROOT_PASSWORD`) | 12 months | same | Ops | [Database passwords](#database-passwords) | none |
| Engine service account (`ITOP_PASSWORD`) | 12 months | same | Ops | [Engine service account](#engine-service-account) | seconds (BFF restart) |
| Engine administrator (`ITOP_ADMIN_PASSWORD`) | 12 months, or after each break-glass use | same | Ops | changed in the product (Settings → password) and the vault value updated | none |
| `SESSION_SECRET` | **on event only** (exposure, operator with access leaves); reviewed yearly | — | Sec approves, Ops runs | [SESSION_SECRET](#session_secret) | everyone signs in again; MFA re-enrolment; licence re-activation |
| SMTP passwords (`SMTP_PASSWORD`, engine SMTP) and mailbox intake (`MAIL_INTAKE_*`) | 12 months, or the mail provider's policy | exposure | Ops (Cust for their own mailbox) | new password/app secret at the provider → vault → deploy → send a test mail → revoke old | none |
| Microsoft 365 mailbox app secret (`MAIL_GRAPH_CLIENT_SECRET`) | before its expiry in Entra (ask IT for the date): mail stops both ways when it runs out | exposure | Ops with IT | IT adds a second secret → vault → deploy → send a test mail → IT deletes the old | none |
| Mail relay password (`MAIL_RELAY_PASSWORD`) | 12 months | exposure | Ops | new random value → vault → deploy (BFF and iTop restart with it) | none; queued email waits |
| SSO client secret (`OIDC_CLIENT_SECRET`) | before the identity provider's expiry (Entra: max 24 months; set a 12-month secret) | exposure | Ops with the IdP owner | add a second secret at the IdP → vault → deploy → test sign-in → delete old | none |
| AI keys (`ANTHROPIC_API_KEY`, `AWS_BEARER_TOKEN_BEDROCK`) | 90 days | exposure | Ops | new key at the provider → vault → deploy → "Draft with AI" once → revoke old | none |
| Public API / integration tokens (`EVENTS_TOKEN`, customer API clients) | 12 months | exposure | Cust (their clients), Ops (`EVENTS_TOKEN`) | issue new, switch the caller, revoke old | none |
| Licence signing key (KMS, asymmetric) | 24 months, or on exposure | — | Sec | [Asymmetric KMS keys](#asymmetric-kms-keys-manual-rotation) | none (new `kid`, old one verifies until retired) |
| Image signing key (KMS, asymmetric) | 24 months, or on exposure | — | Sec | [Asymmetric KMS keys](#asymmetric-kms-keys-manual-rotation) | none |
| Backup KMS key (symmetric, when `enable_backup_kms_separation`) | automatic, yearly (`enable_key_rotation = true`) | exposure: new key + re-encrypt | key admins | KMS rotates the material itself; old material still decrypts | none |
| SSM parameters' key (`aws/ssm`, AWS managed) | automatic, yearly (AWS) | — | AWS | nothing to do | none |
| TLS certificates (ACM, Front Door, a customer's proxy) | ACM / Front Door: renewed automatically; a customer-supplied certificate: before expiry (alarms at 30 and 7 days, `certificate_arn`) | key exposure | Ops (Cust for their proxy) | ACM/Front Door managed; otherwise import the new certificate and reload the proxy | none |

Record every rotation (date, secret, who, result) in `docs/testing/TEST_LOG.md`
under Sessions, like any test.

## Database passwords

MySQL 8.4 keeps two passwords per account during the switch-over, so no
connection fails. On the server (Session Manager, `sudo -i`), with `dc`
being the compose command for the running release:

```bash
# 1. new value in the vault (prompted, hidden)
#    deploy/aws/scripts/set-setting.ps1 itop-env ITOP_DB_PASSWORD -Secret   (SESSION_DB_PASSWORD: prod-env)
# 2. let MySQL accept both
dc exec db mysql -uroot -p -e "ALTER USER 'itop'@'%' IDENTIFIED BY '<new>' RETAIN CURRENT PASSWORD;"
# 3. deploy (writes the new env files, restarts the services)
# 4. ITOP_DB_PASSWORD only: the engine keeps its database password in its
#    own config file (db_pwd in conf/production/config-itop.php); set it to
#    the new value (docs/deployment.md, "Changing iTop's configuration by
#    hand") and restart itop and itop-cron
# 5. check: web healthy, a backup runs (dc run --rm backup backup)
# 6. retire the old password
dc exec db mysql -uroot -p -e "ALTER USER 'itop'@'%' DISCARD OLD PASSWORD;"
```

`MYSQL_ROOT_PASSWORD`: `ALTER USER 'root'@'%' … ; ALTER USER 'root'@'localhost' …`,
then the vault value (the `db` health check reads it from itop.env).

Tested by `ops/rotation/rotate-local.sh`: with RETAIN both passwords sign in,
after DISCARD the old one is refused and the new one works; root likewise.

## Engine service account

`ITOP_PASSWORD` is the BFF's account in the engine. `itop-setup` (run on
every deploy) sets the account's password from it, so: new value in the
vault (prod-env, `-Secret`) → deploy → `web` turns healthy (its check signs
in as that account). If `web` stays unhealthy the deploy rolls back and the
old value still works.

## SESSION_SECRET

It is the key that seals sessions, MFA secrets, the SSO state cookie,
queued mail, integration tokens and the installation's licence-report key.
There is one key and no key ring yet, so a rotation:

- signs everyone out;
- makes every MFA enrolment unreadable: users enrol again at their next
  sign-in;
- leaves queued (unsent) mail undeliverable;
- invalidates integration tokens (callers fetch new ones);
- loses the installation's licence-report key: re-activate the licence.

`ops/rotation/session-secret-check.ts` proves the mechanism with the BFF's
own sealer (a value sealed under the old secret does not open under the new
one; new values do). Therefore it is rotated on an event, in a maintenance
window (`maintenance-windows.md`), announced to users:
`openssl rand -base64 48` → vault (prod-env, `-Secret`) → deploy → sign in,
enrol MFA, re-activate the licence, check mail goes out.
**Gap:** routine rotation without these effects needs a key ring in the BFF
(seal with the newest key, open with any listed key); owner: backend.

## Asymmetric KMS keys: manual rotation

The licence and image signing keys are asymmetric (`SIGN_VERIFY`); KMS cannot
rotate them automatically (`enable_key_rotation` must stay false). Rotation
is a new key:

1. Create the new key (Terraform: a second key resource or a new alias
   target), publish its public key (licence verifiers: a new `kid`; image
   verification: the server's public key).
2. Sign new licences / images with the new key; keep the old public key
   accepted until every licence or image in the rollback range signed with it
   has been replaced.
3. Disable the old key, then schedule its deletion (30-day window).
Details: licensing Build Guide section 12 ("Changing the signing key"),
`deploy/aws/README.md` ("Image signing").

## Customer-managed keys (BYOK)

- **SaaS backups:** `enable_backup_kms_separation = true` with
  `backup_kms_key_arn` = a key in the customer's (or our security) account.
  The customer's key policy must allow our server role to Encrypt, Decrypt
  and GenerateDataKey through S3; revoking that grant makes new backups fail
  and old ones unreadable to us, which is the point and must be in the
  contract. `deploy/aws/terraform/backup-kms.tf`, `backup-immutable.md`.
- **SaaS settings (SSM):** the SecureStrings can be encrypted with a
  customer-managed key instead of `aws/ssm` (`set-setting.ps1` writes with the
  default key today; a `--key-id` option is the change needed, with the
  server role granted `kms:Decrypt` through SSM). Not built.
- **Deployed (on-premises):** secrets stay in the customer's own key store
  (HashiCorp Vault, Azure Key Vault, CyberArk, a file readable by root only).
  The platform reads env files; the customer's tooling renders them at deploy
  time, as `deploy.sh` does from SSM. Backups are encrypted with the
  customer's key by their backup system (the platform writes plain dumps into
  `BACKUP_DIR` with mode 0700).
