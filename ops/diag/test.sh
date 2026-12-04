#!/usr/bin/env bash
# Tests for the masking filter and the diagnostic bundle, with docker and curl
# replaced by stubs (no containers needed). CI runs it; locally: bash test.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail=0
has() { # name fixed-text actual
    if grep -Fq -- "$2" <<<"$3"; then echo "ok   $1"; else echo "FAIL $1: expected '$2' in:"; printf '     %s\n' "$3"; fail=1; fi
}
lacks() { # name fixed-text actual
    if grep -Fq -- "$2" <<<"$3"; then echo "FAIL $1: '$2' must not appear in:"; printf '     %s\n' "$3"; fail=1; else echo "ok   $1"; fi
}
mask() { bash "$HERE/arcus-mask.sh" <<<"$1"; }
# A JWT-shaped test value, put together at run time so secret scanners do not flag the file.
JWT=$(printf '%s.%s.%s' "eyJhbGciOiJIUzI1NiJ9" "eyJzdWIiOiIxIn0" "c2lnbmF0dXJl")

# --- arcus-mask: secrets
out=$(mask 'ITOP_PASSWORD=Sup3rS3cret!')
has "env password masked" 'ITOP_PASSWORD=<masked>' "$out"
out=$(mask 'export SESSION_SECRET=abc123')
has "exported secret masked" 'SESSION_SECRET=<masked>' "$out"
out=$(mask '      MYSQL_ROOT_PASSWORD: hunter2')
has "YAML password masked" 'MYSQL_ROOT_PASSWORD: <masked>' "$out"
out=$(mask '{"apiKey":"sk-123","nested":{"clientSecret":"x\"y"},"count":3}')
has "JSON keys masked" '{"apiKey":"<masked>","nested":{"clientSecret":"<masked>"},"count":3}' "$out"
out=$(mask '"Env": ["AWS_BEARER_TOKEN_BEDROCK=abc", "PORT=4000"]')
has "env list masked, harmless kept" '"AWS_BEARER_TOKEN_BEDROCK=<masked>", "PORT=4000"' "$out"
out=$(mask '{"headers":{"authorization":"Basic dXNlcjpwYXNz","cookie":"intertec_sid=abc"}}')
has "authorization header" '"authorization":"<masked>"' "$out"
has "cookie header" '"cookie":"<masked>"' "$out"
out=$(mask 'Set-Cookie: intertec_sid=abc; HttpOnly')
has "set-cookie line" 'Set-Cookie: <masked>' "$out"
out=$(mask "token $JWT end")
has "JWT" 'token <jwt> end' "$out"
out=$(mask '-----BEGIN PRIVATE KEY----- MIIEv')
has "private key" '<masked private key>' "$out"
out=$(mask 'mail failed, password=hunter2 url?token=abc&page=2')
has "inline secret in a log line" 'password=<masked> url?token=<masked>&page=2' "$out"
out=$(mask 'LOG_LEVEL=info')
has "harmless setting kept" 'LOG_LEVEL=info' "$out"

# --- arcus-mask: personal data
out=$(mask '{"audit":true,"login":"j.smith","email":"ana@example.com","name":"Ana Lopez","event":"sign_in"}')
has "JSON login, email, name" '"login":"<masked>","email":"<masked>","name":"<masked>","event":"sign_in"' "$out"
out=$(mask 'mail from ana.lopez+desk@sub.example.co.uk bounced')
has "email in text" 'mail from <email> bounced' "$out"
out=$(mask '[security@32473 user="ana" src="203.0.113.9"] Signed in')
has "syslog user field" 'user="<masked>"' "$out"
has "address keeps two numbers" 'src="203.0.x.x"' "$out"
lacks "security SD-ID untouched by the email rule" '<email>' "$out"
out=$(mask '1.2.3.4 5.6.7.8,9.9.9.9 at 12:30:15 v1.2.3')
has "neighbouring IPv4 addresses" '1.2.x.x 5.6.x.x,9.9.x.x at 12:30:15 v1.2.3' "$out"
out=$(mask 'from 2001:db8:85a3::8a2e:370:7334 and fe80::1 and 2001:0db8:0000:0000:0000:ff00:0042:8329 at 10:00:05')
has "IPv6, times untouched" 'from <ipv6> and <ipv6> and <ipv6> at 10:00:05' "$out"
out=$(mask 'call +971 50 123 4567 about UserRequest::42 ref R-000123 on 2026-12-04')
has "phone, record keys and dates untouched" 'call <phone> about UserRequest::42 ref R-000123 on 2026-12-04' "$out"

# --- arcus-diag, with stubs
mkdir -p "$T/bin" "$T/root/state" "$T/root/backups/20261203T020000Z" "$T/root/shared"
echo 'v20261203-1' > "$T/root/state/app_tag"
printf "WEB_PORT='8099'\n" > "$T/root/shared/prod.env"
cat > "$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  version) echo "client 27.0 / server 27.0" ;;
  compose) echo "Docker Compose version v2.29" ;;
  stats) echo "NAME CPU MEM"; echo "arcus-bff-1 1.0% 200MiB" ;;
  ps)
    case "$*" in
      *-a\ -q*) echo "cbff"; echo "citop"; echo "cdb" ;;
      *service=bff*) echo cbff ;;
      *service=itop*) echo citop ;;
      *service=db*) echo cdb ;;
      *) echo "SERVICE IMAGE STATUS"; echo "bff arcus-bff:v1 Up 2 hours (healthy)" ;;
    esac ;;
  inspect)
    id=${*: -1}
    case "$*" in
      *com.docker.compose.service*) case "$id" in cbff) echo bff ;; citop) echo itop ;; cdb) echo db ;; esac ;;
      *Config.Env*) printf 'ITOP_PASSWORD=Sup3rS3cret!\nSESSION_SECRET=s3ss10n\nLOG_LEVEL=info\nTENANCY=on\nSMTP_HOST=mail.example.com\n' ;;
      *'{{if .State.Health}}x'*) echo x ;;
      *State.Health.Log*) echo "  2026-12-04T09:00:00Z exit 0: ok" ;;
      *) echo "image: arcus-$id:v1"; echo "state: running" ;;
    esac ;;
  logs)
    echo '2026-12-04T09:30:15Z {"level":40,"audit":true,"event":"sign_in_refused","login":"j.smith","address":"203.0.113.9"}'
    echo '2026-12-04T09:31:00Z mail to ana@example.com failed, password=hunter2'
    printf '2026-12-04T09:32:00Z Authorization: Bearer %s.%s.%s\n' "eyJhbGciOiJIUzI1NiJ9" "eyJzdWIiOiIxIn0" "c2ln" ;;
  exec)
    case "$*" in
      *health/upstream*) echo '{"status":"ok","latencyMs":42}' ;;
      *health/slo*) echo '{"minutes":60,"requests":1200,"errors5xx":1}' ;;
      *health*) echo '{"status":"ok"}' ;;
      *error.log*) echo "[2026-12-04] Error: login failed for user bob@example.org from 10.1.2.3" ;;
      *mysql*) echo "Threads_connected 12" ;;
    esac ;;
esac
STUB
cat > "$T/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "$*" > "$CURL_ARGS"
echo "200 in 0.010s"
STUB
chmod +x "$T/bin/docker" "$T/bin/curl"

path=$(PATH="$T/bin:$PATH" CURL_ARGS="$T/curl.args" ARCUS_ROOT="$T/root" bash "$HERE/arcus-diag.sh" --out "$T/out" --since 2h --lines 100 2>"$T/err")
has "prints the bundle path" "$T/out/arcus-diag-" "$path"
if [ -f "$path" ]; then echo "ok   bundle written"; else echo "FAIL no bundle at $path"; fail=1; fi
mkdir -p "$T/x" && tar -xzf "$path" -C "$T/x"
all=$(cat "$T"/x/*/*.txt "$T"/x/*/*/*)
list=$(cd "$T"/x/* && find . -type f | sort)
for f in MANIFEST.txt system.txt containers.txt health.txt database.txt deploy.txt engine-error-log.txt logs/bff.log logs/itop.log logs/db.log containers/bff.txt; do
    has "bundle holds $f" "./$f" "$list"
done
for secret in 'Sup3rS3cret!' 's3ss10n' 'hunter2' 'j.smith' 'ana@example.com' 'bob@example.org' '203.0.113.9' '10.1.2.3' 'eyJhbGciOiJIUzI1NiJ9' 'mail.example.com'; do
    lacks "no '$secret' anywhere in the bundle" "$secret" "$all"
done
has "harmless settings shown" 'LOG_LEVEL=info' "$all"
has "other settings named only" 'SMTP_HOST=<set>' "$all"
has "secret settings masked" 'ITOP_PASSWORD=<masked>' "$all"
has "health from inside the BFF" '"latencyMs":42' "$all"
has "masked address kept for diagnosis" '203.0.x.x' "$all"
has "release recorded" 'v20261203-1' "$all"
has "backups listed by name" '20261203T020000Z' "$all"
has "web port from prod.env" '127.0.0.1:8099/healthz' "$(cat "$T/curl.args")"
lacks "masking check finds nothing left" 'WARNING' "$(cat "$T"/x/*/MANIFEST.txt)"

[ $fail = 0 ] && echo "all diagnostic bundle tests passed"
exit $fail
