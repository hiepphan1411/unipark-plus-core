#!/bin/bash
# Backup PostgreSQL hằng đêm (cron trong /etc/cron.d/unipark-backup, chạy bằng user postgres).
# Giữ 14 bản ngày + 8 bản tuần (bản Chủ nhật). Đặt BACKUP_S3_URI trong /etc/unipark/backup.env
# (vd s3://unipark-backup/postgres) và gắn IAM role cho EC2 thì tự đẩy thêm một bản lên S3.

set -euo pipefail
umask 077

DB_NAME=${DB_NAME:-unipark_core}
ROOT=/var/backups/unipark/postgres
KEEP_DAILY=14
KEEP_WEEKLY=8
[ -f /etc/unipark/backup.env ] && . /etc/unipark/backup.env

stamp=$(date -u +%Y%m%d-%H%M%S)
file="$ROOT/daily/$DB_NAME-$stamp.dump"
tmp="$file.partial"

pg_dump -Fc -Z 6 --no-owner --no-privileges -d "$DB_NAME" -f "$tmp"
pg_restore --list "$tmp" >/dev/null
mv "$tmp" "$file"
sha256sum "$file" | awk '{print $1}' > "$file.sha256"

if [ "$(date -u +%u)" = 7 ]; then
  cp "$file" "$ROOT/weekly/"
  cp "$file.sha256" "$ROOT/weekly/"
fi

prune() {
  find "$1" -maxdepth 1 -name '*.dump' -printf '%T@ %p\n' | sort -rn | tail -n +"$(($2 + 1))" |
    while read -r _ old; do
      rm -f "$old" "$old.sha256"
    done
}
prune "$ROOT/daily" "$KEEP_DAILY"
prune "$ROOT/weekly" "$KEEP_WEEKLY"

if [ -n "${BACKUP_S3_URI:-}" ] && command -v aws >/dev/null; then
  aws s3 cp "$file" "$BACKUP_S3_URI/" --only-show-errors
  aws s3 cp "$file.sha256" "$BACKUP_S3_URI/" --only-show-errors
fi

echo "$(date -u +%FT%TZ) OK $file $(du -h "$file" | cut -f1)"
