# Dữ liệu trên EC2: PostgreSQL, Redis, MQTT

Tất cả chạy ngay trên EC2, chỉ nghe `127.0.0.1` (riêng Mosquitto mở cổng 1883 cho ESP32, bắt đăng nhập).

| Dịch vụ | Phiên bản | Cấu hình |
|---|---|---|
| PostgreSQL | 17 (PGDG) | `/etc/postgresql/17/main/conf.d/unipark.conf`, DB `unipark_core`, user `unipark` |
| Redis | 6 | `/etc/redis/unipark.conf`, có mật khẩu, AOF `everysec`, `maxmemory 64mb` |
| Mosquitto | 2 | `deploy/mosquitto.conf`, mật khẩu lấy từ `MQTT_BROKER_URL` |

Mật khẩu Postgres/Redis nằm ở `/etc/unipark/local.env` (chỉ root và ubuntu đọc được).
`remote-deploy.sh` ghép file này đè lên `.env` sinh từ secret `ENV_PRODUCTION`, nên secret trên
GitHub không cần chứa thông tin DB.

## Cài lần đầu

```bash
cd ~/unipark-plus-core/deploy && ./setup-data-services.sh
```

Chạy lại nhiều lần vẫn an toàn, mật khẩu đã sinh được giữ nguyên.

## Backup

- Cron `/etc/cron.d/unipark-backup` chạy 19:00 UTC (02:00 giờ Việt Nam): `pg_dump` dạng custom,
  kiểm tra đọc lại được, kèm file `.sha256`.
- Lưu ở `/var/backups/unipark/postgres/daily` (14 bản) và `weekly` (8 bản Chủ nhật).
- Log: `/var/log/unipark-backup.log`.
- Đẩy thêm lên S3: gắn IAM role có quyền `s3:PutObject` cho EC2, cài `awscli`, tạo
  `/etc/unipark/backup.env` với `BACKUP_S3_URI=s3://<bucket>/postgres`.

## Khôi phục

```bash
sudo unipark-restore-postgres --check          # thử khôi phục bản mới nhất vào DB tạm rồi xoá
sudo unipark-restore-postgres                  # khôi phục bản mới nhất
sudo unipark-restore-postgres <file.dump>      # khôi phục bản chỉ định
```

Lệnh khôi phục tự backup DB hiện tại trước, dừng backend trong lúc khôi phục rồi bật lại.

## Chạy migration

Không chạy tự động khi deploy. Từ máy dev, mở tunnel rồi chạy:

```bash
ssh -i ~/.ssh/unipark-key.pem -N -L 15432:127.0.0.1:5432 ubuntu@unipark-plus.duckdns.org &
NODE_ENV=production TYPEORM_SYNC=false POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=15432 \
POSTGRES_USER=unipark POSTGRES_PASSWORD=<trong local.env> POSTGRES_DB=unipark_core POSTGRES_SSL=false \
npm run migration:run
```
