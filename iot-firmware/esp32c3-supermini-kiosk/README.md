# UniPark+ Kiosk — ESP32-C3 Super Mini (màn TFT + loa + đèn giao thông)

Board riêng, **không nối dây với ESP32 DevKit** — chỉ nghe MQTT cùng broker. Chỉ cần nối chung
nguồn USB 5V nếu muốn, không cần chung GND với DevKit.

## Sơ đồ nối dây

```
TFT 1.44" 128x128 ST7735S (GND VCC SCL SDA RES DC CS BLK):
  GND  → G
  VCC  → 3.3
  SCL  → GPIO4   (SCK)
  SDA  → GPIO6   (MOSI)
  RES  → 3.3     (hết chân - code tự reset mềm)
  DC   → GPIO9
  CS   → GPIO2
  BLK  → 3.3     (đèn nền luôn sáng tối đa)

MAX98357A (LRC BCLK DIN GAIN SD GND Vin):
  BCLK → GPIO0
  LRC  → GPIO1
  DIN  → GPIO8   (chung LED xanh trên board - LED nháy khi loa đang đọc là bình thường)
  GND  → G
  Vin  → 5V      (chân "U1r"/"Vin" trên module)
  SD   → để trống (mức cao = bật, kênh (L+R)/2)
  GAIN → để trống (mặc định 9dB)

Loa → 2 chân terminal xanh (+, -) của MAX98357A (loa 4–8Ω, 3W)

Đèn giao thông cổng VÀO (G Y R GND):
  R    → GPIO3
  Y    → GPIO5
  G    → GPIO7
  GND  → G

Đèn giao thông cổng RA (G Y R GND) - lắp sau khi mua thêm, dây cứ đi sẵn:
  R    → GPIO10
  Y    → GPIO20
  G    → GPIO21
  GND  → G
```

Lý do chọn chân: GPIO2/8/9 là chân strapping (quyết định chế độ khởi động) nên chỉ nối đầu vào
trở kháng cao (CS, DC của TFT; DIN của loa) — không nối LED đèn giao thông vào (LED kéo xuống
GND có thể làm board vào chế độ nạp code khi cắm điện). 13 chân GPIO của Super Mini dùng hết.

## Nạp code

1. Arduino IDE → Library Manager cài **LovyanGFX** và **PubSubClient**.
2. Mở `supermini_kiosk/supermini_kiosk.ino`. Sửa WiFi ở đầu file nếu khác. Màn đang cấu hình
   1.44" 128x128 chip ST7735S (`man_hinh.h`): mép màn có vài điểm nhiễu thì đổi `TFT_LECH_X/Y`
   (2,1 → 2,3 → 0,0); đỏ/xanh dương đổi chỗ thì `TFT_DOI_DO_XANH true`. Màn ST7789 lớn hơn
   (240x240/280/320) cũng chạy được - xem chú thích trong `man_hinh.h`.
3. Tools:
   - Board: **ESP32C3 Dev Module**
   - USB CDC On Boot: **Enabled**
   - Partition Scheme: **Huge APP (3MB No OTA/1MB SPIFFS)** ← bắt buộc (giọng đọc + font ≈ 2.2 MB)
4. Upload. Nếu không nhận cổng: giữ BOOT, nhấn RESET, thả BOOT rồi Upload.

Lúc bật nguồn: 2 bộ đèn chạy thử đỏ → vàng → xanh, màn hiện logo + tiến trình kết nối, loa đọc
"Hệ thống UniPark đã sẵn sàng".

## Hoạt động

| Sự kiện | Màn hình | Loa | Đèn |
|---|---|---|---|
| Quẹt thẻ / chạm điện thoại | "Đang xác thực…" | tít | vàng nháy |
| BE cho vào/ra | "Mời xe vào/ra" + biển số | "Xác thực thành công. Mời xe vào" | xanh |
| BE từ chối | lý do (biển không khớp, thẻ lạ...) | câu tương ứng | đỏ nháy 3s |
| Xe vãng lai tới cổng | "Nhìn thẳng vào camera" | hướng dẫn | vàng nháy |
| Vãng lai ra, chờ trả tiền | mã VietQR + số tiền | "Vui lòng quét mã QR…" | vàng |
| Chuyển khoản xong | "Thanh toán thành công" | "Thanh toán thành công. Mời xe ra" | xanh |
| Mất WiFi/máy chủ/DevKit | cảnh báo | "Mất kết nối máy chủ…" | vàng nháy chậm |

Cần backend bản có topic `unipark/gate/exit/payment` (QR) và field `code` trong DENY khách vãng
lai, và DevKit **v6** để có trạng thái cổng + sự kiện bãi đầy / điện thoại chưa bật chạm / LWT.

## Đổi câu đọc, font, logo

`tools/tao_tai_nguyen.py` sinh `tn_font.h`, `tn_logo.h`, `tn_giong.h`, `tn_giong_ma.h`
(xem hướng dẫn đầu file). Giọng mặc định: Google Translate TTS tiếng Việt.
