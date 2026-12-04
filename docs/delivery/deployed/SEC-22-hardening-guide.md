# Arcus Service Desk — Hardening guide for deployed installations

**Readiness items:** SEC-22, DOC-04 · **Version:** 0.1 draft, 2026-12-04 ·
**Status: DRAFT — needs review and approval by the Intertec Security lead
before it is given to a customer.** First use: the first customer
deployment, where the Delivery engineer records each check in §11.

*Customer-facing.* For the IT, infrastructure and security teams of
customers who run Arcus Service Desk on their own servers or private cloud.
It complements the infrastructure readiness checklist (DEP-01), which lists
what to provide; this guide says how to configure it securely. Where your own
security baseline (for example CIS Benchmarks, your government standard) is
stricter, follow yours: nothing here needs a weaker setting.

---

## 1. The installation at a glance

Arcus runs as a set of containers on one Linux server (or two, with a
separate database server), managed with Docker Compose:

| Container | Role | Network exposure |
|---|---|---|
| **web** | Serves the application and forwards API calls | One port (default 8088), bound to `127.0.0.1` unless you change it; your TLS proxy forwards to it |
| **application** (BFF) | Sign-in, permissions, business rules | Internal only |
| **engine** and **engine jobs** | The service-management engine that stores records, and its scheduled jobs | Internal only, on a network with no route out except to your mail server and database |
| **database** | MySQL 8.4 (bundled, or your own) | Internal only |
| **backup** | Nightly database and file backup | Internal; writes to a host folder |

Only the TLS proxy should be reachable by users. Nothing else needs an
inbound port.

## 2. Operating system baseline

Supported: Red Hat Enterprise Linux 9, Rocky / Alma Linux 9, Ubuntu Server
24.04 LTS, Debian 12 (64-bit, x86-64).

| # | Setting | How to check |
|---|---|---|
| OS1 | Minimal install: no desktop, no compilers, no unused services | `systemctl list-unit-files --state=enabled` |
| OS2 | Security updates applied at least monthly (critical within 7 days); automatic security updates where your change process allows | `dnf updateinfo list security` / `apt list --upgradable` |
| OS3 | Apply your CIS Level 1 (Server) benchmark or equivalent. Known compatible exceptions: allow IP forwarding (needed by Docker), keep the `overlay` and `br_netfilter` kernel modules | your benchmark report |
| OS4 | SELinux enforcing (RHEL family) or AppArmor enabled (Ubuntu/Debian) | `getenforce` / `aa-status` |
| OS5 | Time synchronised (chrony / systemd-timesyncd) to your NTP servers: sign-in codes and SLA clocks depend on it | `timedatectl` |
| OS6 | Host firewall on, default deny inbound (§3) | `firewall-cmd --list-all` / `ufw status verbose` |
| OS7 | Audit logging (`auditd`) on, with rules for changes to `/etc/docker`, the installation folder and the settings files; forward to your SIEM | `auditctl -l` |
| OS8 | Anti-virus / EDR: exclude `/var/lib/docker` and the database data directory from on-access scanning (scanning live database files corrupts or slows them); scan the backup copies instead | your EDR policy |

### Administrator access

| # | Setting |
|---|---|
| AC1 | Named accounts only; no shared logins. Intertec engineers get named accounts with MFA through your remote-access route (DEP-05), removed or disabled when the engagement ends. |
| AC2 | SSH: key-based only (`PasswordAuthentication no`), `PermitRootLogin no`, from your management network or bastion only. |
| AC3 | `sudo` for the named installation accounts; membership of the `docker` group is equivalent to root, so grant it only to those who would get `sudo`. |
| AC4 | Session and command logging on the bastion where your policy requires it. |

## 3. Network

### Ports

| From | To | Port | Purpose | Required |
|---|---|---|---|---|
| Users (browsers) | TLS proxy / load balancer | 443 | The application | Yes |
| TLS proxy | Arcus server | 8088 (configurable) | Forwarded traffic | Yes |
| Arcus server | Your SMTP relay | 587 (STARTTLS) or 465 | Notifications | Yes |
| Arcus server | Your mailbox (IMAP) | 993 | Email to ticket | Optional |
| Arcus server | Your identity provider | 443 | Single sign-on | Optional |
| Arcus server | Your MySQL (if not bundled) | 3306 | Database | When using your own MySQL |
| Arcus server | AI provider endpoint, or your on-premises model | 443 | AI drafting | Optional (Professional and above) |
| Arcus server | Intertec licence service | 443 | Licence activation and revocation list | Optional (offline licences also work) |
| Administrators | Arcus server | 22 | SSH from the management network | Yes |

Everything else inbound: denied. Outbound: allow only the destinations
above (plus your OS update mirror and container registry during
installation and upgrades). If outbound traffic goes through a web proxy
that inspects TLS, give the installer its CA certificate.

### Settings

| # | Setting |
|---|---|
| N1 | Keep the web port bound to `127.0.0.1` when the TLS proxy runs on the same server. If the proxy is a separate device, bind to the server's internal address only and allow only the proxy's address to reach that port. |
| N2 | Never publish the application, engine or database ports; the containers' internal networks are created for you and the engine network has no outbound route. |
| N3 | Put the server in a server segment (not the user LAN), behind your WAF if you have one. WAF rules must allow request bodies up to 33 MB on `/api/` (attachments) and JSON with HTML-like text (ticket descriptions). |
| N4 | Docker publishes ports by writing its own firewall rules, which can bypass `ufw`/`firewalld` rules. Keep the binding of N1 so the port is not reachable from outside even then; check with a port scan from another segment (§11). |

## 4. TLS proxy and certificates

Terminate TLS in front of the web container, on your load balancer, WAF or
a reverse proxy on the server.

| # | Setting |
|---|---|
| T1 | TLS 1.2 and 1.3 only; TLS 1.0/1.1 and SSLv3 off. Strong cipher suites only (ECDHE with AES-GCM or ChaCha20-Poly1305). |
| T2 | A certificate from a CA your browsers trust; RSA 2048+ or ECDSA P-256; full chain served; a named renewal owner and an expiry alert at 30 days. |
| T3 | Redirect HTTP (80) to HTTPS. HSTS is sent by the application (`max-age` one year); add `includeSubDomains` only if every subdomain is HTTPS. |
| T4 | Request body limit at least 33 MB; idle/read timeout at least 180 seconds (some AI and export requests wait that long). |
| T5 | Forward `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`; strip any incoming `X-Arcus-Remote-User` header unless you deliberately use header-based sign-in (the web container also strips it). |
| T6 | If your policy requires encryption on the internal hop as well, terminate a second TLS session on the server (for example nginx on the host forwarding to `127.0.0.1:8088`). |
| T7 | Test with your scanner (or `testssl.sh`): grade A expected. |

Example (nginx on the same server):

```nginx
server {
    listen 80;
    server_name servicedesk.example.com;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl http2;
    server_name servicedesk.example.com;
    ssl_certificate     /etc/pki/tls/certs/servicedesk.fullchain.pem;
    ssl_certificate_key /etc/pki/tls/private/servicedesk.key;   # 0600 root
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
    ssl_prefer_server_ciphers off;
    ssl_session_tickets off;
    client_max_body_size 33m;
    proxy_read_timeout 300s;
    location / {
        proxy_pass http://127.0.0.1:8088;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Arcus-Remote-User "";
    }
}
```

## 5. Storage and data at rest

| # | Setting |
|---|---|
| S1 | Encrypt the disks that hold `/var/lib/docker`, the database data and the local backup folder: LUKS (dm-crypt) on physical or VMware servers, or your hypervisor's / cloud's volume encryption. Keys in your key management system, not on the same disk. |
| S2 | Separate volumes for container data and for local backups (DEP-01 A5), so a full backup volume cannot stop the database. Alert at 80 % full. |
| S3 | The installation folder and settings files owned by root; settings files mode `0600` (§7). |
| S4 | The local backup folder is created `0700` (root only). **Copy every backup off the server every day** to storage the server cannot delete (immutable or write-once if available), encrypted. A backup that stays on the server does not protect you from losing the server or from ransomware. |
| S5 | Keep backup copies for your retention period (we suggest 30 days daily, 12 monthly) and test a restore at least every quarter (customer DR runbook, DOC-05). |
| S6 | Attachments are stored in the database, so the database encryption of S1 covers them. |

## 6. Containers and Docker

| # | Setting | How to check |
|---|---|---|
| C1 | Docker Engine from the vendor's repository, kept patched; Docker Compose 2.24 or later | `docker version`, `docker compose version` |
| C2 | Install only the signed Arcus images; verify signatures before an upgrade with the public key Intertec provides (`cosign verify`) | upgrade record |
| C3 | Docker daemon settings in `/etc/docker/daemon.json`: `"live-restore": true`, `"no-new-privileges": true`, `"icc": false`, `"userland-proxy": false`, log rotation `"log-driver": "local"` with `"log-opts": {"max-size": "50m", "max-file": "5"}`. Apply on the non-production server first and restart the stack once to confirm. *[These daemon settings have not yet been tested with Arcus by Intertec: Security lead to confirm before this guide is released.]* | `docker info` |
| C4 | Do not expose the Docker socket over TCP; do not mount it into any container | `ss -lntp \| grep dockerd` shows nothing |
| C5 | Do not add `privileged`, host networking, or extra volume mounts to the Arcus containers. Keep the provided compose files unchanged; put your settings in the settings files only | `git diff` / file checksums against the release bundle |
| C6 | Run the host benchmark (CIS Docker Benchmark, or `docker-bench-security`) and record exceptions | report |
| C7 | Rootless Docker and user-namespace remapping have not been tested with Arcus; do not enable them without agreeing it with Intertec | — |

## 7. Secrets

The installation has two settings files in the `docker/` folder of the
installation (`docker/*.env`): application settings and engine settings.
They hold the database passwords, the session secret, the service account
and mail credentials.

| # | Setting |
|---|---|
| K1 | Files owned by root, mode `0600`; never in a ticket, email or chat; a sealed copy in your password manager or vault (it is needed to restore). |
| K2 | Generate every secret randomly (at least 32 characters; the session secret at least 64): `openssl rand -base64 48`. Never keep the example values. |
| K3 | The session secret seals sessions and stored secrets. Changing it signs everyone out and voids issued API tokens; plan rotation in a maintenance window. Rotate on staff changes with access to it, and at least yearly. |
| K4 | Database and service-account passwords: rotate yearly and after any suspected exposure (procedure in the operations handbook; takes a short restart). |
| K5 | Mail: use an account dedicated to the service desk, with SMTP AUTH or an app registration limited to that mailbox (Microsoft 365: an application access policy). |
| K6 | API clients and webhook secrets are created in the product and shown once; store them in the consuming system's secret store. |
| K7 | Where your policy requires a vault (HashiCorp Vault, CyberArk, Azure Key Vault), render the two files from the vault at start-up; Intertec can help design this. |

## 8. Database (MySQL)

The bundled database needs no extra settings: it is reachable only on the
internal network. If you use **your own MySQL 8.4**:

| # | Setting |
|---|---|
| D1 | Two databases (records and application sessions), each with its own account limited to that database and to the Arcus server's address (`'arcus'@'10.0.5.20'`, not `'%'`). No `SUPER`, `FILE` or global privileges. |
| D2 | TLS required on the connection if it crosses a network: `require_secure_transport=ON`, accounts created `REQUIRE SSL`. |
| D3 | `local_infile=OFF`; `skip_name_resolve=ON`; `bind-address` to the database server's internal address; root login only locally. |
| D4 | InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`; `max_allowed_packet` at least 64M (attachments). Size the buffer pool per the sizing guide. |
| D5 | Data at rest encrypted (S1, or InnoDB tablespace encryption with your keyring). |
| D6 | Your database audit plugin on if your policy requires it; slow-query log on (1 s) for tuning. |
| D7 | Your own database backups in addition to the Arcus backup are welcome; the Arcus backup also captures the engine's files, which a database-only backup does not. |

## 9. Application settings

Checked by the installer and in the readiness review:

| # | Setting |
|---|---|
| A1 | Secure cookies on (sessions only over HTTPS). |
| A2 | Allowed web origins set to your exact address (e.g. `https://servicedesk.example.com`), never `*`. |
| A3 | Single sign-on through your identity provider with its MFA; or Arcus's own MFA **required** for every staff account. |
| A4 | One break-glass administrator account with a long random password and MFA, sealed in your vault, used only when single sign-on is down; its use is logged. |
| A5 | Session timeouts to your policy (defaults: 60 minutes idle, 12 hours absolute). |
| A6 | Self-registration on the portal off, or limited to your email domains. |
| A7 | AI features on only after your data protection review (AI data statement); off by default. |
| A8 | Mail: STARTTLS or TLS required to the relay. Publish SPF, DKIM and DMARC for the sender domain so notifications are not spoofed or rejected. |

## 10. Logging and monitoring

| # | Setting |
|---|---|
| L1 | Container logs rotated (C3) and shipped to your SIEM (syslog or file collector); the product can also export its security events (sign-ins, MFA, staff access, admin changes) to a SIEM — see the SIEM export guide. |
| L2 | Monitor: the web health endpoint (`/healthz`) every minute from your monitoring system; disk space; certificate expiry; the daily backup copy arriving off-server. |
| L3 | Keep application logs at least 30 days and security events at least 1 year, or your policy's periods. |
| L4 | Alert on: repeated failed sign-ins, break-glass account use, backup missing, disk over 80 %. |

## 11. Verification checklist (record at go-live)

Run on the installed server and attach the output to the operational
acceptance record (DEP-09).

| # | Check | Command / method | Result | By / date |
|---|---|---|---|---|
| V1 | Only 22 (management) and the web port (from the proxy) reachable | `nmap -Pn -p- <server>` from another segment | | |
| V2 | No container port published except web on the intended address | `docker ps --format '{{.Names}} {{.Ports}}'` | | |
| V3 | TLS grade A, TLS ≤1.1 refused | `testssl.sh https://servicedesk.example.com` | | |
| V4 | Security headers present (CSP, HSTS, X-Frame-Options) | `curl -sI https://servicedesk.example.com` | | |
| V5 | Settings files `0600 root` | `stat -c '%a %U %n' docker/*.env` | | |
| V6 | Backup folder `0700`, last backup copied off-server | `stat -c '%a' <backup folder>`; check the copy | | |
| V7 | Disks encrypted | `lsblk -o NAME,TYPE,FSTYPE,MOUNTPOINT` (crypt) or hypervisor evidence | | |
| V8 | Docker daemon settings applied | `docker info` | | |
| V9 | Image signatures verified for the installed version | `cosign verify` output | | |
| V10 | MFA or SSO enforced for staff; break-glass account sealed | sign-in test | | |
| V11 | A restore tested (DOC-05) | restore report | | |

## 12. Kubernetes (Helm) installations

When installing with the Helm chart instead of Docker Compose, the same
intent applies: TLS at the ingress (§4), only the web service exposed through
the ingress, network policies so only the application pods reach the engine
and database, the `restricted` Pod Security Standard where the chart
supports it, secrets from your secret store (§7), encrypted persistent
volumes (§5), and backups copied off the cluster. The chart's own README
lists its security values.

## Review

| Version | Date | Change | Reviewed by |
|---|---|---|---|
| 0.1 | 2026-12-04 | First draft | **[pending: Intertec Security lead]** |
| | | First use at a customer deployment (record §11) | **[pending: Delivery]** |
