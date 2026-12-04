# SIEM export of security events

Readiness **SEC-16**. The platform can send its security events to a SIEM by
syslog, as **RFC 5424** (syslog with structured data) or **CEF** (ArcSight
Common Event Format). It is **off by default** and is turned on per
installation; each tenant (customer) can also have its own SIEM, which then
receives that tenant's events only.

Code: `backend/src/platform/siem/`. Tests: `backend/test/siem.test.ts`.

## What is sent

Every entry of the sign-in audit log, at the moment it is written: sign-ins and access (category `authentication`) and the public API and integrations (category `integration`). The same
entries are kept in the platform's database (Admin → sign-in log) whether or
not the export is on.

| Event (`MSGID` / CEF signature) | Meaning | Syslog severity | CEF severity | Outcome |
|---|---|---|---|---|
| `sign_in` | signed in (password or single sign-on) | info (6) | 3 | success |
| `sign_in_refused` | sign-in refused (wrong password, disabled account, not allowed here) | warning (4) | 6 | failure |
| `mfa_failed` | wrong authenticator or recovery code | warning (4) | 6 | failure |
| `mfa_enrolled` | an authenticator was enrolled | notice (5) | 5 | success |
| `recovery_code_used` | a recovery code was used instead of the authenticator | notice (5) | 5 | success |
| `recovery_codes_renewed` | new recovery codes were made | notice (5) | 5 | success |
| `mfa_reset` | an administrator reset someone's second factor | notice (5) | 5 | success |
| `break_glass_sign_in` | an emergency (break-glass) account signed in | alert (1) | 9 | success |
| `break_glass_refused` | an emergency account's sign-in was refused | alert (1) | 9 | failure |
| `break_glass_request` | each request an emergency account made (method, path, status) | warning (4) | 6 | success |
| `api_client_changed` | an API client was added, changed or revoked (category `integration`) | notice (5) | 5 | success |
| `api_token_issued` | an API client got a token | info (6) | 3 | success |
| `api_token_refused` | an API token request or token was refused | warning (4) | 6 | failure |
| `api_request` | a write through the public API | info (6) | 3 | success |
| `webhook_changed` | a webhook was added, changed or removed | notice (5) | 5 | success |
| `teams_linked` | a Microsoft Teams link was made | notice (5) | 5 | success |

Each event carries: the time (UTC, milliseconds), the account (login or
email), the account id when known, the method (`password`, `sso`,
`break-glass`, `admin`), the client address, a short detail (a reason or a
request line; never a password, token or record content), and the tenant
the request was for.

## The formats

**RFC 5424**, facility `authpriv` (10) by default:

```
<84>1 2026-12-04T09:30:15.123Z desk-prod-1 Arcus 4242 sign_in_refused [security@32473 category="authentication" outcome="failure" user="j.smith" userId="17" method="password" src="203.0.113.9" tenant="acme" detail="wrong password"] Sign-in refused: wrong password
```

The structured-data id is `security@<PEN>`. Until a private enterprise number
is registered with IANA, it is 32473 (the number RFC 5612 reserves for
documentation); set `SIEM_ENTERPRISE_ID` once one exists.

**CEF**, after an RFC 5424 header (the form Sentinel, Splunk and QRadar all
accept):

```
<84>1 2026-12-04T09:30:15.123Z desk-prod-1 Arcus 4242 sign_in_refused - CEF:0|Intertec|Arcus|1.4.0|sign_in_refused|Sign-in refused|6|rt=1796376615123 cat=authentication act=sign_in_refused outcome=failure suser=j.smith suid=17 src=203.0.113.9 cs1=acme cs1Label=Tenant cs2=password cs2Label=Method msg=wrong password dvchost=desk-prod-1
```

| CEF key | Holds |
|---|---|
| `rt` | event time, milliseconds since 1970 |
| `cat` / `act` | `authentication` / the event name |
| `outcome` | `success` or `failure` |
| `suser` / `suid` | the account / its id |
| `src` (IPv4) or `c6a2` (IPv6) | the client address |
| `cs1` (`Tenant`) / `cs2` (`Method`) | the tenant / the sign-in method |
| `msg` | the detail |
| `dvchost` | the sending server |

## Transport

| `SIEM_TRANSPORT` | Port (default) | Framing (default) | Delivery |
|---|---|---|---|
| `tls` (default) | 6514 | octet counting (RFC 5425) | TLS 1.2+, certificate always verified; a private CA in `SIEM_TLS_CA_FILE` |
| `tcp` | 514 | one message per line | plain text: inside a private network only |
| `udp` | 514 | one datagram per message | no delivery guarantee (the protocol's own) |

TCP and TLS: one connection, opened on the first event and reopened after a
failure (1 s, doubling to 60 s). While the collector cannot be reached,
events wait in memory (up to `SIEM_QUEUE_LIMIT`, 10,000); past that the oldest
are dropped. The first failure and the recovery are written to the BFF's log.
Events are never lost from the platform's own sign-in log, whatever the
SIEM does; a gap in the SIEM can be filled from Admin → sign-in log.

## Turning it on

### For the whole installation (the operator's SOC)

In `prod.env` (AWS: Parameter Store `prod-env`, then **Release change**):

```
SIEM_EXPORT=on
SIEM_HOST=siem-collector.example.net
SIEM_TRANSPORT=tls
SIEM_FORMAT=cef            # or rfc5424
# SIEM_PORT=6514
# SIEM_TLS_CA_FILE=/srv/siem/ca.pem     # a private CA, in the SIEM folder
```

### For one tenant (the customer's own SIEM)

Write `tenants.json` in the SIEM folder on the server (AWS:
`/opt/arcus/shared/siem/`, mounted read-only into the BFF at `/srv/siem`):

```json
{
  "tenants": {
    "acme":   { "host": "syslog.acme.example", "transport": "tls", "format": "cef", "caFile": "/srv/siem/acme-ca.pem" },
    "globex": { "host": "10.20.0.15", "port": 1514, "transport": "tcp", "format": "rfc5424" }
  }
}
```

and set `SIEM_EXPORT=on` and `SIEM_TENANTS_FILE=/srv/siem/tenants.json`. The
key is the tenant id (Admin → Tenants). A tenant's SIEM gets only events of
requests made on that tenant's site; the installation's SIEM (if set) gets
everything. The settings are read at start: restart the BFF (or deploy)
after a change. A mistake in them stops the start with a message saying what
is wrong, rather than losing events quietly.

The server must be able to reach the collector: on AWS, the instance's
security group allows all outbound traffic; the customer's firewall must
allow the server's public address (the Elastic IP) to their collector port.

### All settings

| Setting | Default | |
|---|---|---|
| `SIEM_EXPORT` | `off` | `on` to send |
| `SIEM_HOST`, `SIEM_PORT`, `SIEM_TRANSPORT`, `SIEM_FORMAT`, `SIEM_FRAMING`, `SIEM_TLS_CA_FILE` | — / by transport / `tls` / `rfc5424` / by transport / — | the installation's SIEM |
| `SIEM_TENANTS_FILE` | — | per-tenant SIEMs |
| `SIEM_FACILITY` | `10` (authpriv) | 4 auth, 13 log audit, 16–23 local0–7 |
| `SIEM_HOSTNAME` | the server's name | `HOSTNAME` field and `dvchost` |
| `SIEM_APP_NAME` | `PRODUCT_NAME` | `APP-NAME` field and the CEF product |
| `SIEM_VENDOR` | `Intertec` | the CEF vendor |
| `SIEM_ENTERPRISE_ID` | `32473` | the structured-data PEN |
| `SIEM_QUEUE_LIMIT` | `10000` | events held per destination while it is down |

## Connector notes

### Microsoft Sentinel

Sentinel takes syslog through a Linux forwarder running the **Azure Monitor
Agent** (AMA).

1. Create a Linux VM (or use an existing log forwarder) in the customer's
   network and install AMA by creating a **data collection rule** from the
   Sentinel data connector:
   - CEF: data connector **Common Event Format (CEF) via AMA**; events land in
     the `CommonSecurityLog` table.
   - RFC 5424: data connector **Syslog via AMA**; events land in `Syslog`.
   In the rule, collect facility **LOG_AUTHPRIV** (or the one set in
   `SIEM_FACILITY`) at level **LOG_INFO** and above.
2. Run Microsoft's forwarder installation script on the VM: it configures
   rsyslog to listen on 514 (TCP and UDP). For TLS, add an rsyslog `imtcp`
   input with the `gtls` driver on 6514 and the VM's certificate; otherwise use
   `SIEM_TRANSPORT=tcp` over a private link or VPN only.
3. Point `SIEM_HOST` (or the tenant entry) at the forwarder.

Queries:

```kusto
// CEF
CommonSecurityLog
| where DeviceVendor == "Intertec" and DeviceProduct == "Arcus"
| project TimeGenerated, Activity, DeviceEventClassID, SourceUserName, SourceIP, EventOutcome, Tenant = DeviceCustomString1, Message
// Repeated refusals for one account in 15 minutes
CommonSecurityLog
| where DeviceVendor == "Intertec" and DeviceEventClassID in ("sign_in_refused", "mfa_failed")
| summarize Failures = count() by SourceUserName, bin(TimeGenerated, 15m)
| where Failures >= 5
// RFC 5424
Syslog
| where ProcessName == "Arcus" and Facility == "authpriv"
| project TimeGenerated, SyslogMessage, HostName
```

### Splunk

Either a network input on a heavy forwarder, or **Splunk Connect for Syslog**
(SC4S), which handles RFC 5424 and CEF framing for you (recommended).

Without SC4S, `inputs.conf` on a heavy forwarder:

```ini
# TLS, octet-counted (SIEM_TRANSPORT=tls, the default framing)
[tcp-ssl:6514]
sourcetype = arcus:security
index = security

[SSL]
serverCert = $SPLUNK_HOME/etc/auth/arcus/server.pem
requireClientCert = false
```

Splunk's TCP inputs expect one event per line: with a plain `[tcp://514]`
input, set `SIEM_FRAMING=newline`. For CEF, install the **Splunk Add-on for
CEF** (or extract with `KV_MODE`); for RFC 5424, a `props.conf` stanza for
`arcus:security` with `TIME_PREFIX = ^<\d+>1\s` and
`TIME_FORMAT = %Y-%m-%dT%H:%M:%S.%3N%Z`, and a `REPORT` extracting the
`key="value"` pairs inside `[security@...]`.

```spl
index=security sourcetype=arcus:security "sign_in_refused" OR "mfa_failed"
| stats count by suser, src | where count >= 5
```

### IBM QRadar

1. **Admin → Log Sources → Add**: protocol **TLS Syslog** (port 6514, upload
   the listener certificate) or **Syslog** (514).
2. Log source type:
   - CEF: **Universal CEF** (QRadar's CEF DSM). Map `act` to the event name;
     QRadar reads `suser`, `src`, `outcome` and `rt` itself.
   - RFC 5424: **Universal DSM**, with custom event properties extracting
     `user="([^"]*)"`, `src="([^"]*)"`, `tenant="([^"]*)"` and the MSGID as the
     event id.
3. Log source identifier: `SIEM_HOSTNAME` (the server's name by default).

```sql
SELECT username, sourceip, QIDNAME(qid), COUNT(*) FROM events
WHERE LOGSOURCETYPENAME(devicetype) = 'Universal CEF' AND "Event Name" IN ('sign_in_refused', 'mfa_failed')
GROUP BY username, sourceip LAST 1 HOURS
```

## Checking it

Without a SIEM, a listener shows exactly what is sent:

```powershell
# on a machine the server can reach (TCP; for TLS use: openssl s_server -accept 6514 -cert c.pem -key k.pem)
ncat -lk 514
```

Then set `SIEM_EXPORT=on`, `SIEM_TRANSPORT=tcp`, `SIEM_HOST=<that machine>`,
restart, and sign in once: one `sign_in` line arrives.

## Not covered (yet)

- Events other than sign-in and break-glass activity (record changes are in
  each record's history, not exported).
- Delivery receipts: syslog has none. RELP is not offered.
- Per-tenant settings are edited in the file on the server, not in Admin.
