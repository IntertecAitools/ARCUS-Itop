#!/usr/bin/env bash
# DPP-06, origin TLS step 2 (deploy/aws/terraform/edge-security.tf): HTTPS on
# port 443 of the server, in front of the web container on 8088, so traffic
# from CloudFront to the server is encrypted.
#   - nginx (Ubuntu package) on 443, TLS 1.2 and 1.3 only, forwarding to
#     127.0.0.1:8088. X-Forwarded-For is passed on unchanged, so the BFF's
#     TRUST_PROXY stays 2 (the web container adds this hop itself).
#   - a Let's Encrypt certificate for the server's name, proved with a DNS
#     record in Route 53 (port 80 stays closed), renewed by certbot's timer;
#     nginx reloads after each renewal.
#   - checks itself at the end: a TLS 1.2 handshake works, TLS 1.1 is refused,
#     and the app answers through 443.
# Run as root on the server (Session Manager), after step 1 has been applied:
#   sudo ORIGIN_DOMAIN=origin.servicedesk.example.com CERT_EMAIL=ops@example.com \
#        bash setup-origin-tls.sh
# Safe to run again (renews nothing that is not due; rewrites the same config).
# DRY_RUN=1 writes the nginx config to $OUT_DIR and changes nothing else (tests).
set -euo pipefail

DOMAIN=${ORIGIN_DOMAIN:?ORIGIN_DOMAIN is required (the origin_tls_domain value)}
EMAIL=${CERT_EMAIL:?CERT_EMAIL is required (expiry notices from Let\'s Encrypt)}
UPSTREAM=${UPSTREAM:-127.0.0.1:8088}
DRY_RUN=${DRY_RUN:-0}
OUT_DIR=${OUT_DIR:-/etc/nginx/sites-available}
CERT_DIR=/etc/letsencrypt/live/$DOMAIN

case $DOMAIN in
  *[!a-zA-Z0-9.-]*|.*|*..*) echo "Not a host name: $DOMAIN" >&2; exit 2 ;;
esac

write_config() {
  mkdir -p "$OUT_DIR"
  cat > "$OUT_DIR/arcus-origin-tls.conf" <<EOF
# Written by deploy/aws/server/origin-tls/setup-origin-tls.sh (DPP-06). Do not edit by hand.
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name $DOMAIN;

    ssl_certificate     $CERT_DIR/fullchain.pem;
    ssl_certificate_key $CERT_DIR/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
    ssl_prefer_server_ciphers off;
    ssl_session_cache   shared:arcus_tls:10m;
    ssl_session_timeout 1h;
    ssl_session_tickets off;

    # Attachments go up to 32 MB (the web container's own limit).
    client_max_body_size 33m;
    proxy_read_timeout   300s;

    location / {
        proxy_pass http://$UPSTREAM;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        # Passed on as CloudFront sent it: the web container appends this hop,
        # so the BFF's TRUST_PROXY=2 still finds the visitor's address.
        proxy_set_header X-Forwarded-For \$http_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Connection "";
    }
}
EOF
}

if [ "$DRY_RUN" = 1 ]; then
  write_config
  echo "dry run: wrote $OUT_DIR/arcus-origin-tls.conf"
  exit 0
fi

[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }

echo "1/5 Packages: nginx, certbot with the Route 53 plugin"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q nginx certbot python3-certbot-dns-route53 openssl curl

echo "2/5 DNS: $DOMAIN must point at this server"
my_ip=$(TOKEN=$(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60') && \
        curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)
dns_ip=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}')
if [ "$dns_ip" != "$my_ip" ]; then
  echo "$DOMAIN resolves to '${dns_ip:-nothing}', this server is $my_ip. Apply step 1 (terraform) first." >&2
  exit 1
fi

echo "3/5 Certificate (DNS challenge in Route 53)"
certbot certonly --non-interactive --agree-tos -m "$EMAIL" \
  --dns-route53 -d "$DOMAIN" --keep-until-expiring \
  --deploy-hook "systemctl reload nginx"
systemctl enable --now certbot.timer

echo "4/5 nginx on 443"
rm -f /etc/nginx/sites-enabled/default
write_config
ln -sf "$OUT_DIR/arcus-origin-tls.conf" /etc/nginx/sites-enabled/arcus-origin-tls.conf
nginx -t
systemctl enable nginx
systemctl reload nginx || systemctl restart nginx

echo "5/5 Checks"
fail=0
# handshake <-tls1_x>: 0 when the server completes a handshake with that version.
handshake() {
  local out
  out=$(openssl s_client -connect 127.0.0.1:443 -servername "$DOMAIN" "$1" </dev/null 2>/dev/null || true)
  [[ $out == *"BEGIN CERTIFICATE"* ]]
}
if handshake -tls1_2; then
  echo "ok   TLS 1.2 handshake"
else
  echo "FAIL TLS 1.2 handshake"; fail=1
fi
if handshake -tls1_1; then
  echo "FAIL TLS 1.1 was accepted"; fail=1
else
  echo "ok   TLS 1.1 refused"
fi
code=$(curl -s -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/auth/options" || true)
if [ "$code" = 200 ]; then echo "ok   app answers over HTTPS"; else echo "FAIL app answered $code over HTTPS"; fail=1; fi
expiry=$(openssl x509 -enddate -noout -in "$CERT_DIR/fullchain.pem" | cut -d= -f2)
echo "     certificate valid until $expiry (renewed automatically from 30 days before)"

if [ "$fail" = 0 ]; then
  echo "Origin TLS ready. Next: origin_tls_active = true and terraform apply (step 3)."
else
  echo "Origin TLS NOT ready: fix the failures above before step 3." >&2
  exit 1
fi
