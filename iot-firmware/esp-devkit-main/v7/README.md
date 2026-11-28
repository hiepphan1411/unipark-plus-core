# DevKit v7 - nút nhấn khách vãng lai

Nạp giống v6. Thêm 2 nút nhấn nhả có đèn: cổng vào ở GPIO36, cổng ra ở GPIO39.

## Nối dây một nút (làm giống nhau cho cả 2 nút)

```
                3.3V
                 |
               [10k]
                 |
GPIO36 ----------+---------- Chân 3 (hoặc 4) của nút
                             Chân 1 (hoặc 2) của nút ---- GND

LED của nút:
  Chân (+) ---- [220Ω] ---- 5V (VIN)
  Chân (-) ---------------- GND
```

- Tiếp điểm nút nối giữa GPIO và **GND**, không nối lên VCC như sơ đồ chung của nút. GPIO36/39
  chỉ chịu 3.3V, cấp 5V vào là hỏng chân.
- GPIO36/39 không có điện trở kéo lên bên trong, thiếu điện trở 10k thì chân để hở và tự kích lung tung.
- LED nối riêng vào nguồn nên luôn sáng, báo cổng có nút cho khách vãng lai. Nút ghi sẵn 5V
  (có điện trở bên trong) thì bỏ điện trở 220Ω. Nút loại 12V thì LED sẽ không sáng ở 5V.
- Muốn LED chỉ sáng khi đang nhấn: nối chân (+) qua 220Ω lên 3.3V, chân (-) vào chân 3 của nút
  (cùng điểm với GPIO). Khi nhấn, chân 3 xuống GND nên LED sáng, tín hiệu GPIO vẫn đúng.

## Hoạt động

| Thao tác | Kết quả |
|---|---|
| Nhấn nút khi cổng rảnh | Publish `unipark/gate/{entry|exit}/walkin-button`, BE chụp khuôn mặt + biển số |
| Nhấn khi cổng đang bận | Bỏ qua |
| Nhấn nút cổng vào khi bãi đầy | Báo `LOT_FULL`, loa Super Mini đọc "bãi đã đầy" |
| Thành viên quẹt thẻ khi đang chờ lượt vãng lai | Chuyển sang luồng thẻ, BE tự huỷ lượt vãng lai |

Cảm biến siêu âm chỉ còn dùng để biết xe đã qua hết rồi hạ barrier.
