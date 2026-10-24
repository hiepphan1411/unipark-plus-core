#!/bin/bash
# Setup EC2 (Ubuntu 22.04) lần đầu - chạy tay 1 lần, chạy lại nhiều lần cũng không sao.
#   DUCKDNS_TOKEN=<token> bash setup-ec2.sh
# Mật khẩu MQTT không cần truyền ở đây: remote-deploy.sh tự tạo từ MQTT_BROKER_URL trong .env.

set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
# needrestart của Ubuntu 22.04 hỏi tương tác sau mỗi lần apt install -> tự động chọn restart
export NEEDRESTART_MODE=a

DUCKDNS_DOMAIN="${DUCKDNS_DOMAIN:-unipark-plus}"
APP_DIR=/home/ubuntu/unipark-plus-core

echo "=== Cập nhật hệ thống ==="
sudo -E apt-get update -y
sudo -E apt-get upgrade -y

echo "=== Swap 2GB ==="
# Instance free tier chỉ 1-2GB RAM, npm ci + Node dễ bị OOM kill nếu không có swap
if ! swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "=== Node.js 24 LTS ==="
if ! node -v 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo -E apt-get install -y nodejs
fi
node -v

echo "=== PM2 ==="
command -v pm2 >/dev/null || sudo npm install -g pm2
# Đăng ký PM2 vào systemd để app tự chạy lại khi EC2 reboot
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u ubuntu --hp /home/ubuntu
pm2 install pm2-logrotate >/dev/null 2>&1 || true

echo "=== Caddy ==="
if ! command -v caddy >/dev/null; then
  sudo -E apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo -E apt-get update -y
  sudo -E apt-get install -y caddy
fi
sudo mkdir -p /var/log/caddy
sudo chown caddy:caddy /var/log/caddy
sudo systemctl enable caddy

echo "=== Mosquitto ==="
sudo -E apt-get install -y mosquitto mosquitto-clients
sudo systemctl enable mosquitto

echo "=== DuckDNS tự cập nhật IP ==="
# Không dùng Elastic IP nên mỗi lần stop/start EC2 IP public sẽ đổi - cron này cập nhật lại
# domain lúc boot và mỗi 5 phút.
if [ -n "${DUCKDNS_TOKEN:-}" ]; then
  mkdir -p /home/ubuntu/duckdns
  cat > /home/ubuntu/duckdns/duck.sh <<EOF
#!/bin/bash
curl -fsS -m 20 "https://www.duckdns.org/update?domains=${DUCKDNS_DOMAIN}&token=${DUCKDNS_TOKEN}&ip=" -o /home/ubuntu/duckdns/duck.log
EOF
  chmod 700 /home/ubuntu/duckdns/duck.sh
  ( crontab -l 2>/dev/null | grep -v 'duckdns/duck.sh' || true
    echo '*/5 * * * * /home/ubuntu/duckdns/duck.sh >/dev/null 2>&1'
    echo '@reboot sleep 30 && /home/ubuntu/duckdns/duck.sh >/dev/null 2>&1'
  ) | crontab -
  /home/ubuntu/duckdns/duck.sh && echo "DuckDNS: $(cat /home/ubuntu/duckdns/duck.log)"
else
  echo "Bỏ qua DuckDNS (chưa truyền DUCKDNS_TOKEN)"
fi

echo "=== Thư mục app ==="
mkdir -p "$APP_DIR"

echo "=== Xong! EC2 sẵn sàng cho deploy ==="
