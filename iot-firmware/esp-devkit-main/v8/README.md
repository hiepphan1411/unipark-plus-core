# DevKit v8 - nút nhấn khách vãng lai

Nạp giống v6. Thêm 2 nút nhấn nhả có đèn cho khách vãng lai. Chọn cách nối bằng
`NUT_DUNG_KEO_LEN_TRONG` ở đầu file. Chỉ tính là bấm khi giữ nút liên tục từ 50ms (lọc nhiễu).

## Cách 1 - không cần điện trở (mặc định, `NUT_DUNG_KEO_LEN_TRONG 1`)

Dùng điện trở kéo lên có sẵn trong chip, không cần linh kiện gì thêm. Hai chân này trước đây khai
cho LED ô đỗ của mô hình (mạch thật chưa gắn) nên đang trống.

| Nút | Chân DevKit |
|---|---|
| Cổng vào | GPIO22 (in chữ D22) |
| Cổng ra | GPIO21 (in chữ D21) |

```
D22 ------------ Chân 3 của nút
GND ------------ Chân 1 của nút

LED của nút:
  Chân (+) ---- VIN (5V)     (nút ghi 12V thì LED không sáng ở 5V)
  Chân (-) ---- GND
```

Nút cổng ra nối y hệt, thay D22 bằng D21.

## Cách 2 - có 2 điện trở 10k (`NUT_DUNG_KEO_LEN_TRONG 0`)

Nút cắm GPIO36 (in chữ VP) và GPIO39 (in chữ VN), hai chân này không có điện trở kéo lên bên trong
nên bắt buộc thêm điện trở.

```
                3.3V
                 |
               [10k]
                 |
VP (GPIO36) -----+------ Chân 3 của nút
                         Chân 1 của nút ---- GND
```

## Lưu ý

- Tiếp điểm nút nối giữa GPIO và **GND**, không nối lên VCC như sơ đồ chung của nút. Chân GPIO chỉ
  chịu 3.3V, cấp 5V vào là hỏng chân.
- LED nối riêng vào nguồn, không nối vào chân tín hiệu. Nếu LED cần điện trở (không ghi sẵn 5V) mà
  chưa có thì nối chân (+) vào 3V3 thay vì VIN để LED khỏi quá dòng.

## Hoạt động

| Thao tác | Kết quả |
|---|---|
| Nhấn nút khi cổng rảnh | Publish `unipark/gate/{entry|exit}/walkin-button`, BE chụp khuôn mặt + biển số |
| Nhấn khi cổng đang bận | Bỏ qua |
| Nhấn nút cổng vào khi bãi đầy | Báo `LOT_FULL`, loa Super Mini đọc "bãi đã đầy" |
| Thành viên quẹt thẻ khi đang chờ lượt vãng lai | Chuyển sang luồng thẻ, BE tự huỷ lượt vãng lai |

Cảm biến siêu âm chỉ còn dùng để biết xe đã qua hết rồi hạ barrier.
