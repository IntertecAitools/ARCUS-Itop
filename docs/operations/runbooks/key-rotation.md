# Runbook: key and secret rotation (OPS-04)

**When:** on a schedule (below), when someone who knew a secret leaves, and
**at once** when a secret may have leaked (that is also a security incident:
[../incident-process.md](../incident-process.md), and
[DPP-13](../../policies/DPP-13-breach-procedure.md) if personal data could be involved).

**Where secrets live:**
- SaaS (AWS): SSM Parameter Store, `/arcus-servicedesk/prod/prod-env/<NAME>`
  and `/itop-env/<NAME>`, encrypted. Change them with
  `deploy/aws/scripts/set-setting.ps1 ... -Secret` (hidden prompt, never on
  the command line). The **next deploy** applies them: start the pipeline
  (*Release change*) or let the next release do it.
- Kubernetes: the Secret named in `existingSecret` (or the one the chart
  made). Change it, then restart the pods that read it.
- Compose installations: `prod.env` / `itop.env` on the server, then
  `docker compose up -d`.

## Schedule and impact

| Secret | Rotate | Impact of rotating | Section |
|---|---|---|---|
| `SESSION_SECRET` | yearly, and on any doubt | **everyone is signed out** | 1 |
| Engine service account (`ITOP_PASSWORD`, `service-account-password`) | yearly | none if done in order | 2 |
| Database passwords (`SESSION_DB_PASSWORD`, `ITOP_DB_PASSWORD`, root) | yearly | a short restart | 3 |
| `OIDC_CLIENT_SECRET` | before the identity provider's expiry (Entra ID: max 24 months) | none if done in order | 4 |
| `SMTP_PASSWORD`, `ITOP_SMTP_PASSWORD` | when the mailbox owner changes it | mail queues until updated | 4 |
| `EVENTS_TOKEN` (event intake) | yearly | senders must change too | 5 |
| Site sender keys (OPS-09, one per site) | yearly, and when a site ends | that site must change too | 5 |
| `AWS_BEARER_TOKEN_BEDROCK` (AI features) | at its expiry | AI answers fail until updated | 4 |
| Licence signing key (KMS `alias/arcus-licence-signing`) | only if compromised; review every 3 years | needs a release | 6 |
| Image signing key (KMS `alias/<project>-image-signing`) | only if compromised | needs a re-sign | 7 |
| KMS keys for data (backups, session logs) | automatic yearly (`enable_key_rotation`) | none | — |

## 1. Session secret

Changing it ends every session (people sign in again). Do it out of hours
unless it leaked.

1. Generate: `openssl rand -base64 48`.
2. `.\deploy\aws\scripts\set-setting.ps1 prod-env SESSION_SECRET -Secret` and paste it.
3. *Release change* in CodePipeline (or approve the waiting release).
4. Check: sign in works; the old browser session is asked to sign in again.

## 2. Engine service account

The BFF signs in to the engine as this account. Change the engine first, then
the BFF, inside one deploy window:

1. Open the engine's emergency console (`docker/docker-compose.prod.itop-admin.yml`,
   [docs/deployment.md, "Emergency access to iTop"](../../deployment.md)) and
   change the service account's password; close the console again.
2. Immediately: `set-setting.ps1 prod-env ITOP_PASSWORD -Secret`, then
   *Release change*. Until the deploy finishes, API calls fail (a few minutes):
   announce a short maintenance window.

Kubernetes: change `service-account-password` in the Secret, then
`kubectl -n arcus rollout restart deploy/arcus-engine deploy/arcus-bff deploy/arcus-worker`
(the engine's setup container applies the new password on start).

## 3. Database passwords

1. Connect to MySQL as root (Session Manager, then
   `docker compose exec db mysql -uroot -p`), and
   `ALTER USER 'arcus_bff'@'%' IDENTIFIED BY '<new>';` (and `itop`).
2. Update `SESSION_DB_PASSWORD` / `ITOP_DB_PASSWORD` with `set-setting.ps1`
   (`itop-env` for the engine's), then *Release change*.
3. Root: `ALTER USER 'root'@'%' ...`, then `MYSQL_ROOT_PASSWORD` in `itop-env`
   (used only by backups and first install).

Check: the deploy's health check passes; `BackupFailures` stays 0 after the
next backup.

## 4. Identity provider, mail and AI credentials

Make the **new** credential first (a second client secret in Entra ID, a new
app password, a new Bedrock key), put it in with `set-setting.ps1 -Secret`,
deploy, check it works (a single sign-on, a test mail from *Settings > Mail*,
one AI answer), and only then delete the old one at the provider.

## 5. Event intake token and site sender keys

`EVENTS_TOKEN`: give the new token to every sender (monitoring tools,
the OPS-09 receiver's `EVENTS_TOKEN`) at the same time as you deploy it; the
intake accepts one token, so plan a 5-minute window, or accept that events in
that window are retried by the senders.

Site sender keys: issue a new key for the site, add it to the receiver's
`SITE_KEYS_FILE` (`"<site>": "<new key>"`), restart the receiver, and send the
key to the customer through the support channel (never by plain e-mail). The
customer sets `SITE_SENDER_KEY` in `/etc/arcus-site-sender.env`; the site's
spooled reports are re-sent with the new signature. When a site ends, delete
its line.

## 6. Licence signing key

Only on compromise, or a planned algorithm change. The trusted public keys
are compiled in (`backend/src/platform/licensing/sdk/public-keys.ts`), so
this is a release, in this order:

1. Create a new KMS key (copy `aws_kms_key.licence_signing` with a new alias,
   e.g. `alias/arcus-licence-signing-2`), plan, apply.
2. Add its public key to `public-keys.ts` under a new `kid` (`arcus-2027-1`),
   keeping the old one. Release.
3. Point the licence desk at it: `LICENCE_KMS_KEY_ID` and `LICENCE_KMS_KID`.
   New and re-issued licences use it.
4. Re-issue every licence (licence desk, **Re-issue**) so no customer depends
   on the old key.
5. On compromise: in the next release, remove the old `kid` (licences signed
   with it are then refused) and schedule the old KMS key for deletion.
   Otherwise remove it once every installation runs a release that has the new key.

## 7. Image signing key

On compromise: create a new key (`image-signing.tf`), apply, run the
pipeline (the build signs with the new key, the server checks with it), then
schedule the old key for deletion. Images signed only with the old key are
refused after that, which is the intent.

## Record it

For each rotation note in the change ticket: which secret, why (schedule,
leaver, suspected leak), when, who, and the check result. Never paste the
secret into the ticket.
