# Upload checks and malware scanning (SEC-13)

Every attachment, from the desk or the portal, goes through two checks
before it is stored.

## 1. File type

Only the extensions in `UPLOAD_ALLOWED_TYPES` are accepted (comma-separated;
empty means the built-in list: documents, spreadsheets, presentations,
images, archives, mail and media). Files whose content is a program
(Windows, Linux or macOS executables, scripts starting with `#!`) are
refused whatever their name. A refused file gets HTTP 415 and a message
the user can act on.

## 2. Malware scanning (optional)

With `UPLOAD_SCAN=clamav`, each file is streamed to a ClamAV daemon
(`clamd`, INSTREAM) before it is stored:

- clean: stored;
- infected: refused (HTTP 400, the signature name is logged);
- scanner down or too slow: refused (HTTP 502) — unless
  `UPLOAD_SCAN_ON_ERROR=allow`, which stores the file and logs a warning.

Scanning is off by default.

### Turning it on (Docker Compose)

```ini
COMPOSE_PROFILES=malware-scan
UPLOAD_SCAN=clamav
CLAMAV_HOST=clamav
CLAMAV_PORT=3310
```

The `clamav` service keeps its signatures in the `clamav-db` volume and
updates them itself (it needs outbound internet). The first start downloads
the database and takes a few minutes; give it about 2 GB of memory.

On Kubernetes or a cloud deployment, run clamd as its own service and point
`CLAMAV_HOST` / `CLAMAV_PORT` at it.

## Checks

The automated tests cover the type list, executables, a clean file, the
EICAR test file being refused, a scanner that is down, and the allow
setting, against a fake clamd. When `CLAMAV_TEST_HOST` is set the EICAR
test also runs against a real clamd.

**Owner to run:** after turning scanning on in an environment, upload the
EICAR test file (https://www.eicar.org) as an attachment and check it is
refused and logged; upload a normal PDF and check it is stored.
