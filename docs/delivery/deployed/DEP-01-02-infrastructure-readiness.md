# DEP-01 / DEP-02: Infrastructure readiness checklist and customer sign-off

**Status: DRAFT — needs approval by the Delivery lead and the Cloud
Operations lead.** Server sizes are subject to the performance test results
(`docs/performance-targets.md`).

*Customer-facing once approved.* Version 0.1, 2026-12-04. Sent to the
customer **on the day the contract is signed**. Installation starts only when
§3 is signed.

> Internal notes for the approvers are in *[square brackets and italics]*.
> Remove them before sending.

---

## ARCUS SERVICE DESK — INFRASTRUCTURE READINESS CHECKLIST

**Customer:** ______________________ **Contract / order ref.:** ____________

**Size tier:** Small / Medium / Large **Edition:** Essentials / Professional / Enterprise

**Customer infrastructure contact:** ______________________ **Target ready date:** ____________

Arcus Service Desk runs in your environment as a small set of containers:
a web server, an application server, the service-management engine and a
database. This checklist is everything your teams need to prepare before our
engineers can install it. Please fill the **Status** and **Owner** columns,
attach the evidence asked for, and return it with the sign-off in §3.

Status values: **Ready**, **In progress** (give a date), **N/A** (say why).

### 1. Size tiers

Pick the tier that matches your number of named agents. If you expect to grow
into the next tier within 18 months, size for the next tier.

| Tier | Named agents | Portal users | Tickets a year | Production server(s) |
|---|---:|---:|---:|---|
| **Small** | up to 50 | up to 2,000 | up to 50,000 | 1 VM: 4 vCPU, 8 GB RAM, 150 GB SSD |
| **Medium** | up to 250 | up to 10,000 | up to 250,000 | 1 VM: 8 vCPU, 16 GB RAM, 300 GB SSD; or 2 VMs (application 4 vCPU / 8 GB; database 4 vCPU / 16 GB / 300 GB SSD) |
| **Large** | up to 1,000 | up to 50,000 | up to 1,000,000 | Application: 8 vCPU / 16 GB, 100 GB; database: 8 vCPU / 32 GB, 1 TB SSD (or your managed MySQL 8.4 service) |

*[Sources: CPU/RAM from `docs/performance-targets.md`, "Size tiers". Disk is
our estimate: database + attachments + 14 days of local backups; confirm
after the data-volume tests. Large is shown with one application server
because running two behind a load balancer is not supported yet
(`docs/product/03-architecture.md`, "Horizontal scaling"). Do not sell Large
until it is load-tested.]*

Non-production (test) installation: the same layout as the Small tier is
enough for any tier unless you need performance testing.

### 2. Checklist

#### A. Servers

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| A1 | Production virtual machine(s) | Sized as §1. x86-64. Any hypervisor or cloud. | | | VM names, IPs |
| A2 | Non-production virtual machine | For testing upgrades before production (strongly recommended; required with managed operations) | | | |
| A3 | Operating system | A supported 64-bit Linux: Red Hat Enterprise Linux 9, Rocky / Alma Linux 9, Ubuntu Server 24.04 LTS or Debian 12. Patched, hardened to your standard. | | | `cat /etc/os-release` |
| A4 | Container runtime | Docker Engine with Docker Compose **2.24 or later** (`docker compose version`). Podman is not supported. | | | command output |
| A5 | Disk layout | Separate volume for container data (`/var/lib/docker`) and one for local backups, both SSD. Not on a network share that can lose writes. | | | `df -h` |
| A6 | Time | NTP configured and in sync on every server | | | `timedatectl` |
| A7 | Administrator access for installation | A named Linux account for Intertec with `sudo`, through your remote access route (DEP-05) | | | |
| A8 | Anti-virus / EDR exclusions | Exclude the container data and database directories from on-access scanning (scanning database files corrupts them or slows them badly); scan the backup copies instead | | | exclusion list |
| A9 | Kubernetes *(instead of A1–A5, when available)* | **Not available yet.** Our Helm chart is in preparation; until it is released, installations use virtual machines. | N/A | | |

#### B. Database

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| B1 | Choice | **Bundled** (we install MySQL 8.4 in a container on the server; recommended for Small and Medium) or **your own MySQL 8.4** server or managed service | | | |
| B2 | Your own MySQL only | MySQL 8.4, InnoDB, `utf8mb4`; two empty databases and one account with full rights on them; reachable from the application server on port 3306; TLS on that connection if it crosses a network | | | |
| B3 | Your own MySQL only | Your DBAs back it up (we still take application backups, see D) and agree tuning with us (`innodb_buffer_pool_size` and connection limits) | | | |

#### C. Network, load balancer, DNS and certificates

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| C1 | Host name | One DNS name for the service, for example `servicedesk.example.com`, resolving inside (and, if needed, outside) your network | | | `nslookup` |
| C2 | TLS certificate | A certificate for C1 from a CA your browsers trust, with its chain. Renewal owner named. RSA 2048+ or ECDSA P-256. | | | expiry date, renewal owner |
| C3 | Load balancer or reverse proxy | Your load balancer, WAF or reverse proxy terminates TLS for C1 and forwards to the application server on **one port (default 8088)**, plain HTTP on your internal network or TLS if your policy requires. Request body limit at least **33 MB** (attachments of 32 MB). Idle timeout at least **180 seconds** (AI drafting waits up to that long). | | | config summary |
| C4 | Proxy headers | The proxy sets `X-Forwarded-For` and `X-Forwarded-Proto`, and **removes** any `X-Arcus-Remote-User` header arriving from clients | | | config summary |
| C5 | Firewall: inbound | Users → load balancer: 443. Load balancer → application server: 8088. Nothing else open to the application server except administration (SSH 22 from your jump host / PAM only). | | | rule list |
| C6 | Firewall: outbound from the application server | SMTP (C/D below); IMAP 993 if email-to-ticket is used; your identity provider (443) if SSO is used; your AI endpoint (443) if AI is used. Installation and updates: Intertec's registry (443) **or** offline bundles (PAT-09 §4). Licence activation: online (443 to Intertec) **or** by file. No other internet access is needed. | | | rule list |
| C7 | Internal proxy | If outbound traffic must go through a web proxy, its address and whether it inspects TLS (then its CA certificate) | | | |
| C8 | Monitoring access | Your monitoring tool can reach the server (or we install a read-only agent, with managed operations) | | | |

#### D. Email (SMTP / Microsoft 365)

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| D1 | Outgoing mail | An SMTP relay or mailbox for notifications: host, port (587 STARTTLS or 465 TLS), account and password, and a sender address, for example `servicedesk@example.com`. Microsoft 365: `smtp.office365.com:587` with SMTP AUTH allowed for that mailbox, or an internal relay. | | | test email received |
| D2 | Sender domain | SPF / DKIM for the sender domain include the relay, so notifications are not marked as spam | | | |
| D3 | Email to ticket *(optional)* | A support mailbox reached by IMAP (993, TLS). Microsoft 365: an Entra ID app registration with IMAP access to that mailbox (OAuth), or IMAP with an app password where your policy allows | | | test email read |
| D4 | Mailbox folders *(optional)* | A folder for processed messages, if you want them moved rather than marked read | | | |

#### E. Single sign-on and identity

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| E1 | Identity provider *(Professional and Enterprise)* | An **OpenID Connect** identity provider, for example Microsoft Entra ID, Okta, Keycloak or ADFS 2019+. SAML-only providers are not supported. | | | |
| E2 | App registration | Redirect URI `https://<C1>/api/auth/sso/callback`; client ID and secret; the claim that carries the user's email address | | | |
| E3 | MFA | Your provider enforces MFA for staff, and sends the `amr` claim; or staff use the authenticator app in Arcus | | | |
| E4 | Users and groups | Source of people (agents and requesters): a CSV export, or a scheduled import from your directory (agreed in design) | | | |
| E5 | Break-glass account | Two named administrators who can sign in with a password and authenticator if your provider is down | | | names |

#### F. Backup storage

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| F1 | Local backup space | The application writes a daily backup (database and files) to a local folder, kept 14 days. Space: about 15 × the compressed database size. | | | |
| F2 | Off-server copy | A daily copy of that folder to storage **outside the server**: your backup tool, or an S3-compatible / SMB / NFS target. | | | first successful copy |
| F3 | Immutable copy | The off-server copy is on **object-lock (WORM) or immutable storage**, kept at least 30 days (recommended 90), so ransomware or an administrator mistake cannot delete it. For example S3 Object Lock in compliance mode, an immutable backup repository, or an object-lock capable appliance. | | | retention setting screenshot |
| F4 | Encryption | Backups are encrypted at rest; the keys are held outside the server | | | |
| F5 | Restore test location | A VM where a backup can be restored for the acceptance test (DEP-09), for example the non-production VM | | | |

#### G. Remote access for Intertec

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| G1 | Remote access route | Through **your** VPN or privileged access management (PAM) tool only, with session recording, as set out in the remote access agreement (DEP-05) | | | |
| G2 | Named accounts | One account per named Intertec engineer, with MFA; no shared accounts | | | |
| G3 | Test | The DEP-05 test checklist passed | | | DEP-05 §B signed |

#### H. Optional components

| # | Item | Detail | Status | Owner | Evidence |
|---|---|---|---|---|---|
| H1 | AI drafting | Choose: a cloud AI service under your own account, or an on-premises AI server (see the sizing guide, DEP-10), or no AI. *[On-premises AI needs a product change first: see DEP-10 §5.]* | | | |
| H2 | Disaster recovery | The option chosen in the DR worksheet (DEP-08), with its standby VM(s) and storage | | | |
| H3 | Second environment for training | Only if training must not use the test installation | | | |

#### I. People and process

| # | Item | Detail | Status | Owner |
|---|---|---|---|---|
| I1 | Change process | How Intertec submits changes (installation, upgrades) to your change board, and lead times (PAT-09) | | |
| I2 | Maintenance window | Your agreed window for upgrades and patching | | |
| I3 | Contacts | Infrastructure, network, security, email, identity, backup: a named person each, with a deputy | | |
| I4 | OS patching | Responsibility agreed in the matrix (PAT-11) | | |

### 3. Customer sign-off (DEP-02)

By signing, the customer confirms that every item in §2 is **Ready** or
**N/A** with a reason, and that the evidence has been sent. Items still **In
progress** are listed below with a date; Intertec may start installation
only if none of them blocks it (Intertec's delivery lead decides).

| Open item | Reason | Ready by |
|---|---|---|
| | | |
| | | |

Effects of signing:
* Installation is scheduled for: ____________ .
* If installation cannot proceed on that date because an item signed as
  Ready is not ready, the time lost may be charged as professional services
  days at the rate on the Order Form, and the plan is re-baselined.
* Changes to the infrastructure after sign-off (new server, new IP addresses,
  a different proxy) are notified to Intertec at least 5 working days ahead.

| | Customer | Intertec |
|---|---|---|
| Name | | |
| Role | Infrastructure owner | Delivery lead |
| Signature | | |
| Date | | |

---

*[Internal: Intertec checks on receipt. The delivery lead reviews the
evidence within 2 working days and replies with any gaps. Keep the signed
copy in the project folder (IMP-01, phase 1 "Initiate").]*
