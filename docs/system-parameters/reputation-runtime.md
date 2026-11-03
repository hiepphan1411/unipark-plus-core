# Tham số uy tín

Branch `refactor/reputation-system-parameters` nối tiếp branch thanh toán. Merge thanh toán trước, sau đó uy tín; không đổi nguồn `reputation.initialPoints` và `reputation.warningThreshold` trong `system_settings`.

| Tag | Mặc định | Ý nghĩa |
|---|---:|---|
| REPUTATION_PENALTY_RULES | Mảng bên dưới | Điểm trừ theo 4 loại sự kiện |
| REPUTATION_CLEAN_CHECKIN_POINTS | 1 | Điểm thưởng cho sự kiện gửi xe đúng quy định |
| REPUTATION_EXCELLENT_THRESHOLD | 90 | Từ mốc này: Xuất sắc |
| REPUTATION_GOOD_THRESHOLD | 70 | Từ mốc này đến dưới Xuất sắc: Tốt |
| REPUTATION_IMPROVEMENT_THRESHOLD | 50 | Từ mốc này đến dưới Tốt: Cần cải thiện; thấp hơn: Cảnh báo |
| REPUTATION_SUMMARY_WINDOW_DAYS | 30 ngày | Thống kê vi phạm trong tổng quan uy tín |
| ADMIN_VIOLATION_WINDOW_DAYS | 30 ngày | Cửa sổ đếm vi phạm tại chi tiết người dùng của quản trị |

## Cách nhập mảng điểm trừ

Giữ kiểu `string`, bật `isMulti=true` để đánh dấu nhiều giá trị. Trường `value` lưu **một mảng JSON đầy đủ**; không phải mảng PostgreSQL, không nhập dấu ba chấm hay danh sách số không có tên sự kiện.

```json
[
  {"eventType":"VIOLATION_MINOR","points":-3},
  {"eventType":"VIOLATION_MODERATE","points":-7},
  {"eventType":"VIOLATION_SEVERE","points":-15},
  {"eventType":"FRAUD_SUSPECTED","points":-20}
]
```

Lần lượt là vi phạm nhẹ, trung bình, nghiêm trọng và nghi vấn gian lận. Phải đủ bốn loại, không trùng, mỗi mục đúng hai trường. `points` là số nguyên âm hoặc 0. API từ chối JSON sai, thiếu/trùng loại, loại không hỗ trợ, số thập phân hoặc điểm dương trước khi lưu.

Các ngưỡng nhãn phải thỏa `Xuất sắc > Tốt > Cần cải thiện >= 0`. Nhãn tổng quan uy tín và phân bố điểm trên dashboard đọc cùng nguồn, bao gồm đúng mốc điểm. Điểm sàn 0 và các enum/quy trình khiếu nại không đổi.

## Lịch sử và tương thích

- Điểm mới chỉ áp dụng sự kiện mới; không UPDATE/DELETE sổ uy tín cũ. Khiếu nại tiếp tục hoàn đúng số điểm thực tế đã bị trừ của sự kiện gốc, không tra mức phạt hiện tại để hoàn.
- Snapshot chính sách dùng cùng EntityManager khi đang giữ khóa người dùng. Cache/validation/fallback giữ cơ chế chung của branch thanh toán.
- `stats.violations30d` được giữ tên để không phá client hiện tại, nhưng số đếm dùng cửa sổ cấu hình. Trường bổ sung `stats.violationsWindowDays` cho biết số ngày thực tế. Client có nhãn “30 ngày” viết cứng cần dùng trường này trong đợt cập nhật giao diện riêng.
- Không hợp nhất hai cửa sổ thống kê chỉ vì mặc định đều 30 ngày.

## Seed và kiểm tra

```powershell
npm run seed:parameters:reputation
npm run check:parameter-scripts
npm run build
npm test -- --runInBand
```

Seed chỉ chèn bảy tag còn thiếu trong transaction, mô tả bằng tiếng Việt; không đổi dữ liệu cấu hình đã có hoặc lịch sử uy tín. Migration data-only `1770000000031` dành cho môi trường mới. `down()` giữ giá trị quản trị đã chỉnh khi revert code.

Trước commit: build và type-check CLI đạt; **47 suite / 499 test** đạt. Test bao phủ JSON sai/trùng/thiếu, ngưỡng sai thứ tự và đúng biên, đổi điểm mà không đổi lịch sử, hoàn khiếu nại theo điểm cũ, đồng bộ biểu đồ và SQL cửa sổ thống kê. Seed được chạy hai lần trên bảng TEMP PostgreSQL, giữ giá trị chỉnh, đọc runtime thật và rollback xác nhận public không đổi bởi phép thử.
