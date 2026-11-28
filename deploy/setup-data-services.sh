#!/bin/bash
# Cài PostgreSQL 17 + Redis chạy ngay trên EC2, chỉ nghe localhost.
# Chạy lại nhiều lần vẫn an toàn: mật khẩu đã sinh thì giữ nguyên.
# Mật khẩu nằm ở /etc/unipark/local.env, remote-deploy.sh ghép file này đè lên .env của bản build.

set -euo pipefail

PG_VERSION=17
DB_NAME=unipark_core
DB_USER=unipark
LOCAL_ENV=/etc/unipark/local.env
BACKUP_DIR=/var/backups/unipark

sudo mkdir -p /etc/unipark
sudo chmod 750 /etc/unipark
sudo chown root:ubuntu /etc/unipark

if ! command -v psql >/dev/null || ! dpkg -s "postgresql-$PG_VERSION" >/dev/null 2>&1; then
  echo "=== Cài PostgreSQL $PG_VERSION ==="
  sudo apt-get update -qq
  sudo apt-get install -y -qq postgresql-common ca-certificates
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  sudo apt-get install -y -qq "postgresql-$PG_VERSION"
fi

PG_CONF_DIR=/etc/postgresql/$PG_VERSION/main
sudo tee "$PG_CONF_DIR/conf.d/unipark.conf" >/dev/null <<'EOF'
listen_addresses = 'localhost'
max_connections = 40
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 4MB
maintenance_work_mem = 32MB
wal_level = replica
wal_compression = on
max_wal_size = 512MB
checkpoint_timeout = 15min
password_encryption = scram-sha-256
log_min_duration_statement = 1000
log_line_prefix = '%m [%p] %u@%d '
timezone = 'UTC'
EOF

sudo sed -i -E 's/^(host\s+all\s+all\s+(127\.0\.0\.1\/32|::1\/128)\s+)\S+/\1scram-sha-256/' "$PG_CONF_DIR/pg_hba.conf"
sudo systemctl enable --quiet "postgresql@$PG_VERSION-main"
sudo systemctl restart "postgresql@$PG_VERSION-main"

if ! sudo test -f "$LOCAL_ENV"; then
  PG_PASS=$(openssl rand -hex 24)
  REDIS_PASS=$(openssl rand -hex 24)
  sudo tee "$LOCAL_ENV" >/dev/null <<EOF
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432
POSTGRES_USER=$DB_USER
POSTGRES_PASSWORD=$PG_PASS
POSTGRES_DB=$DB_NAME
POSTGRES_SSL=false
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_USER=default
REDIS_PASSWORD=$REDIS_PASS
EOF
  sudo chown root:ubuntu "$LOCAL_ENV"
  sudo chmod 640 "$LOCAL_ENV"
fi
PG_PASS=$(sudo grep -E '^POSTGRES_PASSWORD=' "$LOCAL_ENV" | cut -d= -f2-)
REDIS_PASS=$(sudo grep -E '^REDIS_PASSWORD=' "$LOCAL_ENV" | cut -d= -f2-)

echo "=== Tạo user + database ==="
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<EOF
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$PG_PASS';
  ELSE
    ALTER ROLE $DB_USER PASSWORD '$PG_PASS';
  END IF;
END \$\$;
EOF
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1; then
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
fi
# Giữ extension trong schema "extensions" như bản Supabase cũ để bản dump khôi phục được nguyên vẹn
sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$DB_NAME" <<EOF
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO $DB_USER;
GRANT ALL ON SCHEMA public TO $DB_USER;
ALTER DATABASE $DB_NAME SET search_path = "\$user", public, extensions;
EOF
sudo -u postgres psql -q -d "$DB_NAME" -c "REVOKE ALL ON DATABASE $DB_NAME FROM PUBLIC;"

if ! command -v redis-server >/dev/null; then
  echo "=== Cài Redis ==="
  sudo apt-get install -y -qq redis-server
fi
sudo tee /etc/redis/unipark.conf >/dev/null <<EOF
bind 127.0.0.1 ::1
protected-mode yes
port 6379
supervised systemd
requirepass $REDIS_PASS
maxmemory 64mb
maxmemory-policy noeviction
appendonly yes
appendfsync everysec
dir /var/lib/redis
rename-command FLUSHALL ""
rename-command FLUSHDB ""
rename-command CONFIG ""
EOF
sudo chown redis:redis /etc/redis/unipark.conf
sudo chmod 640 /etc/redis/unipark.conf
if ! sudo grep -q '^include /etc/redis/unipark.conf' /etc/redis/redis.conf; then
  echo 'include /etc/redis/unipark.conf' | sudo tee -a /etc/redis/redis.conf >/dev/null
fi
sudo systemctl enable --quiet redis-server
sudo systemctl restart redis-server

echo "=== Thư mục backup ==="
sudo mkdir -p "$BACKUP_DIR/postgres/daily" "$BACKUP_DIR/postgres/weekly"
sudo chown -R postgres:postgres "$BACKUP_DIR/postgres"
sudo chmod -R 700 "$BACKUP_DIR/postgres"
sudo install -m 750 -o root -g postgres "$(dirname "$0")/backup-postgres.sh" /usr/local/bin/unipark-backup-postgres
sudo install -m 750 -o root -g postgres "$(dirname "$0")/restore-postgres.sh" /usr/local/bin/unipark-restore-postgres
echo "0 19 * * * postgres /usr/local/bin/unipark-backup-postgres >> /var/log/unipark-backup.log 2>&1" \
  | sudo tee /etc/cron.d/unipark-backup >/dev/null
sudo touch /var/log/unipark-backup.log
sudo chown postgres:postgres /var/log/unipark-backup.log

echo "=== Xong ==="
systemctl is-active "postgresql@$PG_VERSION-main" redis-server
