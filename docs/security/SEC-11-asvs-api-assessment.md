# SEC-11: Self-assessment against OWASP ASVS L2 and the API Security Top 10

*Internal.* 2026-12-04. Branch `claude/readiness-sec-ai-release-2318be`
(on `main` at `0c684403`). Follows the pre-go-live review
(`docs/security-review.md`, 2026-10-21); its 14 fixes were re-checked and have
not regressed.

**How it was done.** A read-only review of the BFF (`backend/`), the web
tier's nginx configuration and the AWS Terraform, against OWASP ASVS 4.0.3
Level 2 and the OWASP API Security Top 10 (2023). Each finding was confirmed
by reading the code; the fixes below have tests. **Not done:** a run against
a local instance (Docker Desktop was down on the build machine: C: is full),
and no scan against production (not authorised). An independent penetration
test is still recommended before general availability.

## Verdicts

### ASVS 4.0.3, Level 2

| Chapter | Verdict | Notes |
|---|---|---|
| V1 Architecture | Meets | BFF is the only client of the engine; one tenancy enforcement point |
| V2 Authentication | Partial | Lockout, TOTP with replay guard, MFA attempt cap, SSO with PKCE/state/nonce. **Gap:** 8-character minimum, no breached-password check (#9) |
| V3 Sessions | Partial → improved | Rotation, hashing, sealing, timeouts. **Fixed:** password change now ends other sessions (#5). Remaining: idle default 60 min (ASVS asks 30), no `__Host-` cookie prefix (#11) |
| V4 Access control | Partial → improved | Route-level guard, admin gate, tenancy scoping, engine-enforced profiles. **Fixed:** the JIT staff-access bypass (#1). Remaining: mail intake appends by reference (#2) |
| V5 Validation / encoding | Meets | zod on every route, no pass-through schemas. **Fixed:** SSO return path (#6) |
| V6 Cryptography | Meets | Sealed sessions, hashed tokens, constant-time compare |
| V7 Logging | Partial | Redaction, break-glass and staff-access audit. **Open:** the AI audit line holds the full prompt text (#4) |
| V8 Data protection | Partial | `no-store`, redaction before AI. Same item #4; log retention not set (AI-08) |
| V9 Communications | Gap → partly fixed | **Fixed:** HSTS from the web tier. **Open:** CDN → server hop is plain HTTP (#3) |
| V10 Malicious code | Not assessed | Covered by the security pipeline (SEC-02 to SEC-05) |
| V11 Business logic | Partial | Sign-in, reset, registration and AI limits (AI-15). No general per-user API throttle (#13) |
| V12 Files | Partial | Size cap, name cleaning, page-like types served as bytes. No type allowlist or malware scan (#10) |
| V13 API | Partial | Bounded page sizes, origin check on writes. Export has no row cap (#13) |
| V14 Configuration | Partial → improved | **Fixed:** production refuses `AUTH_REQUIRED=false`; health check no longer leaks internals (#7, #8) |

### API Security Top 10 (2023)

| Risk | Verdict | Notes |
|---|---|---|
| API1 Object-level authorisation | Partial | Staff act with their own engine credentials; tenancy scoping on every call; portal scope. Exception: mail intake (#2) |
| API2 Authentication | Partial | Strong flows; weak password rule (#9) |
| API3 Property-level authorisation | Meets | Writable fields and every key checked; the engine enforces rights |
| API4 Resource consumption | Partial | Page, body, upload and AI caps. Export unbounded, uploads buffered (#10, #13) |
| API5 Function-level authorisation | Meets (after #1) | `/api/admin` needs an administrator; licence and staff-access routes check their own roles |
| API6 Sensitive business flows | Partial | Mail intake (#2) |
| API7 SSRF | Meets | No URL from users is fetched; only configured addresses |
| API8 Misconfiguration | Partial → improved | HSTS added, fail-open guard refused in production; origin TLS open (#3) |
| API9 Inventory | Meets | Duplicate-route check, documented route tables |
| API10 Unsafe consumption | Partial | Engine 5xx cleaned; AI output parsed against a schema and citations checked. Inbound mail sender unauthenticated (#2) |

## Findings

| # | Severity | Finding | State |
|---|---|---|---|
| 1 | **Medium** | With `STAFF_ACCESS=jit`, an operator on the platform's own address was unscoped and could read every customer's records without a grant. | **Fixed** in this branch: on the platform address operators get only the platform routes (`PLATFORM_ROUTE_PREFIXES` in `platform/tenancy/resolve.ts`); test in `staff-access.test.ts` |
| 2 | **Medium** | Mail intake appends any email whose subject names an open incident (`I-000123`) to its public log, whoever sent it; references are sequential and the sender is not authenticated, so it crosses tenants (`modules/mail-intake/mail-intake.service.ts`). | **Open — LATER.** Fix: append only when the sender is the caller, a contact of the ticket or an agent; otherwise open a new incident that mentions the reference |
| 3 | **Medium** | Transport: no HSTS; CloudFront → server is `http-only` (`deploy/aws/terraform/cdn.tf`), so session cookies and passwords cross that hop unencrypted; the security group admits any CloudFront distribution. | **HSTS fixed** (nginx, passed through CloudFront). **Origin TLS and a secret origin header: open — needs a Terraform change in production (owner's approval)** |
| 4 | Low | The AI audit line stores the full redacted prompt (`rca-ai.ts`, `auditEntry` → `sent`) in the container logs. | **Open — decision.** AI-08 documents this and asks Product to choose full text vs. fingerprint only; changing it now would contradict AI-08 |
| 5 | Low | Changing your own password left your other sessions alive. | **Fixed:** other sessions end, this one gets a new id; test in `auth.test.ts` |
| 6 | Low | SSO `returnTo=/%09/evil.com` passed the check (browsers strip the tab → `//evil.com`); only when no public URL is configured, which production sets. | **Fixed:** control characters refused; test in `sso.test.ts` |
| 7 | Low | `/health/upstream` (no sign-in) returned the engine's internal address and the raw socket error. | **Fixed:** both go to the log only |
| 8 | Low | Fail-open settings: `AUTH_REQUIRED=false` turned the guard off with nothing refusing it in production. | **Fixed:** refused at start-up with `NODE_ENV=production`. `COOKIE_SECURE` and `CORS_ORIGINS` defaults unchanged (deploy scripts set safe values) |
| 9 | Low | Passwords: 8-character minimum, no common/breached-password check (ASVS 2.1.1, 2.1.7). | Open — LATER: 12+ characters and a local blocklist; needs product decision (affects users) |
| 10 | Low | Uploads: no type allowlist, no malware scan, files up to 32 MiB buffered in memory. | Open — LATER |
| 11 | Info | Idle timeout default 60 min (ASVS: 30); no `__Host-` cookie prefix (renaming signs everyone out). | Open — LATER, product decision |
| 12 | Info | security.txt `Canonical` echoed the request's Host header. | **Fixed:** field removed (optional in RFC 9116) |
| 13 | Info | No general per-user API rate limit; export has no row cap. | Open — LATER |

Also checked and judged sound: the new `/api/admin/ai-usage` (administrator,
own tenant only) and `/api/admin/staff-access` (platform operators, platform
address, UUID ids, no self-approval, expiry checked on every request); no
pass-through schemas; every `limit` capped; no SSRF; redaction regexes run on
clipped text (no ReDoS).

## Next steps (not done here)

1. Origin TLS + secret header on CloudFront (finding 3): Terraform change,
   needs the Cloud Operations lead's approval.
2. Mail-intake sender check (finding 2): small change with tests, next
   sprint.
3. Product decisions on findings 4, 9 and 11.
4. Independent penetration test before general availability (SEC-23 F2).
