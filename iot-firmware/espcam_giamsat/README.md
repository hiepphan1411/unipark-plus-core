# ESP32-CAM giám sát trật tự đậu xe

Camera gắn **phía sau hàng đậu** (nhìn vào đuôi xe để đọc được biển số), cao 2,5–3,5 m, nhìn dốc
xuống. Board chỉ chụp ảnh và báo "có chuyển động"; đo góc lệch, theo dõi và trừ điểm đều chạy ở
Core + AI service.

## Nạp code (`v1/v1.ino`)

1. Sửa đầu file: `ssid`, `password`, `mqttServer/mqttUser/mqttPass` (giống DevKit),
   `CAMERA_CODE` (vd `CAM-GS-01`, mỗi camera 1 mã).
2. Arduino IDE: Board **AI Thinker ESP32-CAM**, PSRAM **Enabled**. Thư viện **PubSubClient**.
3. Nạp xong mở Serial Monitor 115200 để lấy IP.

## Khai báo trên web

1. **Cấu hình camera** → thêm camera: Mã = `CAMERA_CODE`, vai trò **Giám sát**,
   URL chụp `http://<ip>/capture`, URL stream `http://<ip>:81/stream`.
2. **Giám sát đậu xe** → thêm nhà xe → thêm vùng (chọn camera, lưới vd 2×15) → hiệu chỉnh 4 góc.

## Giao tiếp

| Kênh | Nội dung |
|---|---|
| `GET /capture?size=svga\|uxga&flash=0\|1` | Ảnh JPEG. SVGA cho mỗi lần phân tích, UXGA khi đọc biển số |
| `GET /status` | JSON: RSSI, uptime, PSRAM trống, độ sáng |
| `GET :81/stream` | MJPEG xem trực tiếp |
| MQTT `unipark/surveillance/<CODE>/motion` | `{"ratio":0.08}` khi khung hình đổi (giãn cách ≥ 3 giây) |
| MQTT `.../heartbeat` | Mỗi 30 giây |
| MQTT `.../status` | `{"online":true}` retained; LWT `{"online":false}` |
| MQTT `.../cmd` | `{"flash":true}`, `{"motionThreshold":0.05}`, `{"reboot":true}` |

Phát hiện chuyển động: giải mã JPEG ở tỉ lệ 1/8, gộp thành ảnh xám 50×38, so với nền cập nhật
chậm (xe đậu lâu tự thành nền). Chỉ để Core biết "nên chụp ngay"; Core vẫn tự chụp định kỳ.
