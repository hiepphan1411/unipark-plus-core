# Tham số quản trị

Branch `refactor/admin-system-parameters` nối tiếp hai branch thanh toán và uy tín. Nhóm này chuyển các giới hạn đang xử lý trong service hoặc DTO sang đọc `system_parameters`.

| Tag | Mặc định | Ý nghĩa khi cấu hình |
|---|---:|---|
| MAX_CUSTOM_RANGE_DAYS | 366 ngày | Khoảng tùy chọn của dashboard, tính cả ngày đầu và cuối |
| MAX_REPORT_DAYS | 366 ngày | Khoảng lập báo cáo, tính cả ngày đầu và cuối |
| LOW_REPUTATION_LIMIT | 5 | Số dòng danh sách uy tín thấp, không phải ngưỡng điểm |
| RECENT_SESSIONS_LIMIT | 8 | Số phiên gần nhất trên dashboard bảo vệ |
| PENDING_REVIEWS_LIMIT | 5 | Số dòng danh sách phiên chờ kiểm tra trên dashboard bảo vệ |
| ACCOUNT_SEARCH_LIMIT | 10 | Số kết quả tìm nhanh người dùng ở quản trị |
| USER_ACCOUNT_SEARCH_LIMIT | 20 | Giới hạn mặc định của tìm tài khoản hoạt động để gán RFID |
| MAX_SHIFT_REPEAT_WEEKS | 26 tuần | Số tuần lặp thêm; 0 chỉ tạo ca gốc |
| MAX_SHIFT_QUERY_DAYS | 62 ngày | Chênh lệch ngày cuối trừ ngày đầu của truy vấn lịch trực |
| MAX_BATCH_CAPACITY | 100000 suất | Giới hạn số suất khi nhập sức chứa đợt RFID |
| RFID_NOTE_MAX_LENGTH | 300 ký tự | Ghi chú đăng ký, báo mất và lý do từ chối cấp RFID |
| MAX_SERVICE_PACKAGE_PRICE | 100000000 đồng | Giá bán tối đa khi tạo/sửa giá gói |
| MAX_SERVICE_PACKAGE_DURATION_DAYS | 366 ngày | Số ngày hiệu lực tối đa khi tạo/sửa thời hạn gói |

## Quy tắc giữ nguyên

- Khoảng báo cáo/dashboard tính số ngày bao gồm hai đầu. Lịch trực giữ phép tính **chênh lệch ngày**: giá trị 62 vẫn cho phép 63 ngày lịch. Lặp tuần giữ phép làm tròn xuống; ca gốc không tính là một tuần lặp thêm.
- Kiểm tra trùng ca, tài khoản bảo vệ và nghỉ phép không đổi. Các giới hạn của tính năng tự xếp lịch, xin nghỉ và kéo thả ca không thuộc nhóm được chuyển lần này.
- Sức chứa `null` của từng đợt vẫn là không giới hạn. Khi sửa sức chứa, vẫn từ chối hạ dưới số suất đã nhận. Lịch mở/đóng và sức chứa thật của đợt tiếp tục lưu trong bảng nghiệp vụ.
- Kiểm tra ghi chú trước khi trim, dùng cùng bộ đếm ký tự Unicode của `class-validator`. Không thay giới hạn tên đợt, mô tả đợt hoặc UID thẻ.
- Giá gói vẫn là số nguyên không âm, số ngày là số nguyên dương. Chỉ kiểm tra giới hạn đối với giá/thời hạn được nhập mới; sửa tên, mô tả, hiển thị của gói cũ không bị chặn vì quản trị vừa hạ giới hạn. Tương tự, sửa tên đợt cũ không bắt buộc sửa sức chứa cũ.
- Giới hạn được lời gọi nội bộ truyền rõ vào `UserRepository.searchActiveAccounts()` vẫn được ưu tiên; tham số chỉ thay mặc định 20 của lời gọi không truyền giới hạn.
- Không đổi phân trang chung, các khoảng nhanh 7/30/90 ngày, giá lịch sử đã mua hoặc cách tính phí gửi xe.

## Validation và thời điểm có hiệu lực

Các giới hạn `@Max`/`@MaxLength` tương ứng được bỏ khỏi DTO và kiểm tra tại service bằng snapshot cấu hình trước khi ghi dữ liệu. Các kiểm tra kiểu, số nguyên, không âm, trường bắt buộc và định dạng ngày/UUID vẫn được giữ. Swagger mô tả tên tham số thay vì công bố giới hạn cũ là giới hạn cố định.

Các giá trị là số nguyên. Những tag có mặc định dương cần lớn hơn 0; riêng số tuần lặp, chênh lệch ngày xem lịch và giá tối đa có thể bằng 0. Giới hạn kỹ thuật của giá là 9999999999999 đồng để vừa cột `decimal(15,2)`; các giá trị còn lại không vượt 2147483647. Đây là miền kiểm tra kiểu/lưu trữ, không phải đề xuất tăng cấu hình vận hành tới các mức đó.

Cache theo tiến trình tối đa 30 giây. Sửa bằng API tham số của cùng tiến trình xóa cache ngay; cập nhật SQL trực tiếp hoặc tiến trình khác cần chờ cache hết hạn. Thiếu tag dùng mặc định cũ. Dữ liệu chính sách không hợp lệ dùng bộ mặc định an toàn và ghi cảnh báo; API tham số từ chối dữ liệu mới sai kiểu/miền.

Các form web/mobile có giới hạn riêng chưa được sửa trong phạm vi core. Khi tăng vượt giới hạn cũ, cần đồng bộ validation phía client để nhập được giá trị mới qua giao diện đó.

## Seed và kiểm tra

```powershell
npm run seed:parameters:admin
npm run check:parameter-scripts
npm run build
npm test -- --runInBand
```

Seed dùng `.env` của thư mục chạy, chỉ chèn các tag còn thiếu, giữ giá trị/mô tả đã có, có transaction và khóa tránh chạy đồng thời. Không chạy toàn bộ chuỗi migration, không synchronize/drop bảng. Migration data-only `1770000000032` lưu snapshot mặc định tương ứng; `down()` giữ dữ liệu cấu hình để không mất giá trị đã chỉnh khi revert code.

Trước commit:

- Build và type-check script đạt; toàn bộ **48 suite / 534 test** đạt.
- Test giá trị khác mặc định và biên: báo cáo/dashboard, giới hạn các widget/tìm kiếm, lặp tuần, khoảng lịch trực, sức chứa và ghi chú RFID, giá/thời hạn gói. Có kiểm tra Unicode, `null` không giới hạn, sửa metadata của bản ghi cũ và chặn ghi dữ liệu khi không hợp lệ.
- PostgreSQL thật: seed hai lần trên bảng TEMP, giữ giá trị chỉnh, đọc bằng accessor runtime/EntityManager thật; rollback và đối chiếu bảng public không thay đổi bởi phép thử.
- Đã chạy seed trên database hiện đang cấu hình: lần đầu thêm **13** tag; lần hai thêm **0**. Hai branch trước đã thêm 7 + 7 tag, tổng cộng 27 tag của đợt này.
- Core đã build khởi động thành công trong profile kiểm thử: ép tắt schema sync/migration, seeder, scheduler và kết nối thiết bị. Ba endpoint ping trả HTTP 200. Đây là kiểm tra khởi động/DI/HTTP; không phải kiểm thử thiết bị, thanh toán thật hoặc toàn bộ giao diện.

Bằng chứng nằm tại `outputs/system-parameters-20261103/` của workspace gốc: `admin-full-tests.log`, `admin-database-validation.json`, `admin-seed*.log`, `admin-startup.log`, `admin-startup-smoke.json`.
