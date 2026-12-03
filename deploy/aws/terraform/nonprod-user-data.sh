#!/bin/bash
# First boot of the non-production server (nonprod.tf): Docker, the AWS CLI,
# swap, one folder per stack (staging, demo), and the job that points the two
# CloudFront distributions at this server's new address after every start
# (a stopped EC2 server comes back with a different public address).
# No backups: staging and demo hold seed data only, never production data.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
apt() { apt-get -o DPkg::Lock::Timeout=900 "$@"; }

apt update
apt install -y ca-certificates curl unzip jq
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" \
  > /etc/apt/sources.list.d/docker.list
apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "3" } }
JSON
systemctl enable --now docker
systemctl restart docker

curl -fsSL https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip -o /tmp/awscliv2.zip
unzip -q /tmp/awscliv2.zip -d /tmp
/tmp/aws/install --update
rm -rf /tmp/aws /tmp/awscliv2.zip

# Two stacks share 8 GB: 4 GB of swap for the peaks (iTop setup, image pulls).
if [ ! -f /swapfile ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

for stack in staging demo; do
  mkdir -p /opt/arcus-$stack/releases /opt/arcus-$stack/state /opt/arcus-$stack/shared /opt/arcus-$stack/backups
  chmod 700 /opt/arcus-$stack/shared /opt/arcus-$stack/backups
done

cat > /usr/local/bin/arcus-cdn-origin <<'SCRIPT'
#!/bin/bash
# Points this server's CloudFront distributions (their ids in the SSM
# parameter ${distributions_param}) at its current public address.
set -euo pipefail
TOKEN=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
HOST=$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-hostname)
for id in $(aws ssm get-parameter --region ${region} --name ${distributions_param} --query Parameter.Value --output text | tr ',' ' '); do
  aws cloudfront get-distribution-config --id "$id" > /tmp/cdn.json
  current=$(jq -r '.DistributionConfig.Origins.Items[0].DomainName' /tmp/cdn.json)
  if [ "$current" != "$HOST" ]; then
    jq --arg h "$HOST" '.DistributionConfig | .Origins.Items[0].DomainName = $h' /tmp/cdn.json > /tmp/cdn-new.json
    aws cloudfront update-distribution --id "$id" --if-match "$(jq -r .ETag /tmp/cdn.json)" \
      --distribution-config file:///tmp/cdn-new.json > /dev/null
    echo "arcus-cdn-origin: $id now points at $HOST (live in a few minutes)"
  fi
done
rm -f /tmp/cdn.json /tmp/cdn-new.json
SCRIPT
chmod 755 /usr/local/bin/arcus-cdn-origin

cat > /etc/systemd/system/arcus-cdn-origin.service <<'UNIT'
[Unit]
Description=Point the non-production CloudFront distributions at this server
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/arcus-cdn-origin
Restart=on-failure
RestartSec=30

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now arcus-cdn-origin.service || true

touch /opt/arcus-staging/state/bootstrap.done
