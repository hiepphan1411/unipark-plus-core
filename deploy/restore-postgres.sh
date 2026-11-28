#!/bin/bash
# Khôi phục PostgreSQL từ một bản backup.
#   sudo unipark-restore-postgres                 -> bản mới nhất
#   sudo unipark-restore-postgres <file.dump>     -> bản chỉ định
#   sudo unipark-restore-postgres --check         -> chỉ thử khôi phục vào DB tạm rồi xoá (kiểm tra backup)
# Trước khi ghi đè luôn tự backup DB hiện tại, dừng backend trong lúc khôi phục rồi bật lại.

set -euo pipefail

DB_NAME=${DB_NAME:-unipark_core}
DB_OWNER=${DB_OWNER:-unipark}
ROOT=/var/backups/unipark/postgres
APP_NAME=unipark-plus-core

check_only=0
if [ "${1:-}" = "--check" ]; then
  check_only=1
  shift
fi
file=${1:-$(find "$ROOT/daily" "$ROOT/weekly" -maxdepth 1 -name '*.dump' -printf '%T@ %p\n' | sort -rn | head -1 | cut -d' ' -f2-)}
[ -f "$file" ] || { echo "Không tìm thấy bản backup"; exit 1; }

if [ -f "$file.sha256" ] && [ "$(sha256sum "$file" | awk '{print $1}')" != "$(cat "$file.sha256")" ]; then
  echo "Sai checksum: $file"
  exit 1
fi

as_pg() { sudo -u postgres "$@"; }

if [ "$check_only" = 1 ]; then
  target="${DB_NAME}_restore_check"
  as_pg dropdb --if-exists "$target"
  as_pg createdb -O "$DB_OWNER" "$target"
  as_pg pg_restore --no-owner --role="$DB_OWNER" -d "$target" "$file"
  as_pg psql -d "$target" -tAc "SELECT count(*) || ' bảng, migration cuối: ' || (SELECT name FROM migrations ORDER BY id DESC LIMIT 1) FROM information_schema.tables WHERE table_schema='public'"
  as_pg dropdb "$target"
  echo "Bản backup dùng được: $file"
  exit 0
fi

echo "Khôi phục $DB_NAME từ $file"
as_pg /usr/local/bin/unipark-backup-postgres
sudo -u ubuntu pm2 stop "$APP_NAME" >/dev/null 2>&1 || true
as_pg psql -q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$DB_NAME' AND pid <> pg_backend_pid();"
as_pg dropdb "$DB_NAME"
as_pg createdb -O "$DB_OWNER" "$DB_NAME"
as_pg pg_restore --no-owner --role="$DB_OWNER" -d "$DB_NAME" "$file"
sudo -u ubuntu pm2 start "$APP_NAME" >/dev/null 2>&1 || true
echo "Đã khôi phục xong"
