#!/bin/sh
# usage (as root, from the uploaded relay folder): sh deploy/install.sh <hostname>
set -eu
HOST="$1"
APP=/opt/terraria-wasm-relay
CONF=/etc/terraria-wasm-relay

id twrelay >/dev/null 2>&1 || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin twrelay

mkdir -p "$APP" "$CONF"
cp ./*.mjs package.json "$APP/"
if [ -d node_modules/ws ]; then
  rm -rf "$APP/node_modules"; cp -r node_modules "$APP/"
else
  (cd "$APP" && npm install --omit=dev --no-audit --no-fund --silent)
fi
[ -f "$CONF/config.json" ] || cp config.example.json "$CONF/config.json"
chown -R root:root "$APP" "$CONF"
chmod 755 "$APP"; chmod 644 "$CONF/config.json"

# Cloudflare "Full" mode: a self-signed origin certificate is enough.
mkdir -p /etc/nginx/ssl
if [ ! -f /etc/nginx/ssl/twrelay.crt ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$HOST" \
    -keyout /etc/nginx/ssl/twrelay.key -out /etc/nginx/ssl/twrelay.crt 2>/dev/null
  chmod 600 /etc/nginx/ssl/twrelay.key
fi

{
  for ip in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do
    echo "allow $ip;"
  done
} > /etc/nginx/twrelay-cloudflare-allow.conf.new
[ -s /etc/nginx/twrelay-cloudflare-allow.conf.new ] && mv /etc/nginx/twrelay-cloudflare-allow.conf.new /etc/nginx/twrelay-cloudflare-allow.conf

sed "s/__HOST__/$HOST/" deploy/nginx-site.conf > /etc/nginx/sites-available/terraria-wasm-relay
ln -sf /etc/nginx/sites-available/terraria-wasm-relay /etc/nginx/sites-enabled/terraria-wasm-relay

cp deploy/terraria-wasm-relay.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now terraria-wasm-relay
systemctl restart terraria-wasm-relay

nginx -t
systemctl reload nginx
sleep 1
curl -fsS http://127.0.0.1:8800/api/health && echo " relay ok"
