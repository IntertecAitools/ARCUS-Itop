# Runbook: certificates (OPS-04, DPP-06)

Every certificate Arcus uses, who renews it, and what to do when renewal
fails. Most renew themselves; the job here is to notice when they do not.

| Certificate | Renewed by | Alarm | If it expires |
|---|---|---|---|
| CloudFront default (`*.cloudfront.net`) | AWS | — | Cannot expire (AWS's own) |
| Custom domain on CloudFront (ACM, us-east-1) | ACM, automatically, while its DNS validation record exists | `<project>-certificate` (`DaysToExpiry` under 30, `monitoring.tf`) | Visitors see a certificate error: **Sev 1** |
| Origin (server's own name, `origin_tls_domain`) | certbot on the server, from 30 days before expiry | CloudFront 502s; synthetic check fails | CloudFront cannot reach the server: **Sev 1** |
| Kubernetes ingress (cert-manager or your own Secret) | cert-manager, or the customer's PKI | the customer's monitoring; `helm test` | Visitors see a certificate error |
| SIEM TLS (`SIEM_TLS_CA_FILE`) | the customer's SIEM team | export errors in the BFF log | Audit events queue and retry |
| Single sign-on (the identity provider's signing keys) | the identity provider (OIDC discovery publishes new keys) | sign-in failures | Fetched again automatically |

## 1. Custom domain on CloudFront (ACM)

ACM renews a DNS-validated certificate on its own from 60 days before expiry,
**as long as the `_xxxx.acm-validations.aws` CNAME record still exists** in
the domain's DNS.

When the alarm fires (fewer than 30 days left):

1. ACM console (us-east-1) → the certificate → **Renewal status**. If it says
   *Pending validation*, the validation CNAME is missing or changed: put back
   the record ACM shows, and wait (up to a few hours).
2. If the domain moved DNS provider, add the record there.
3. Last resort (fewer than 7 days): request a new certificate for the same
   names, validate it, set `certificate_arn` to the new ARN, `terraform plan`
   (one in-place change to the distribution's viewer certificate), apply.
   CloudFront takes up to 15 minutes to switch.

**Check:** `openssl s_client -connect <domain>:443 -servername <domain> </dev/null 2>/dev/null | openssl x509 -noout -enddate`
shows the new date.

**Minimum TLS version:** with a custom certificate the distribution uses
`TLSv1.2_2021` (TLS 1.2 and 1.3 only, strong ciphers). Check after any change:

```powershell
openssl s_client -connect <domain>:443 -servername <domain> -tls1_1
```

must fail with a handshake error, and `-tls1_2` must succeed.

## 2. Origin TLS (CloudFront to the server)

Set up once in four steps (`deploy/aws/terraform/edge-security.tf`), so the
site never goes down:

1. Set `origin_tls_domain` (e.g. `origin.servicedesk.example.com`) and
   `origin_tls_zone_id` (its Route 53 hosted zone), `terraform plan`, review,
   apply. This makes the DNS record, lets the server answer certbot's DNS
   challenge for that one name, and opens 443 to CloudFront only.
2. On the server, through a recorded session:

   ```
   cd /opt/arcus/releases/$(cat /opt/arcus/state/app_tag)
   sudo ORIGIN_DOMAIN=origin.servicedesk.example.com CERT_EMAIL=ops@example.com bash deploy/aws/server/origin-tls/setup-origin-tls.sh
   ```

   It installs nginx and certbot, gets the certificate (DNS challenge, port 80
   stays closed), puts nginx on 443 with TLS 1.2/1.3 only, and checks itself:
   TLS 1.2 works, TLS 1.1 is refused, the app answers over HTTPS. Do not go on
   unless it ends with *Origin TLS ready*.
3. `origin_tls_active = true`, plan, apply: CloudFront now connects with
   HTTPS and checks the certificate. Wait 15 minutes, then run the smoke test
   and watch the synthetic check.
4. `origin_tls_close_http = true`, plan, apply: port 8088 is closed.

**Back out:** step 3 → set `origin_tls_active = false` and apply (CloudFront
goes back to HTTP on 8088, which stays open until step 4). After step 4,
undo step 4 first.

**Renewal:** certbot's timer (`systemctl list-timers certbot.timer`) renews
from 30 days before expiry and reloads nginx. To check or force it:

```
sudo certbot renew --dry-run
sudo certbot certificates
```

If renewal fails, the usual cause is the server's IAM right to change the
`_acme-challenge` TXT record (`<project>-server-certbot` policy) or the zone
ID. Fix it and run `sudo certbot renew`. In an emergency, set
`origin_tls_active = false` and apply: the site keeps working over the
private HTTP leg while you fix it.

**After a stop/start** the server's public address changes: `terraform apply`
updates both CloudFront and the origin DNS record (TTL 60 s).

## 3. Kubernetes ingress

The chart uses the Secret in `ingress.tls.secretName` (default
`<release>-tls`). With cert-manager (`cert-manager.io/cluster-issuer`
annotation) it renews itself; check `kubectl -n arcus get certificate` shows
`READY True` and a renewal time. With your own PKI, replace the Secret:

```powershell
kubectl -n arcus create secret tls arcus-tls --cert=fullchain.pem --key=privkey.pem --dry-run=client -o yaml | kubectl apply -f -
```

The ingress controller picks it up without a restart.

## 4. Deployed (Compose) installations

The customer's load balancer or reverse proxy ends TLS; its certificate is
the customer's. Intertec's operations centre is told by the site sender only
if the application becomes unreachable. The customer's runbook should name
the owner and the renewal date (DEP-01 infrastructure readiness checklist).

## 5. Record it

Note in the change ticket: which certificate, old and new expiry, and the
TLS check result. For DPP-06 evidence, keep the `openssl` output of the TLS
1.1 (refused) and 1.2 (accepted) checks in the ticket.
