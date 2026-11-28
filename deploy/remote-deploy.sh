#!/bin/bash
# Chạy trên EC2 sau khi GitHub Actions đã copy bundle lên /tmp/unipark-release.tgz.
# Bundle gồm: dist/, package*.json, ecosystem.config.js, deploy/, .env, firebase-service-account.json

set -euo pipefail

APP_DIR=/home/ubuntu/unipark-plus-core
BUNDLE=${1:-/tmp/unipark-release.tgz}
APP_NAME=unipark-plus-core

mkdir -p "$APP_DIR"
cd "$APP_DIR"

echo "=== Giải nén bản build ==="
# Xoá dist cũ để không sót file JS của module đã bị xoá khỏi source
rm -rf dist deploy
tar -xzf "$BUNDLE" -C "$APP_DIR"
rm -f "$BUNDLE"
chmod 600 .env firebase-service-account.json 2>/dev/null || true

# Mật khẩu Postgres/Redis tự host chỉ nằm trên máy (setup-data-services.sh sinh ra), không lưu trên GitHub
LOCAL_ENV=/etc/unipark/local.env
if [ -r "$LOCAL_ENV" ]; then
  KEYS=$(cut -d= -f1 "$LOCAL_ENV" | grep -v '^\s*$' | paste -sd'|')
  grep -vE "^($KEYS)=" .env > .env.tmp || true
  cat "$LOCAL_ENV" >> .env.tmp
  mv .env.tmp .env
  chmod 600 .env
fi

echo "=== Cài dependencies ==="
# Chỉ npm ci khi package-lock đổi - tiết kiệm vài phút và RAM trên instance nhỏ
if [ ! -d node_modules ] || ! cmp -s package-lock.json .deployed-package-lock.json; then
  npm ci --omit=dev --no-audit --no-fund
  cp package-lock.json .deployed-package-lock.json
else
  echo "package-lock.json không đổi, bỏ qua npm ci"
fi

echo "=== Mosquitto ==="
MQTT_URL=$(grep -E '^MQTT_BROKER_URL=' .env | cut -d= -f2- | tr -d '\r')
MQTT_USER=$(printf '%s' "$MQTT_URL" | sed -nE 's#^mqtts?://([^:@/]+):([^@/]+)@.*#\1#p')
MQTT_PASS=$(printf '%s' "$MQTT_URL" | sed -nE 's#^mqtts?://([^:@/]+):([^@/]+)@.*#\2#p')
RESTART_MOSQUITTO=0
if [ -n "$MQTT_USER" ] && [ -n "$MQTT_PASS" ]; then
  # Lưu hash để biết mật khẩu trong .env có đổi không, tránh restart broker (rớt kết nối ESP32) mỗi lần deploy
  PASS_HASH=$(printf '%s:%s' "$MQTT_USER" "$MQTT_PASS" | sha256sum | cut -d' ' -f1)
  if [ ! -f /etc/mosquitto/passwd ] || [ "$(sudo cat /etc/mosquitto/.unipark-pass.sha 2>/dev/null)" != "$PASS_HASH" ]; then
    sudo rm -f /etc/mosquitto/passwd
    sudo mosquitto_passwd -c -b /etc/mosquitto/passwd "$MQTT_USER" "$MQTT_PASS"
    sudo chown root:mosquitto /etc/mosquitto/passwd
    sudo chmod 640 /etc/mosquitto/passwd
    echo "$PASS_HASH" | sudo tee /etc/mosquitto/.unipark-pass.sha >/dev/null
    RESTART_MOSQUITTO=1
  fi
else
  echo "CẢNH BÁO: MQTT_BROKER_URL không có user:pass - broker yêu cầu đăng nhập nên app sẽ không kết nối được"
fi
if ! sudo cmp -s deploy/mosquitto.conf /etc/mosquitto/conf.d/unipark.conf; then
  sudo cp deploy/mosquitto.conf /etc/mosquitto/conf.d/unipark.conf
  RESTART_MOSQUITTO=1
fi
if [ "$RESTART_MOSQUITTO" = 1 ] || ! systemctl is-active --quiet mosquitto; then
  sudo systemctl restart mosquitto
fi

echo "=== Caddy ==="
if ! sudo cmp -s deploy/Caddyfile /etc/caddy/Caddyfile; then
  sudo caddy validate --adapter caddyfile --config deploy/Caddyfile
  sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
  # validate chạy bằng root sẽ tạo file log thuộc root -> service (user caddy) không mở được
  sudo chown -R caddy:caddy /var/log/caddy
  sudo systemctl reload caddy || sudo systemctl restart caddy
fi
sudo chown -R caddy:caddy /var/log/caddy
systemctl is-active --quiet caddy || sudo systemctl restart caddy
sleep 2
if ! systemctl is-active --quiet caddy; then
  sudo journalctl -u caddy --no-pager -n 20
  exit 1
fi

echo "=== PM2 ==="
if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  pm2 reload ecosystem.config.js --env production --update-env
else
  pm2 start ecosystem.config.js --env production
fi
pm2 save

echo "=== Health check ==="
BODY=""
for _ in $(seq 1 40); do
  BODY=$(curl -s -m 5 http://localhost:3000/health || true)
  if printf '%s' "$BODY" | grep -q '"status":"ok"'; then
    echo "Health OK: $BODY"
    exit 0
  fi
  sleep 3
done
echo "Health check thất bại. Phản hồi cuối: $BODY"
pm2 logs "$APP_NAME" --nostream --lines 80 || true
exit 1
