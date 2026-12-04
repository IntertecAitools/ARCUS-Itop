# DDoS and traffic-flood response plan (SEC-19)

> **Status: DRAFT.** Owner: Security lead; approver: Cloud Operations lead.
> The WAF it describes is written in Terraform (`deploy/aws/terraform/edge-security.tf`)
> and **not applied** until the account owner approves the cost (section 6).

## 1. What protects the SaaS platform

| Layer | Protection | Status |
|---|---|---|
| Network (L3/L4) floods | AWS Shield Standard on CloudFront: automatic, no cost | Always on |
| Edge | CloudFront absorbs and caches; only CloudFront can reach the server (security group allows the CloudFront prefix list only) | On |
| Application (L7) | AWS WAF web ACL on CloudFront: AWS IP reputation list, anonymous-IP list (VPNs, Tor, hosting providers), common rule set (OWASP-style), known bad inputs, a rate limit per IP on all routes (`waf_rate_limit`, default 2,000 requests / 5 min) and a tighter one on sign-in and password routes (`waf_login_rate_limit`, default 100 / 5 min) | Written, off (`waf_enabled`) |
| Application | The BFF's own per-account sign-in throttling and lockout | On |
| Origin | Port 8088 (or 443 with origin TLS) from CloudFront only; no SSH | On |

WAF logs go to CloudWatch Logs `aws-waf-logs-<project>` (90 days; cookies and
the authorization header redacted). The alarm `<project>-waf-blocked-burst`
fires at more than 5,000 blocked (or counted) requests in 5 minutes.

## 2. Turning the WAF on

1. Account owner approves the cost (section 6).
2. `waf_enabled = true` (with `waf_mode = "count"`), `terraform plan`, review,
   apply. In count mode the rules only record what they would block.
3. For **two weeks**, review the WAF's sampled requests and the
   `CountedRequests` metric per rule once a week: anything legitimate that
   would be blocked (an integration, an office's VPN, large uploads) gets an
   exception (a scope-down or an allow rule) in `edge-security.tf`.
4. `waf_mode = "block"`, plan, apply. Watch the support queue for a day.
5. Record the decision and the two-week review in the change ticket.

## 3. Recognising an attack

| Signal | Where |
|---|---|
| `<project>-waf-blocked-burst` alarm | e-mail to the notify list |
| Requests per minute far above normal, 5xx rising | operations dashboard (`Arcus/SLO Requests`, `Errors5xx`) |
| Synthetic checks failing from outside | `<project>-synthetic-*` alarms |
| CloudFront `Requests` and `5xxErrorRate` | CloudFront console, *Monitoring* |
| Many sign-in failures from many addresses | BFF log (`auth.login.failed`), SIEM |

Normal traffic for comparison: the operations dashboard's last 7 days.

## 4. Response

**Severity:** service unavailable or badly degraded for customers = Sev 1;
traffic absorbed with no customer impact = Sev 3 (watch).
Follow [incident-process.md](../operations/incident-process.md) for roles and
status-page updates.

1. **Confirm** (5 min): dashboard and WAF metrics. Is it traffic (attack,
   or a customer's runaway integration) or a fault (deploy, engine, database)?
   A fault follows the normal incident runbooks.
2. **Identify the pattern** (WAF console → *Sampled requests*, or Logs
   Insights on `aws-waf-logs-<project>`):

   ```
   fields httpRequest.clientIp, httpRequest.uri, httpRequest.country
   | stats count(*) as n by httpRequest.clientIp, httpRequest.uri
   | sort n desc | limit 20
   ```

3. **Mitigate**, least disruptive first, each a Terraform change applied by
   the on-call engineer (approval by the incident lead is enough during a Sev 1):
   - in count mode: switch `waf_mode = "block"` at once;
   - lower `waf_rate_limit` (e.g. 500) or `waf_login_rate_limit` (e.g. 20);
   - block the offending addresses or countries: add an IP set or a
     geo-match rule (priority 1) to the web ACL;
   - a known customer's integration: contact them, and throttle its address
     with its own rate rule rather than blocking it.
   During a Sev 1 the change may be made in the WAF console first; it **must**
   be written into Terraform the same day (the drift check reports it otherwise).
4. **Escalate** if the mitigations do not hold within 30 minutes: open an AWS
   Support case (*Distributed denial of service*, highest severity the
   support plan allows). Shield Advanced (USD 3,000 a month, 1-year commitment)
   adds the AWS Shield Response Team and cost protection: a decision for the
   account owner, not for the incident.
5. **Communicate**: status page within 30 minutes of a Sev 1 (no attack
   details), customers' named contacts per their agreement.
6. **Recover**: when traffic is normal for an hour, remove temporary blocks
   that could hit legitimate users; keep the rate limits that helped.

## 5. Afterwards

Within 5 working days: a post-incident review (timeline, what worked, the
rules changed, cost of the extra traffic), and update this plan. Keep WAF
logs of the event beyond 90 days if a report to the authorities or customers
is needed (export them to the evidence bucket).

## 6. Cost (to approve before section 2)

| Item | Monthly |
|---|---|
| Web ACL | USD 5 |
| Rules and managed rule groups (4 groups + 2 rate rules) | about USD 6 |
| Requests | USD 0.60 per million |
| Bot Control, Shield Advanced | not included |
| WAF logs in CloudWatch | ingestion USD 0.50 / GB |

## 7. Deployed installations

The customer's own edge (load balancer, WAF, DDoS service) protects a
deployed installation; DEP-01 asks for it in the infrastructure readiness
checklist. The application's sign-in throttling works the same there.

## 8. Testing

Once a year, and after any rule change: in staging, send a burst above the
rate limit from one address (e.g. `hey -z 2m -q 50 https://staging/...`)
and check the requests are blocked (or counted) and the alarm fires. Never
test against production, and never use a third-party "stress test" service
without AWS's prior approval (AWS penetration-testing policy).
