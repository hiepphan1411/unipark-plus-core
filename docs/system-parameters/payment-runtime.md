# Tham số thanh toán

Branch `refactor/payment-system-parameters`; thay nguồn đọc cấu hình, giữ giá trị mặc định và các công thức hiện có.

| Tag | Mặc định | Nghiệp vụ |
|---|---:|---|
| MIN_TOPUP_AMOUNT | 10000 đồng | Hạn mức tối thiểu của yêu cầu nạp ví mới |
| MAX_TOPUP_AMOUNT | 50000000 đồng | Hạn mức tối đa; không nhỏ hơn mức tối thiểu |
| RENEW_WINDOW_DAYS | 2 ngày | Gói còn không quá số ngày này được đánh dấu có thể gia hạn |
| AUTO_RENEW_GRACE_HOURS | 24 giờ | Khoảng kể từ hết hạn mà cron còn xét tự gia hạn |
| FULL_REFUND_WINDOW_HOURS | 24 giờ | Hủy trong cửa sổ này và chưa dùng thì hoàn toàn bộ, bao gồm đúng mốc giờ |
| CANCELLATION_FEE_PERCENT | 20% | Phí hủy trừ trên tiền của ngày tròn còn lại, miền 0–100 |
| MIN_REFUNDABLE_REMAINING_DAYS | 1 ngày | Ngày tròn còn lại tối thiểu để hoàn theo tỷ lệ |

`PACKAGE_REFUND_WINDOW_HOURS` (48 giờ) và `PACKAGE_REFUND_ALLOW_IF_USED` thuộc luồng yêu cầu hoàn tiền riêng, không đổi trong branch này.

## Sử dụng và validation

- `SystemParametersService.readPolicy()` đọc một snapshot có kiểm tra kiểu, số nguyên, miền hợp lệ và quan hệ min/max. Cache theo tiến trình 30 giây; cập nhật qua CRUD của cùng tiến trình xóa cache ngay.
- Tag chưa có hoặc dữ liệu cũ bị lỗi dùng bộ mặc định an toàn, có cảnh báo trong log; không dùng NaN hay khoảng tiền đảo ngược để xử lý giao dịch.
- CRUD từ chối giá trị ngoài miền, đổi kiểu hoặc đổi mã của tag đang được nghiệp vụ sử dụng. Mật khẩu, khóa tích hợp và các cấu hình ngoài phạm vi không thay đổi.
- Hạn mức được kiểm tra ở service trước khi tạo ví/giao dịch; DTO chỉ kiểm tra số nguyên dương. Client còn validation hardcode cần được đồng bộ trong đợt riêng nếu muốn sử dụng hạn mức ngoài khoảng cũ.
- Báo giá hủy và thao tác hủy thật đều đọc chính sách, tính trên giá thực trả, giữ Decimal và cách làm tròn xuống. Nếu cấu hình đổi làm số hoàn khác số đã xem, cơ chế 409 hiện có yêu cầu người dùng xem lại; không sửa giao dịch cũ.
- Không đổi lịch cron, cách nối hạn gói, xử lý webhook trùng hoặc cách tính phí gửi xe.

## Seed và khởi động

```powershell
npm run seed:parameters:payment
npm run build
npm test -- --runInBand
```

Lệnh seed dùng `.env` của thư mục chạy và chỉ thực hiện data-only seed của nhóm này trong transaction; **không chạy toàn bộ migration đang chờ, không synchronize/drop schema**. Chỉ chèn tag còn thiếu, giữ giá trị và mô tả đã có. Chạy lại an toàn. Migration `1770000000030` chứa cùng dữ liệu để môi trường mới có thể chạy theo quy trình migration bình thường.

`down()` giữ các tham số đã thêm nhằm bảo toàn giá trị quản trị viên chỉnh; code cũ không đọc các tag mới nên có thể revert code mà vẫn giữ dữ liệu cấu hình.

Core hiện có nhánh synchronize trong development không thuộc phạm vi chuyển đổi này. Smoke test dùng ứng dụng đã build và cấu hình kiểm thử ép `synchronize=false`, tắt startup seeder, scheduler, MQTT/FCM để kiểm tra DI/routes mà không tác động thiết bị, thanh toán hoặc gửi email.

## Xác minh trước commit

- Build core thành công; suite đầy đủ: 46 suite, 477 test đạt.
- Test giá trị mới của hạn mức nạp (kể cả ngoài khoảng DTO cũ), cửa sổ gia hạn, phí hủy, cửa sổ hoàn và số ngày tối thiểu; kiểm tra mốc đúng biên, làm tròn tiền, giữ ví khi bị từ chối.
- PostgreSQL thật: seed trên bảng TEMP, chạy hai lần, giữ giá trị đã sửa, đọc qua accessor runtime/EntityManager thật; rollback và xác nhận bảng public không thay đổi bởi phép thử.
- Kiểm tra script CLI bằng `tsc --project tsconfig.scripts.json`; script không được đưa vào build ứng dụng để giữ nguyên đường dẫn `dist/main.js`.
