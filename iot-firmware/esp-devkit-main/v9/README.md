# DevKit v9 - không đóng barrier khi xe còn dưới cảm biến

Nối dây và cách nạp giống v8, **trừ đèn của nút khách vãng lai: để trống 2 chân LED (+) và (-)**.
README v8 chỉ nối LED thẳng vào VIN, nút có LED không kèm điện trở hạn dòng sẽ cháy.

- Ngưỡng có xe: `nguongPhatHienXeCm = 13.5` (đo < 13.5cm là có xe). `NGUONG_THEO_BACKEND 0` để cấu
  hình 15cm của backend không ghi đè lúc khởi động.
- Đã thấy xe: chỉ đóng khi cảm biến thấy trống liên tục hết thời gian trễ (5 giây).
- Phải thấy xe 3 lần đo liền mới tính là có xe. Chưa thấy xe nào thì tự đóng sau 45 giây.
- Nút khẩn cấp: nhấn nhanh = chụp lại biển số; giữ 3 giây = mở barrier ngay, không tạo phiên gửi xe.
  Cổng ra chưa khai chân nút (`BTN_KHAN_CAP_RA -1`).
- Serial Monitor (115200) in khoảng cách mỗi giây khi barrier mở; gõ `s` để đo lúc rảnh.
