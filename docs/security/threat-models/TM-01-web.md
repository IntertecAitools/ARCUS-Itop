# TM-01: Web tier (nginx + single-page app)

**Owner:** Frontend lead · **Scope:** `frontend/`, `frontend/nginx/` ·
**Last reviewed:** 2026-12-04 (initial draft, `0e494ffe`)

## What it is

nginx serves the built React app and `/config.js` (installation names), and
proxies `/api/*` to the BFF. It is the only container published to the
network, bound to `127.0.0.1` by default behind the customer's or the CDN's
TLS proxy (`WEB_BIND`). The browser holds no tokens: only the session
cookie, set by the BFF.

**Entry points:** `GET /` and static assets; `GET /config.js`; `/api/*`
(proxied); `/.well-known/security.txt`; `/healthz`.
**Assets:** integrity of the code users run; the session cookie; what users
see on screen.

## Threats and mitigations

| STRIDE | Threat | Mitigation today | Source |
|---|---|---|---|
| S | Attacker sets `X-Arcus-Remote-User` to impersonate a user via header sign-in | nginx clears the header on every proxied request; header sign-in is off unless configured | `frontend/nginx/default.conf.template` (`proxy_set_header X-Arcus-Remote-User ""`) |
| S | Phishing page frames the app (clickjacking) | `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'` | nginx template |
| T | Cross-site scripting injects script through ticket text, names, articles | React escapes output; text from the system of record is rendered as text, never as HTML (`frontend/src/features/incidents/lib/itop-text.ts`); strict CSP `script-src 'self'`, no inline scripts | nginx template; `frontend/src/` |
| T | Tampered static files or a malicious dependency in the bundle | Lock files; dependency and image scanning with a release gate; signed images; SBOM | `security/README.md` |
| T | Cross-site request forgery on `/api` | Cookie `SameSite=Lax`; the BFF checks `Origin` against `CORS_ORIGINS` on state-changing requests | TM-02 |
| R | — | (No user actions are decided in the web tier) | |
| I | Sensitive data cached by browser or shared proxies | API responses `Cache-Control: no-store` from the BFF; HSTS; `Referrer-Policy` | nginx template; `backend/src/core/security-headers.ts` |
| I | Internal names leak (stack traces, engine name) | Customer-facing names from `/config.js`; errors mapped to plain messages by the BFF (`backend/src/core/public-text.ts`) | |
| D | Large uploads or slow requests exhaust the proxy | `client_max_body_size 33m`; proxy timeouts (120 s, 300 s for export/import); upstream rate limits in the BFF | nginx template |
| E | A non-admin reaches admin screens | Screens are hidden, but every admin route is enforced by the BFF (never trust the client) | TM-02; `frontend/src/config/modules.ts` (`adminOnly`) |

## Open

| # | Item | Owner |
|---|---|---|
| W1 | `style-src 'unsafe-inline'` remains in the CSP (needed by the UI library); review when the library allows nonces | Frontend lead |
| W2 | No Subresource Integrity needed today (all assets same-origin); re-check if a CDN-hosted asset is ever added | Frontend lead |
