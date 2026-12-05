/*
 * UniPark+ — Sketch ESP32 điều khiển chính (cổng vào/ra) - BẢN V9
 *
 * V9 = V8 (../v8/v8.ino, giữ nguyên) + sửa barrier đóng khi xe còn dưới cảm biến:
 * - V8 hết 15s an toàn là đóng dù HC-SR04 đang thấy xe. V9: còn thấy xe thì không đóng, dù quá giờ.
 *   Hết giờ an toàn chỉ áp dụng khi không có xe dưới cảm biến (xe không tới).
 * - Không có echo (đọc ra 0) khi đang có xe: V8 coi như xe đã đi. V9 coi là chưa rõ, chỉ tính xe đã
 *   đi sau THOI_GIAN_MAT_ECHO_COI_NHU_TRONG_MS liên tục.
 * - Ngưỡng có xe 13.5cm, đặt trong sketch (NGUONG_THEO_BACKEND = 0), đọc khoảng cách số lẻ.
 * - Phải thấy xe SO_LAN_XAC_NHAN_CO_XE lần đo liền mới tính là có xe (1 lần đo nhiễu từng làm bộ đếm
 *   5s chạy khi xe chưa tới). Xe chưa tới thì chờ THOI_GIAN_CHO_XE_TOI_MS thay vì 15s của BE.
 * - Nút khẩn cấp: nhấn nhanh (nhả ra) = chụp lại biển số như cũ; giữ 3s = mở barrier ngay tại chỗ,
 *   không hỏi BE, không tạo phiên gửi xe.
 *
 * --- Mô tả V8 ---
 * V8 = V7 (../v7/v7.ino, giữ nguyên) + 2 nút khách vãng lai không cần điện trở + lọc nhiễu:
 * - NUT_DUNG_KEO_LEN_TRONG = 1 (mặc định): nút cắm GPIO22 (vào) / GPIO21 (ra), dùng điện trở kéo lên
 *   bên trong chip, không cần linh kiện. = 0: nút cắm GPIO36/39 + điện trở 10k như V7.
 * - Lỗi phần cứng của ESP32 (errata 3.11): GPIO36/39 bị kéo xuống thấp ~80ns mỗi khi ADC/WiFi bật
 *   nguồn. V7 nhận ngay lần đọc thấp đầu tiên nên có thể tự mở lượt khách vãng lai không ai bấm.
 *   V8 chỉ tính là bấm khi chân giữ mức thấp liên tục >= 50ms.
 *
 * --- Mô tả V7 ---
 * V7 = V6 (../v6/v6.ino, giữ nguyên) + 2 NÚT NHẤN KHÁCH VÃNG LAI thay cho cảm biến siêu âm:
 * - Nút cổng vào GPIO36, nút cổng ra GPIO39 (chân chỉ đọc, không có kéo lên bên trong): mỗi nút
 *   1 điện trở 10k từ chân về 3.3V, tiếp điểm nút nối giữa chân và GND. Nhấn = LOW.
 * - Nhấn khi cổng rảnh -> publish unipark/gate/{entry|exit}/walkin-button, BE chạy luồng khuôn
 *   mặt + biển số. Cổng đang bận thì bỏ qua lần nhấn; cổng vào hết chỗ thì báo LOT_FULL.
 * - HC-SR04 chỉ còn dùng để biết xe đã qua hết rồi hạ barrier. Bỏ topic walkin-detection và
 *   vehicle-detected của V3-V6.
 *
 * --- Mô tả V6 ---
 * V6 = V5 (../v5/v5.ino, giữ nguyên) + báo trạng thái cho ESP32-C3 Super Mini (màn TFT + loa +
 * đèn giao thông, ../../esp32c3-supermini-kiosk). Logic cổng/barrier/RFID/HCE giữ nguyên như V5:
 * - MQTT có LWT: unipark/device/gate-controller/status (retained) = "online" khi kết nối,
 *   broker tự đổi thành "offline" khi board mất điện/mất mạng -> loa báo "bộ điều khiển mất kết nối".
 * - Trạng thái từng cổng: unipark/gate/{entry|exit}/state (retained)
 *   {"state":"IDLE|WAITING|OPEN","walkIn":true|false} - publish mỗi lần đổi + phát lại 60s.
 *   Super Mini đổi đèn giao thông theo tin này (RẢNH = đỏ, CHỜ = vàng nháy, MỞ = xanh).
 * - Sự kiện chỉ firmware biết (BE không gửi DENY cho các trường hợp này):
 *   unipark/gate/{entry|exit}/event {"event":"LOT_FULL|PHONE_NOT_READY|PHONE_WEAK|TIMEOUT"}.
 * - Bộ đệm MQTT 512 byte (mặc định 256): DENY của luồng khách vãng lai mang câu lý do tiếng Việt
 *   dài, vượt 256 byte thì PubSubClient bỏ tin âm thầm -> cổng phải chờ hết timeout.
 *
 * --- Mô tả V5 ---
 * V5 = V4 (../v4/v4.ino, giữ nguyên) + ĐIỆN THOẠI ANDROID LÀM THẺ ở chính đầu đọc RFID:
 * - Điện thoại phát UID NGẪU NHIÊN mỗi lần chạm (UID 4 byte bắt đầu 0x08) nên không dùng UID.
 *   App UniPark+ giả lập một thẻ ISO 14443-4 (HCE) có ứng dụng riêng, AID F0 55 4E 49 50 41 52 4B
 *   ("F0" + "UNIPARK"). Khách bấm "Bắt đầu chạm" trong app thì app mới trả lời đầu đọc.
 * - Gặp thiết bị ISO 14443-4 (SAK bit 0x20), đầu đọc gửi SELECT AID UniPark+. App trả về
 *   [01][mã lượt chạm 16 byte][90 00] -> publish cùng topic RFID của làn:
 *   {"cardUid":"HCE-<8 ký tự đầu của mã>","phoneToken":"<32 ký tự hex>"}. BE đổi mã ra tài khoản
 *   (mã dùng 1 lần) rồi chạy đúng luồng thẻ: camera, AI, OPEN/DENY. DENY mang cardUid HCE-... .
 * - Thẻ RFID thật, thẻ ngân hàng... (không có ứng dụng UniPark+) vẫn đi luồng UID như cũ.
 * - Điện thoại chưa bấm "Bắt đầu chạm" (UID ngẫu nhiên, không trả mã): bỏ qua, in hướng dẫn.
 * - Thư viện MFRC522 chỉ chờ phản hồi 36ms và không xử lý gói xin thêm giờ (S-WTX) mà Android
 *   hay gửi khi đánh thức app -> tự gửi/nhận khung ISO 14443-4 với thời gian chờ dài hơn.
 * - KHÔNG dùng MFRC522Extended: PICC_RequestATS của nó vẫn memcpy(bufferSize - 2) khi nhận ATS
 *   lỗi (0-1 byte) -> ghi đè stack, ESP32 crash và tự reset (gặp ở đầu đọc cổng ra); nó còn đọc
 *   sai bit T0 nên có máy bị đổi sang 212 kbps rồi mất kết nối. Tự gửi RATS (moKenhIsoDep), có
 *   kiểm CRC + độ dài, luôn giữ 106 kbps.
 * - Lượt điện thoại không tự chặn khi bãi đầy như thẻ: BE trả LOT_FULL để app báo rõ cho khách.
 *
 * --- Mô tả V4 ---
 * V4 = V3 (../v3/v3.ino, giữ nguyên) chuyển sang hạ tầng đã deploy lên EC2:
 * - MQTT: bỏ broker công cộng broker.emqx.io, dùng Mosquitto tự host trên EC2
 *   (unipark-plus.duckdns.org:1883) - broker bắt buộc đăng nhập user/pass.
 * - Backend: gọi API qua http://unipark-plus.duckdns.org:3000 thay vì IP LAN của máy dev.
 *   Dùng HTTP cổng 3000 (Node trực tiếp) vì cổng 80 của Caddy redirect sang HTTPS mà
 *   HTTPClient của ESP32 không tự theo redirect và cần thêm chứng chỉ TLS.
 * Logic cổng/barrier/khách vãng lai giữ nguyên như V3.
 *
 * --- Mô tả V3 ---
 * V3 = V2 (../v2/v2.ino, giữ nguyên) + nhận diện xe KHÁCH VÃNG LAI bằng HC-SR04:
 * - Bật/tắt trên web (màn "Khách vãng lai", mặc định TẮT). BE đẩy cấu hình qua MQTT retained
 *   unipark/gate/walkin-detection {enabled, thresholdCm, dwellMs}.
 * - Cổng đang rảnh mà HC-SR04 thấy vật dưới thresholdCm (mặc định 12cm) liên tục dwellMs
 *   (mặc định 3s) và không ai quẹt thẻ -> publish unipark/gate/{entry|exit}/vehicle-detected.
 *   BE chạy luồng khuôn mặt + biển số rồi gửi OPEN (vào) / chờ khách thanh toán QR rồi OPEN (ra).
 * - Đang chờ BE xử lý khách vãng lai mà tài xế quẹt thẻ -> chuyển sang luồng thẻ ngay (BE cũng tự
 *   huỷ lượt vãng lai), xe thành viên đứng lâu không bị tính như khách vãng lai.
 * - Đã báo 1 xe thì phải chờ xe rời khỏi cảm biến mới báo xe tiếp theo (không báo lặp).
 *
 * Khác bản gốc (../sketch_sep6c.ino, giữ nguyên để đối chiếu):
 * - Cổng RA chạy đúng quy trình như cổng VÀO: quẹt thẻ -> publish MQTT cho BE (BE chụp ảnh,
 *   AI đọc biển, đối chiếu phiên, tính phí, trừ ví/gói, trừ uy tín, gửi thông báo) -> chờ lệnh
 *   OPEN thật từ BE -> mở barrier -> HC-SR04 xác nhận xe đã qua hết -> tự đóng -> publish
 *   CLOSED. Bản gốc mở barrier ngay khi quẹt thẻ, không chờ BE.
 * - BE gửi DENY khi từ chối (thẻ lạ, AI không đọc được, biển không khớp, tài khoản đang có xe
 *   trong bãi...) -> cổng về RẢNH ngay, khách quẹt lại được luôn thay vì chờ hết timeout.
 * - Lệnh OPEN được nhận cả khi cổng đang RẢNH: bảo vệ xác nhận tay trên web (sau khi đã DENY)
 *   hoặc khách vãng lai chuyển khoản SePay xong thì BE mới mở - không có lượt quẹt nào đang chờ.
 * - Số chỗ trống/LED chỉ đổi SAU KHI barrier đóng (xe đã thật sự vào/ra), không đổi lúc quẹt.
 * - Logic mở/đóng barrier dùng chung 1 bộ hàm cho cả 2 cổng, không còn delay() chặn loop().
 * - Chân RFID cổng ra khớp mạch thật: SDA=GPIO17 (TX2), RST=GPIO16 (RX2); nút khẩn cấp cổng ra
 *   chuyển sang nút BOOT (GPIO0). Gain anten MAX + tự khởi tạo lại đầu đọc khi mất kết nối.
 * - Barrier quay chiều ngược lại: ĐÓNG = 180°, MỞ = 90° (sửa ở phần hằng số góc VAO_/RA_).
 * - LED 4 số + LED ô đỗ hiển thị số chỗ của BE (MQTT retained unipark/parking/slots + GET
 *   /vehicle-checkin/slots lúc boot) thay vì tự cộng trừ; chỉ tự đếm khi mất kết nối BE.
 * - Nút khẩn cấp bắt theo cạnh nhấn (giữ nút/chân bị kéo LOW chỉ tính 1 lần) và đi theo giao
 *   thức emergency-scan của BE (BE chụp camera + AI rồi gửi OPEN), không tự mở barrier nữa.
 * - Mất WiFi/MQTT không còn chặn loop() (bản gốc chờ 8s mỗi vòng -> gần như không quét được thẻ).
 */

#include <SPI.h>
#include <MFRC522.h>
#include <ESP32Servo.h>
#include <TM1637Display.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <HTTPClient.h>

// ===== Cau hinh mang/MQTT/Backend that =====
const char *ssid = "PPH";
const char *password = "14112004";
// Mosquitto tren EC2 - user/pass phai khop MQTT_BROKER_URL trong .env production cua backend
const char *mqttServer = "unipark-plus.duckdns.org";
const int mqttPort = 1883;
const char *mqttUser = "unipark";
const char *mqttPass = "UniparkMqttDLg4kT9v08CPktVqsTwr";
// UniPark+ Core tren EC2 - dung de fetch cau hinh gate + so cho luc boot.
// Muon chay voi Core local thi doi lai IP LAN, vd "http://192.168.43.17:3000".
const char *backendBaseUrl = "http://unipark-plus.duckdns.org:3000";

const unsigned long THOI_GIAN_CHO_WIFI_MS = 8000;
const unsigned long CHU_KY_THU_LAI_MQTT_MS = 5000;
const unsigned long CHU_KY_THU_LAI_WIFI_MS = 10000;
const unsigned long CHU_KY_KIEM_TRA_RFID_MS = 5000;

WiFiClient espClient;
PubSubClient mqttClient(espClient);

// ===== Topic MQTT (khop voi VEHICLE_CHECKIN_MQTT_TOPICS ben backend) =====
const char *TOPIC_ENTRY_RFID = "unipark/gate/entry/rfid";
const char *TOPIC_EXIT_RFID = "unipark/gate/exit/rfid";
const char *TOPIC_ENTRY_BARRIER_COMMAND = "unipark/gate/entry/barrier/command";
const char *TOPIC_EXIT_BARRIER_COMMAND = "unipark/gate/exit/barrier/command";
const char *TOPIC_ENTRY_BARRIER_STATUS = "unipark/gate/entry/barrier/status";
const char *TOPIC_EXIT_BARRIER_STATUS = "unipark/gate/exit/barrier/status";
// Nut khan cap: BE chup camera + AI doc bien roi tu mo/dong phien va gui OPEN (khop
// VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY/EXIT_EMERGENCY_SCAN ben backend)
const char *TOPIC_ENTRY_EMERGENCY_SCAN = "unipark/gate/entry/emergency-scan";
const char *TOPIC_EXIT_EMERGENCY_SCAN = "unipark/gate/exit/emergency-scan";
const char *TOPIC_PARKING_SLOTS = "unipark/parking/slots"; // retained, BE phat moi khi xe vao/ra
const char *TOPIC_ENTRY_WALKIN_BUTTON = "unipark/gate/entry/walkin-button";
const char *TOPIC_EXIT_WALKIN_BUTTON = "unipark/gate/exit/walkin-button";
// V6 - cho Super Mini (man TFT + loa + den giao thong). BE khong doc cac topic nay.
const char *TOPIC_DEVICE_STATUS = "unipark/device/gate-controller/status"; // retained, LWT "offline"
const char *TOPIC_ENTRY_STATE = "unipark/gate/entry/state";  // retained {"state":"IDLE",...}
const char *TOPIC_EXIT_STATE = "unipark/gate/exit/state";
const char *TOPIC_ENTRY_EVENT = "unipark/gate/entry/event";  // {"event":"LOT_FULL"}...
const char *TOPIC_EXIT_EVENT = "unipark/gate/exit/event";
// Retained co the bi broker lam rot - phat lai trang thai cong dinh ky
const unsigned long CHU_KY_PHAT_LAI_TRANG_THAI_MS = 60000;

// Luot khach vang lai cho chup mat (toi 30s) + doc bien + (luot ra) cho thanh toan - lau hon han
// luot quet the, het thoi gian nay cong ve RANH (lenh OPEN den sau van duoc nhan khi RANH)
const unsigned long THOI_GIAN_CHO_KHACH_VANG_LAI_MS = 90000;

// Gia tri mac dinh/fallback - se duoc ghi de boi taiCauHinhTuBackend() luc boot neu fetch thanh
// cong (GET {backendBaseUrl}/vehicle-checkin/gate-config). Dung chung cho ca 2 cong.
unsigned long timeoutChoDuyetBeMs = 30000;      // toi da cho BE tra loi (BE phai goi camera + AI)
unsigned long timeoutAnToanMoBarrierMs = 15000; // V9 khong dung, chi in ra de doi chieu voi BE
// 0 = dung nguong ngay duoi day. 1 = lay GATE_DISTANCE_THRESHOLD_CM cua BE (production dang la 15)
#define NGUONG_THEO_BACKEND 0
float nguongPhatHienXeCm = 13.5;                // duoi nguong nay = co xe duoi cam bien
// Dang co xe ma mat echo (xe nghieng/hut am): giu mo toi da chung nay roi moi tinh la xe da di
const unsigned long THOI_GIAN_MAT_ECHO_COI_NHU_TRONG_MS = 15000;
const unsigned long CHU_KY_LOG_CAM_BIEN_MS = 1000;
const int SO_LAN_XAC_NHAN_CO_XE = 3;
// Mo ma chua thay xe nao: cho chung nay roi tu dong. Ngan hon khoa lan 60s cua BE. Khong lay 15s cua BE.
const unsigned long THOI_GIAN_CHO_XE_TOI_MS = 45000;
unsigned long treDongBarrierSauKhiQuaMs = 5000; // cho them sau khi cam bien het bi che moi dong that

unsigned long lanThuMqttCuoi = 0;

#define SPI_SCK  18
#define SPI_MISO 19
#define SPI_MOSI 23

// ===== RFID cổng vào/ra => dùng chung 1 bus SPI (SCK=18, MOSI=23, MISO=19) =====
// Khop dung day dang noi tren mach (da xac nhan bang ban debug RFID): dau doc RA noi SDA vao TX2
// (GPIO17), RST vao RX2 (GPIO16) - board la WROOM (khong PSRAM) nen 16/17 dung duoc. Neu SS khai
// sai chan, SDA cua dau doc RA bi tha noi -> no "nghe" ca lenh gui cho dau doc VAO va tranh MISO
// -> CA 2 dau doc deu khong doc duoc UID.
#define SS_VAO  5
#define RST_VAO 4
#define SS_RA   17  // TX2
#define RST_RA  16  // RX2
// Lớp MFRC522 cơ bản: chọn thẻ không tự gửi RATS (bản Extended có lỗi tràn bộ nhớ khi nhận ATS
// lỗi - xem đầu file). RATS cho điện thoại do moKenhIsoDep tự gửi.
MFRC522 rfidVao(SS_VAO, RST_VAO);
MFRC522 rfidRa(SS_RA, RST_RA);

// ===== Servo =====
#define SERVO_VAO_PIN 13
#define SERVO_RA_PIN  14
Servo servoVao, servoRa;

// Góc barrier — muốn đổi chiều quay chỉ cần sửa ở đây
// (chiều cũ: DONG = 0, MO = 90)
#define VAO_DONG 180
#define VAO_MO    90
#define RA_DONG  180
#define RA_MO     90
// Barrier mở ít nhất chừng này mới được đóng. Thời điểm đóng thật vẫn do HC-SR04 quyết định (xe
// qua hết + trễ treDongBarrierSauKhiQuaMs) - hằng này chỉ chặn đóng sập ngay khi cảm biến nhiễu.
#define THOI_GIAN_MO_BARRIER 1500  // ms

// ===== Cảm biến siêu âm =====
#define TRIG_VAO 27
#define ECHO_VAO 34
#define TRIG_RA  26
#define ECHO_RA  35

// ===== Màn hình TM1637 =====
#define TM_CLK 32
#define TM_DIO 33
TM1637Display display(TM_CLK, TM_DIO);

// ===== Nút khách vãng lai: chọn cách nối =====
// 1 = không có điện trở: nút cắm GPIO22 (vào) / GPIO21 (ra), dùng điện trở kéo lên bên trong chip.
//     2 chân này vốn khai cho LED ô đỗ của mô hình (chưa gắn), nên bỏ khỏi danh sách LED.
// 0 = có 2 điện trở 10k kéo lên 3.3V: nút cắm GPIO36 (VP) / GPIO39 (VN).
#define NUT_DUNG_KEO_LEN_TRONG 1

#if NUT_DUNG_KEO_LEN_TRONG
#define BTN_KHACH_VANG_LAI_VAO 22
#define BTN_KHACH_VANG_LAI_RA  21
#define CHE_DO_NUT_KHACH_VANG_LAI INPUT_PULLUP
const int SO_LED_O_DO = 3;
const int ledPins[SO_LED_O_DO] = {25, 15, 2};
#else
#define BTN_KHACH_VANG_LAI_VAO 36
#define BTN_KHACH_VANG_LAI_RA  39
#define CHE_DO_NUT_KHACH_VANG_LAI INPUT
const int SO_LED_O_DO = 5;
const int ledPins[SO_LED_O_DO] = {25, 21, 22, 15, 2};
#endif

// ===== Số chỗ - BE là nguồn chuẩn (MQTT retained unipark/parking/slots + GET /slots lúc boot) =====
// Giá trị dưới chỉ là mặc định trước khi nhận được số của BE. Chỉ tự cộng/trừ khi chưa từng đồng
// bộ hoặc đang mất MQTT - nếu vừa nhận số BE vừa tự trừ thì 1 xe bị trừ 2 lần.
int tongSoCho = SO_LED_O_DO;
int soXeTrongBai = 0;
int soChoTrong = SO_LED_O_DO;
bool daDongBoSoChoTuBe = false;

// ===== Nut khan cap: 2 nut rieng cho cong vao (checkin) va cong ra (checkout) =====
// Dung khi AI that bai qua 3 lan - nhan vien quan sat camera xac nhan bang mat roi bam nut de mo
// barrier ngay tai cho, sau do nhap tay bien so tren web (/checkin|checkout/manual-override).
#define BTN_KHAN_CAP_VAO 12 // GND + D12 (da noi san)
// -1 = chua noi nut. GPIO16/17 da danh cho dau doc RA, nut khach vang lai xem NUT_DUNG_KEO_LEN_TRONG. KHONG
// dung GPIO0 (nut BOOT): chan nay bi keo LOW khi mo Serial Monitor -> nut "tu nhan" lien tuc.
#define BTN_KHAN_CAP_RA  -1
const unsigned long CHU_KY_CHONG_DOI_PHIM_MS = 800; // chong doi phim giua 2 lan nhan

struct NutNhan {
  int pin;
  bool dangGiu;              // da tinh lan nhan nay roi - phai nha ra moi tinh lan tiep theo
  unsigned long lanNhanCuoi;
  unsigned long batDauThap;  // 0 = chan dang muc cao; khac 0 = luc bat dau thay muc thap
  unsigned long batDauNha;   // nut khan cap: luc bat dau thay muc cao sau khi nhan (loc doi phim)
};
const unsigned long THOI_GIAN_GIU_NUT_MS = 50;
const unsigned long THOI_GIAN_GIU_MO_KHAN_CAP_MS = 3000;
NutNhan nutKhanCapVao = {BTN_KHAN_CAP_VAO, false, 0, 0};
NutNhan nutKhanCapRa = {BTN_KHAN_CAP_RA, false, 0, 0};
NutNhan nutKhachVangLaiVao = {BTN_KHACH_VANG_LAI_VAO, false, 0, 0};
NutNhan nutKhachVangLaiRa = {BTN_KHACH_VANG_LAI_RA, false, 0, 0};


// ===== Trang thai 1 cong (vao hoac ra) - 2 cong chay cung 1 may trang thai =====
enum TrangThaiCong { CONG_RANH, CONG_CHO_DUYET, CONG_DANG_MO };
// Khai bao som: Arduino tu sinh prototype ham o dau file, kieu tra ve phai co truoc do
enum KetQuaDienThoai {
  KHONG_PHAI_DIEN_THOAI,
  DIEN_THOAI_CHUA_BAT_QUET,
  DIEN_THOAI_MAT_KET_NOI,  // la dien thoai nhung song yeu/nhieu, khong mo duoc kenh ISO 14443-4
  DIEN_THOAI_CO_MA
};

struct Cong {
  const char *ten;            // "CONG VAO" / "CONG RA" - chi de log
  bool laCongVao;
  Servo *servo;
  int gocMo;
  int gocDong;
  int trigPin;
  int echoPin;
  const char *topicRfid;
  const char *topicLenh;
  const char *topicTrangThai;

  TrangThaiCong trangThai;
  String uidDangCho;          // the dang cho BE duyet - DENY chi ap dung dung the nay
  String sessionIdDuocDuyet;  // "" = mo bang nut khan cap vat ly, khong gan phien nao
  unsigned long thoiDiemBatDauChoDuyet;
  unsigned long thoiDiemMoBarrier;
  unsigned long thoiDiemBatDauXeRoiCamBien; // 0 = chua bat dau dem tre
  bool servoDaMo;
  bool xeDaVaoDuoiCamBien;

  const char *topicNutKhachVangLai;
  bool choKhachVangLai;               // dang cho BE xu ly luot khach vang lai (khong co the)

  // V6: bao trang thai/su kien cho Super Mini
  const char *topicTrangThaiCong;
  const char *topicSuKien;
  int trangThaiDaBao;                 // -1 = chua bao (vua ket noi MQTT) -> bao ngay
  bool khachVangLaiDaBao;
  unsigned long lanBaoTrangThaiCuoi;

  // V9 - de cuoi struct, khong khai trong danh sach khoi tao thi bang 0
  unsigned long thoiDiemMatEcho;      // 0 = dang co echo
  unsigned long lanLogCamBienCuoi;
  int soLanThayXe;                    // so lan do lien tiep thay xe
  bool choPhienTre;                   // giu nut khan cap luc dang cho BE - nhan OPEN den sau cua luot do
};

Cong congVao = {"CONG VAO", true, &servoVao, VAO_MO, VAO_DONG, TRIG_VAO, ECHO_VAO, TOPIC_ENTRY_RFID,
                TOPIC_ENTRY_BARRIER_COMMAND, TOPIC_ENTRY_BARRIER_STATUS,
                CONG_RANH, "", "", 0, 0, 0, false, false,
                TOPIC_ENTRY_WALKIN_BUTTON, false,
                TOPIC_ENTRY_STATE, TOPIC_ENTRY_EVENT, -1, false, 0};
Cong congRa = {"CONG RA", false, &servoRa, RA_MO, RA_DONG, TRIG_RA, ECHO_RA, TOPIC_EXIT_RFID,
               TOPIC_EXIT_BARRIER_COMMAND, TOPIC_EXIT_BARRIER_STATUS,
               CONG_RANH, "", "", 0, 0, 0, false, false,
               TOPIC_EXIT_WALKIN_BUTTON, false,
               TOPIC_EXIT_STATE, TOPIC_EXIT_EVENT, -1, false, 0};

// Tra ve cm (co so le), 0 = khong co echo
float docKhoangCach(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  return duration * 0.034f / 2.0f;
}

void guiMqtt(const char *topic, String payload) {
  Serial.print("[MQTT gui] ");
  Serial.print(topic);
  Serial.print(" -> ");
  Serial.println(payload);

  if (mqttClient.connected()) {
    mqttClient.publish(topic, payload.c_str());
  } else {
    Serial.println("CANH BAO: MQTT chua ket noi, khong gui duoc thong diep tren.");
  }
}

// V6: su kien chi firmware biet (bai day tu choi tai cho, dien thoai chua bat cham, het gio cho
// BE...) - BE khong gui DENY cho cac truong hop nay nen Super Mini can tin rieng de doc loa.
void guiSuKienCong(Cong &cong, const char *suKien) {
  guiMqtt(cong.topicSuKien, String("{\"event\":\"") + suKien + "\"}");
}

const char *tenTrangThaiMqtt(TrangThaiCong trangThai) {
  switch (trangThai) {
    case CONG_RANH: return "IDLE";
    case CONG_CHO_DUYET: return "WAITING";
    case CONG_DANG_MO: return "OPEN";
  }
  return "IDLE";
}

// Goi moi vong loop(): trang thai cong doi (hoac du 60s) thi publish retained. Bat theo thay doi
// thay vi sua tung cho gan cong.trangThai -> khong dong vao logic cong cua V5.
void baoTrangThaiCong(Cong &cong) {
  if (!mqttClient.connected()) return;
  bool doi = cong.trangThaiDaBao != (int)cong.trangThai ||
             cong.khachVangLaiDaBao != cong.choKhachVangLai;
  if (!doi && millis() - cong.lanBaoTrangThaiCuoi < CHU_KY_PHAT_LAI_TRANG_THAI_MS) return;

  String payload = String("{\"state\":\"") + tenTrangThaiMqtt(cong.trangThai) +
                   "\",\"walkIn\":" + (cong.choKhachVangLai ? "true" : "false") + "}";
  mqttClient.publish(cong.topicTrangThaiCong, payload.c_str(), true);
  cong.trangThaiDaBao = (int)cong.trangThai;
  cong.khachVangLaiDaBao = cong.choKhachVangLai;
  cong.lanBaoTrangThaiCuoi = millis();
  if (doi) {
    Serial.print("[MQTT gui] ");
    Serial.print(cong.topicTrangThaiCong);
    Serial.print(" -> ");
    Serial.println(payload);
  }
}

// Trich gia tri string tu JSON phang dang {"key":"value",...} - du dung cho payload don gian
// tu backend, khong can them thu vien ArduinoJson.
String layGiaTriJson(const String &json, const String &key) {
  String tim = "\"" + key + "\":\"";
  int viTriBatDau = json.indexOf(tim);
  if (viTriBatDau == -1) return "";
  viTriBatDau += tim.length();
  int viTriKetThuc = json.indexOf("\"", viTriBatDau);
  if (viTriKetThuc == -1) return "";
  return json.substring(viTriBatDau, viTriKetThuc);
}

// Trich gia tri so tu JSON phang dang {"key":123,...}. BE gui sessionId co the la so (id
// bigint) hoac chuoi (uuid) nen layIdJson() thu ca 2 kieu.
long layGiaTriSoJson(const String &json, const String &key) {
  String tim = "\"" + key + "\":";
  int viTriBatDau = json.indexOf(tim);
  if (viTriBatDau == -1) return -1;
  viTriBatDau += tim.length();
  int viTriKetThuc = viTriBatDau;
  while (viTriKetThuc < (int)json.length() &&
         (isDigit(json[viTriKetThuc]) || json[viTriKetThuc] == '-')) {
    viTriKetThuc++;
  }
  if (viTriKetThuc == viTriBatDau) return -1;
  return json.substring(viTriBatDau, viTriKetThuc).toInt();
}

// Nhu layGiaTriSoJson nhung giu phan le (13.5) - ban so nguyen doc ra 13
float layGiaTriSoThucJson(const String &json, const String &key) {
  String tim = "\"" + key + "\":";
  int viTri = json.indexOf(tim);
  if (viTri == -1) return -1;
  return json.substring(viTri + tim.length()).toFloat();
}

String layIdJson(const String &json, const String &key) {
  String chuoi = layGiaTriJson(json, key);
  if (chuoi.length() > 0) return chuoi;
  long so = layGiaTriSoJson(json, key);
  return so >= 0 ? String(so) : "";
}

// Goi 1 lan luc boot (sau khi WiFi da ket noi) de lay nguong/timeout tu backend thay vi hardcode.
// Fetch loi thi giu gia tri mac dinh, khong chan qua trinh boot.
void taiCauHinhTuBackend() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Bo qua tai cau hinh gate: WiFi chua ket noi.");
    return;
  }

  HTTPClient http;
  String url = String(backendBaseUrl) + "/vehicle-checkin/gate-config";
  Serial.print("Dang tai cau hinh gate tu: ");
  Serial.println(url);

  http.begin(url);
  http.setTimeout(5000);
  int maHttp = http.GET();

  if (maHttp == 200) {
    String body = http.getString();
#if NGUONG_THEO_BACKEND
    float nguong = layGiaTriSoThucJson(body, "distanceThresholdCm");
    if (nguong > 0) nguongPhatHienXeCm = nguong;
#endif
    long antoan = layGiaTriSoJson(body, "barrierSafetyTimeoutMs");
    long choDuyet = layGiaTriSoJson(body, "waitForBackendTimeoutMs");
    long treDong = layGiaTriSoJson(body, "barrierCloseDelayMs");

    if (antoan > 0) timeoutAnToanMoBarrierMs = (unsigned long)antoan;
    if (choDuyet > 0) timeoutChoDuyetBeMs = (unsigned long)choDuyet;
    if (treDong > 0) treDongBarrierSauKhiQuaMs = (unsigned long)treDong;

    Serial.println("Da tai cau hinh gate tu backend:");
    Serial.print("  nguongPhatHienXeCm = "); Serial.println(nguongPhatHienXeCm);
    Serial.print("  timeoutAnToanMoBarrierMs = "); Serial.println(timeoutAnToanMoBarrierMs);
    Serial.print("  timeoutChoDuyetBeMs = "); Serial.println(timeoutChoDuyetBeMs);
    Serial.print("  treDongBarrierSauKhiQuaMs = "); Serial.println(treDongBarrierSauKhiQuaMs);
  } else {
    Serial.print("Khong tai duoc cau hinh gate (HTTP ");
    Serial.print(maHttp);
    Serial.println("), dung gia tri mac dinh/fallback hien tai.");
  }

  http.end();
}

void datVeRanh(Cong &cong) {
  cong.trangThai = CONG_RANH;
  cong.choKhachVangLai = false;
  cong.uidDangCho = "";
  cong.sessionIdDuocDuyet = "";
  cong.servoDaMo = false;
  cong.xeDaVaoDuoiCamBien = false;
  cong.thoiDiemBatDauXeRoiCamBien = 0;
  cong.choPhienTre = false;
}

// Lenh BE gui ve cho 1 cong: OPEN (cho xe qua) hoac DENY (tu choi luot quet dang cho).
void xuLyLenhCong(Cong &cong, const String &noiDung) {
  String action = layGiaTriJson(noiDung, "action");

  if (action == "OPEN") {
    // Nhan ca khi RANH: bao ve xac nhan tay tren web / khach vang lai vua chuyen khoan SePay xong
    if (cong.trangThai == CONG_DANG_MO && cong.choPhienTre) {
      // BE duyet xong luot ma bao ve da mo khan cap - gan phien de BE biet barrier dong luc nao
      cong.choPhienTre = false;
      cong.sessionIdDuocDuyet = layIdJson(noiDung, "sessionId");
      Serial.print(cong.ten);
      Serial.print(": da mo khan cap, gan phien BE vua duyet, sessionId=");
      Serial.println(cong.sessionIdDuocDuyet);
      return;
    }
    if (cong.trangThai == CONG_DANG_MO) {
      Serial.print(cong.ten);
      Serial.println(": dang mo cho xe khac, bo qua lenh OPEN");
      return;
    }
    cong.sessionIdDuocDuyet = layIdJson(noiDung, "sessionId");
    cong.trangThai = CONG_DANG_MO;
    Serial.print(cong.ten);
    Serial.print(": BE cho phep mo barrier, sessionId=");
    Serial.println(cong.sessionIdDuocDuyet);
    return;
  }

  if (action == "DENY") {
    String cardUid = layGiaTriJson(noiDung, "cardUid");
    // Chi huy dung luot dang cho - DENY tre cua 1 luot cu khong duoc huy luot quet moi
    if (cong.trangThai == CONG_CHO_DUYET && cardUid == cong.uidDangCho) {
      Serial.print(cong.ten);
      Serial.print(": BE tu choi (");
      Serial.print(layGiaTriJson(noiDung, "reason"));
      Serial.println(") - ve trang thai RANH, khach co the quet lai");
      datVeRanh(cong);
    }
  }
}

void xuLyTinNhanMqtt(char *topic, byte *payload, unsigned int length) {
  String noiDung;
  for (unsigned int i = 0; i < length; i++) noiDung += (char)payload[i];

  Serial.print("[MQTT nhan] ");
  Serial.print(topic);
  Serial.print(" -> ");
  Serial.println(noiDung);

  String tenTopic = String(topic);
  if (tenTopic == TOPIC_ENTRY_BARRIER_COMMAND) {
    xuLyLenhCong(congVao, noiDung);
  } else if (tenTopic == TOPIC_EXIT_BARRIER_COMMAND) {
    xuLyLenhCong(congRa, noiDung);
  } else if (tenTopic == TOPIC_PARKING_SLOTS) {
    apDungSoChoTuBe(layGiaTriSoJson(noiDung, "totalSlots"),
                    layGiaTriSoJson(noiDung, "occupiedSlots"),
                    layGiaTriSoJson(noiDung, "availableSlots"));
  }
}

void ketNoiWifi() {
  Serial.print("Dang ket noi WiFi: ");
  Serial.println(ssid);
  WiFi.begin(ssid, password);
  unsigned long batDau = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - batDau < THOI_GIAN_CHO_WIFI_MS) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi da ket noi, IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("WiFi ket noi that bai, se thu lai trong loop().");
  }
}

// Trong loop() KHONG duoc cho WiFi kieu while/delay: moi lan mat WiFi se chan loop() 8s, dau doc
// RFID gan nhu khong duoc quet nen quet the "khong an". Chi goi reconnect roi di tiep.
unsigned long lanThuWifiCuoi = 0;
void dambaoWifiKetNoi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (millis() - lanThuWifiCuoi < CHU_KY_THU_LAI_WIFI_MS) return;
  lanThuWifiCuoi = millis();
  Serial.println("WiFi dang mat ket noi - thu ket noi lai (khong chan loop)");
  WiFi.reconnect();
}

void dambaoMqttKetNoi() {
  if (mqttClient.connected()) return;
  if (WiFi.status() != WL_CONNECTED) return; // chua co WiFi thi connect chi ton thoi gian cho
  if (millis() - lanThuMqttCuoi < CHU_KY_THU_LAI_MQTT_MS) return;
  lanThuMqttCuoi = millis();

  Serial.print("Dang ket noi MQTT broker ");
  Serial.print(mqttServer);
  String clientId = "unipark-esp32-" + String(random(0xffff), HEX);
  // LWT: board mat dien/mat mang thi broker tu dat "offline" (retained) cho Super Mini bao loa
  if (mqttClient.connect(clientId.c_str(), mqttUser, mqttPass, TOPIC_DEVICE_STATUS, 1, true,
                         "offline")) {
    Serial.println(" -> thanh cong.");
    mqttClient.publish(TOPIC_DEVICE_STATUS, "online", true);
    congVao.trangThaiDaBao = -1; // bao lai trang thai 2 cong ngay sau khi ket noi
    congRa.trangThaiDaBao = -1;
    mqttClient.subscribe(TOPIC_ENTRY_BARRIER_COMMAND);
    mqttClient.subscribe(TOPIC_EXIT_BARRIER_COMMAND);
    mqttClient.subscribe(TOPIC_PARKING_SLOTS); // retained -> nhan ngay so cho hien tai
  } else {
    Serial.print(" -> that bai, rc=");
    Serial.println(mqttClient.state());
    // rc=4: sai user/pass, rc=5: broker tu choi (chua dang nhap) - kiem tra mqttUser/mqttPass
  }
}

String docUID(MFRC522 &rfid) {
  String uid = "";
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (rfid.uid.uidByte[i] < 0x10) uid += "0";
    uid += String(rfid.uid.uidByte[i], HEX);
  }
  uid.toUpperCase();
  return uid;
}

void inPinMapping() {
  Serial.println("Pin mapping RFID/ESP32:");
  Serial.print("CONG VAO: SS=");
  Serial.print(SS_VAO);
  Serial.print(", RST=");
  Serial.println(RST_VAO);
  Serial.print("CONG RA: SS=");
  Serial.print(SS_RA);
  Serial.print(", RST=");
  Serial.println(RST_RA);
  Serial.print("SPI: SCK=");
  Serial.print(SPI_SCK);
  Serial.print(", MISO=");
  Serial.print(SPI_MISO);
  Serial.print(", MOSI=");
  Serial.println(SPI_MOSI);
  Serial.print("Nut khach vang lai: VAO=GPIO");
  Serial.print(BTN_KHACH_VANG_LAI_VAO);
  Serial.print(", RA=GPIO");
  Serial.println(BTN_KHACH_VANG_LAI_RA);
}

void boChonTatCaRfid() {
  digitalWrite(SS_VAO, HIGH);
  digitalWrite(SS_RA, HIGH);
  delayMicroseconds(5);
}

// Version hop le gom ca chip clone pho bien (0x88/0x18/0x82/0xB2/0x12) - van doc the binh thuong.
bool versionRfidHopLe(byte v) {
  return v == 0x88 || v == 0x18 || v == 0x82 || v == 0xB2 || v == 0x90 || v == 0x91 ||
         v == 0x92 || v == 0x12;
}

// Thu vien MFRC522 tu keo SS xuong/len trong moi lan doc ghi thanh ghi - khong tu dieu khien SS
// bang tay o day (lam vay de lech trang thai SS giua 2 dau doc chung bus).
byte inPhienBanRfid(const char *label, MFRC522 &rfid, int ssPin) {
  boChonTatCaRfid();
  byte version = rfid.PCD_ReadRegister(MFRC522::VersionReg);

  Serial.print("RFID ");
  Serial.print(label);
  Serial.print(" version: 0x");
  if (version < 0x10) Serial.print("0");
  Serial.println(version, HEX);

  if (!versionRfidHopLe(version)) {
    Serial.print("CANH BAO: RFID ");
    Serial.print(label);
    Serial.println(" khong phan hoi hop le.");
    Serial.print("Kiem tra day SDA/SS=");
    Serial.print(ssPin);
    Serial.println(", SCK=18, MOSI=23, MISO=19, RST, 3.3V, GND.");
  }

  return version;
}

// ===== Dien thoai Android lam the (HCE) =====
// SELECT ung dung UniPark+ tren dien thoai. AID phai khop PHONE_HCE_AID o backend va aid-filter
// trong app (modules/unipark-hce).
const byte HCE_SELECT_UNIPARK[] = {0x00, 0xA4, 0x04, 0x00, 0x08, 0xF0, 0x55, 0x4E,
                                   0x49, 0x50, 0x41, 0x52, 0x4B, 0x00};
const byte HCE_PHIEN_BAN = 0x01;
const byte HCE_DO_DAI_MA = 16;
// Android danh thuc app co the mat vai tram ms (lan dau) - cho lau hon nhieu so voi 25ms mac dinh
const uint16_t HCE_TIMEOUT_KHUNG_MS = 500;
const byte HCE_SO_LAN_WTX_TOI_DA = 10;

// ISO/IEC 14443-3: UID 4 byte bat dau 0x08 la "random ID" - dien thoai phat UID moi moi lan cham
// nen khong dung lam the duoc. The RFID that khong bao gio co UID dang nay.
bool laUidNgauNhien(MFRC522 &rfid) {
  return rfid.uid.size == 4 && rfid.uid.uidByte[0] == 0x08;
}

bool laThietBiIsoDep(MFRC522 &rfid) {
  return (rfid.uid.sak & 0x24) == 0x20;
}

// Gui 1 khung ISO 14443-4 (PCB + du lieu, chua CRC) roi nhan khung tra loi (da bo CRC). Tu viet
// thay TCL_Transceive cua thu vien vi thu vien chi cho 36ms - khong du cho dien thoai.
// Che do chong nhieu RIENG tung dau doc, tu bat khi dau doc do bao "nhan xong" voi 0 byte (xung
// nhieu - gap o module clone chip 0x82 cong ra). Dau doc khong nhieu giu cai dat goc cua chip:
// bat RxNoErr/RxWait cho dau doc vao lam no lo phan hoi rat nhanh cua dien thoai.
bool chongNhieuVao = false;
bool chongNhieuRa = false;

bool &coChongNhieu(MFRC522 &rfid) {
  return &rfid == &rfidRa ? chongNhieuRa : chongNhieuVao;
}

// Chan doan khung gan nhat (in ra khi RATS loi): so byte that su nhan, ErrorReg, 4 byte dau
byte hceSoByteNhan = 0;
byte hceErrorReg = 0;
byte hceByteDau[4] = {0, 0, 0, 0};

MFRC522::StatusCode guiKhungIsoDep(MFRC522 &rfid, const byte *khung, byte doDai, byte *traLoi,
                                   byte *doDaiTraLoi, uint16_t timeoutMs) {
  hceSoByteNhan = 0;
  hceErrorReg = 0;
  byte guiDi[64];
  if (doDai + 2 > (int)sizeof(guiDi)) return MFRC522::STATUS_NO_ROOM;
  memcpy(guiDi, khung, doDai);
  MFRC522::StatusCode trangThai = rfid.PCD_CalculateCRC(guiDi, doDai, &guiDi[doDai]);
  if (trangThai != MFRC522::STATUS_OK) return trangThai;
  doDai += 2;

  // CRC tinh bang phan mem o tren - tat CRC phan cung neu PPS cua thu vien da bat
  rfid.PCD_ClearRegisterBitMask(MFRC522::TxModeReg, 0x80);
  rfid.PCD_ClearRegisterBitMask(MFRC522::RxModeReg, 0x80);
  // Chong nhieu (chi dau doc da tung bat nhieu): RxNoErr bo qua "khung" rac duoi 4 bit va nghe
  // tiep; RxWait 8 nhip tat bo thu ngay sau khi phat. Con lai giu mac dinh cua chip.
  bool &chongNhieu = coChongNhieu(rfid);
  if (chongNhieu) {
    rfid.PCD_SetRegisterBitMask(MFRC522::RxModeReg, 0x08);
    rfid.PCD_WriteRegister(MFRC522::RxSelReg, 0x88);
  } else {
    rfid.PCD_ClearRegisterBitMask(MFRC522::RxModeReg, 0x08);
    rfid.PCD_WriteRegister(MFRC522::RxSelReg, 0x84);
  }

  // Timer phan cung: 25us moi nhip (TPrescaler 0xA9 dat trong PCD_Init), toi da 0xFFFF nhip
  uint32_t soNhip = (uint32_t)timeoutMs * 40;
  if (soNhip > 0xFFFF) soNhip = 0xFFFF;
  rfid.PCD_WriteRegister(MFRC522::TReloadRegH, (byte)(soNhip >> 8));
  rfid.PCD_WriteRegister(MFRC522::TReloadRegL, (byte)(soNhip & 0xFF));

  rfid.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Idle);
  rfid.PCD_WriteRegister(MFRC522::ComIrqReg, 0x7F);
  rfid.PCD_WriteRegister(MFRC522::FIFOLevelReg, 0x80);
  rfid.PCD_WriteRegister(MFRC522::FIFODataReg, doDai, guiDi);
  rfid.PCD_WriteRegister(MFRC522::BitFramingReg, 0x00);
  rfid.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Transceive);
  rfid.PCD_SetRegisterBitMask(MFRC522::BitFramingReg, 0x80);  // StartSend

  MFRC522::StatusCode ketQua = MFRC522::STATUS_TIMEOUT;
  unsigned long hanChot = millis() + timeoutMs + 50;
  byte soLanNgheLai = 0;
  while (millis() < hanChot) {
    byte irq = rfid.PCD_ReadRegister(MFRC522::ComIrqReg);
    if (irq & 0x30) {  // RxIRq | IdleIRq: da nhan xong
      // Xong ma FIFO rong = nhieu, khong phai phan hoi -> nghe lai (khong phat lai) cho toi het han,
      // va bat chong nhieu cho dau doc nay tu khung sau
      bool rong = (rfid.PCD_ReadRegister(MFRC522::FIFOLevelReg) & 0x7F) == 0;
      if (rong && soLanNgheLai < 10) {
        soLanNgheLai++;
        if (!chongNhieu) {
          chongNhieu = true;
          Serial.println(&rfid == &rfidRa ? "[HCE] Bat che do chong nhieu cho dau doc CONG RA"
                                          : "[HCE] Bat che do chong nhieu cho dau doc CONG VAO");
        }
        rfid.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Idle);
        rfid.PCD_WriteRegister(MFRC522::ComIrqReg, 0x7F);
        rfid.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Receive);
        continue;
      }
      ketQua = MFRC522::STATUS_OK;
      break;
    }
    if (irq & 0x01) break;  // het gio timer phan cung
    yield();
  }
  if (soLanNgheLai > 0) {
    Serial.print("[HCE] Bo qua ");
    Serial.print(soLanNgheLai);
    Serial.println(" xung nhieu truoc phan hoi");
  }

  // Tra timer ve 25ms cho cac lenh cua thu vien (PCD_Init)
  rfid.PCD_WriteRegister(MFRC522::TReloadRegH, 0x03);
  rfid.PCD_WriteRegister(MFRC522::TReloadRegL, 0xE8);
  if (ketQua != MFRC522::STATUS_OK) return ketQua;

  hceErrorReg = rfid.PCD_ReadRegister(MFRC522::ErrorReg);
  byte n = rfid.PCD_ReadRegister(MFRC522::FIFOLevelReg) & 0x7F;
  hceSoByteNhan = n;
  if (n > 0 && n <= *doDaiTraLoi) {
    rfid.PCD_ReadRegister(MFRC522::FIFODataReg, n, traLoi, 0);
    for (byte i = 0; i < 4; i++) hceByteDau[i] = i < n ? traLoi[i] : 0;
  }
  if (hceErrorReg & 0x13) return MFRC522::STATUS_ERROR;  // BufferOvfl | ParityErr | ProtocolErr
  if (n < 3 || n > *doDaiTraLoi) return MFRC522::STATUS_NO_ROOM;

  byte crc[2];
  trangThai = rfid.PCD_CalculateCRC(traLoi, n - 2, crc);
  if (trangThai != MFRC522::STATUS_OK) return trangThai;
  if (traLoi[n - 2] != crc[0] || traLoi[n - 1] != crc[1]) return MFRC522::STATUS_CRC_WRONG;
  *doDaiTraLoi = n - 2;
  return MFRC522::STATUS_OK;
}

// Gui 1 APDU trong khung I (khong CID - chuan cho phep khi CID=0), tu tra loi cac goi xin them gio
// S(WTX) cua dien thoai. Tra ve true + phan hoi APDU (gom SW1 SW2).
bool guiApduIsoDep(MFRC522 &rfid, bool &soKhoi, const byte *apdu, byte doDaiApdu, byte *phanHoi,
                   byte &doDaiPhanHoi) {
  byte khung[64];
  if (doDaiApdu + 1 > (int)sizeof(khung)) return false;
  khung[0] = 0x02 | (soKhoi ? 0x01 : 0x00);
  memcpy(&khung[1], apdu, doDaiApdu);
  byte doDaiKhung = doDaiApdu + 1;

  for (byte lan = 0; lan <= HCE_SO_LAN_WTX_TOI_DA; lan++) {
    byte nhan[64];
    byte doDaiNhan = sizeof(nhan);
    MFRC522::StatusCode trangThai =
        guiKhungIsoDep(rfid, khung, doDaiKhung, nhan, &doDaiNhan, HCE_TIMEOUT_KHUNG_MS);
    if (trangThai != MFRC522::STATUS_OK) {
      Serial.print("[HCE] Khong nhan duoc phan hoi: ");
      Serial.println(MFRC522::GetStatusCodeName(trangThai));
      return false;
    }

    byte pcb = nhan[0];
    byte viTri = 1 + ((pcb & 0x08) ? 1 : 0);  // bo qua CID neu dien thoai co gui
    if ((pcb & 0xF7) == 0xF2) {
      // S(WTX): dien thoai xin them gio - tra lai dung WTXM roi cho tiep
      if (doDaiNhan <= viTri) return false;
      khung[0] = 0xF2;
      khung[1] = nhan[viTri] & 0x3F;
      doDaiKhung = 2;
      Serial.println("[HCE] Dien thoai xin them gio (WTX)");
      continue;
    }
    if ((pcb & 0xE2) == 0x02) {
      // Khung I tra loi; phan hoi cua UniPark+ ngan nen khong co noi khung (chaining)
      if (pcb & 0x04) viTri++;  // NAD
      if ((pcb & 0x10) || doDaiNhan < viTri || doDaiNhan - viTri > doDaiPhanHoi) return false;
      doDaiPhanHoi = doDaiNhan - viTri;
      memcpy(phanHoi, &nhan[viTri], doDaiPhanHoi);
      soKhoi = !soKhoi;
      return true;
    }
    Serial.print("[HCE] Khung tra loi khong mong doi, PCB=0x");
    Serial.println(pcb, HEX);
    return false;
  }
  return false;
}

// Do khuech dai thu khi noi chuyen voi dien thoai: lan dau giu muc dang dung (MAX - can cho the
// yeu), lan sau ha dan - dien thoai dat sat cho tin hieu rat manh, gain MAX lam bo thu bao hoa
// va nghe cut ATS.
const byte MUC_GAIN_HCE[] = {MFRC522::RxGain_max, MFRC522::RxGain_43dB, MFRC522::RxGain_38dB,
                             MFRC522::RxGain_33dB};

// Tat song mot nhip de dien thoai ve trang thai ban dau roi chon lai. Bat buoc truoc khi gui RATS
// lan nua: neu dien thoai DA gui ATS (ma ta nghe meo) no dang o che do ISO-DEP va bo qua RATS moi.
bool chonLaiDienThoai(MFRC522 &rfid) {
  rfid.PCD_AntennaOff();
  delay(15);
  rfid.PCD_AntennaOn();
  delay(10);
  byte atqa[2];
  byte doDai = sizeof(atqa);
  rfid.PICC_WakeupA(atqa, &doDai);
  return rfid.PICC_ReadCardSerial() && laThietBiIsoDep(rfid);
}

// Mo kenh ISO 14443-4: gui RATS (FSD 64 byte, CID 0), nhan ATS da kiem CRC + do dai. Giu
// 106 kbps (khong PPS) - doi toc do tren MFRC522 hay mat ket noi. Gain da ha (neu co) duoc giu
// cho ca phien APDU, ketThucIsoDep tra ve MAX.
bool moKenhIsoDep(MFRC522 &rfid) {
  byte rats[] = {0xE0, 0x50};
  for (byte lan = 0; lan < sizeof(MUC_GAIN_HCE); lan++) {
    if (lan > 0) {
      rfid.PCD_SetAntennaGain(MUC_GAIN_HCE[lan]);
      if (!chonLaiDienThoai(rfid)) {
        Serial.println("[HCE] Chon lai dien thoai khong duoc - dien thoai da roi khoi dau doc?");
        return false;
      }
    }
    byte ats[64];
    byte doDai = sizeof(ats);
    MFRC522::StatusCode trangThai = guiKhungIsoDep(rfid, rats, sizeof(rats), ats, &doDai, 50);
    // Byte dau cua ATS (TL) = do dai ATS khong tinh CRC - lech la khung loi, khong dung
    if (trangThai == MFRC522::STATUS_OK && doDai >= 1 && ats[0] == doDai) {
      // Cho SFGT neu thiet bi yeu cau (TB1 co trong T0 bit 0x20): 2^SFGI x 302us, toi da ~80ms
      if (doDai >= 2 && (ats[1] & 0x20)) {
        byte viTriTb1 = (ats[1] & 0x10) ? 3 : 2;
        if (viTriTb1 < doDai) {
          byte sfgi = ats[viTriTb1] & 0x0F;
          if (sfgi > 0 && sfgi < 15) delayMicroseconds((uint32_t)302 << (sfgi > 8 ? 8 : sfgi));
        }
      }
      if (lan > 0) {
        Serial.print("[HCE] Mo kenh duoc sau khi ha gain (muc ");
        Serial.print(lan);
        Serial.println(")");
      }
      return true;
    }
    Serial.print("[HCE] RATS loi lan ");
    Serial.print(lan + 1);
    Serial.print(": ");
    Serial.print(MFRC522::GetStatusCodeName(trangThai));
    Serial.print(" | nhan ");
    Serial.print(hceSoByteNhan);
    Serial.print(" byte [");
    for (byte i = 0; i < 4 && i < hceSoByteNhan; i++) {
      if (hceByteDau[i] < 0x10) Serial.print("0");
      Serial.print(hceByteDau[i], HEX);
      if (i + 1 < hceSoByteNhan && i < 3) Serial.print(" ");
    }
    Serial.print("] ErrorReg=0x");
    Serial.print(hceErrorReg, HEX);
    Serial.print(" chip=0x");
    Serial.println(rfid.PCD_ReadRegister(MFRC522::VersionReg), HEX);
  }
  return false;
}

// Hoi ung dung UniPark+ tren thiet bi vua cham. DIEN_THOAI_CO_MA: maLuot = 32 ky tu hex.
KetQuaDienThoai docDienThoai(MFRC522 &rfid, String &maLuot) {
  if (!laThietBiIsoDep(rfid)) {
    return KHONG_PHAI_DIEN_THOAI;  // the Mifare thuong khong noi ISO 14443-4
  }
  bool uidNgauNhien = laUidNgauNhien(rfid);
  if (!moKenhIsoDep(rfid)) {
    // The ngan hang/the sinh vien UID co dinh ma loi RATS: van di luong UID nhu ban cu
    return uidNgauNhien ? DIEN_THOAI_MAT_KET_NOI : KHONG_PHAI_DIEN_THOAI;
  }

  byte apdu[sizeof(HCE_SELECT_UNIPARK)];
  memcpy(apdu, HCE_SELECT_UNIPARK, sizeof(apdu));
  byte phanHoi[48];
  byte doDai = sizeof(phanHoi);
  bool soKhoi = false;
  unsigned long batDau = millis();
  bool coPhanHoi = guiApduIsoDep(rfid, soKhoi, apdu, sizeof(apdu), phanHoi, doDai);

  Serial.print("[HCE] SELECT UniPark+: ");
  if (coPhanHoi && doDai >= 2) {
    Serial.print("SW=");
    if (phanHoi[doDai - 2] < 0x10) Serial.print("0");
    Serial.print(phanHoi[doDai - 2], HEX);
    if (phanHoi[doDai - 1] < 0x10) Serial.print("0");
    Serial.print(phanHoi[doDai - 1], HEX);
  } else {
    Serial.print("khong phan hoi");
  }
  Serial.print(" sau ");
  Serial.print(millis() - batDau);
  Serial.println("ms");

  bool hopLe = coPhanHoi && doDai == 1 + HCE_DO_DAI_MA + 2 && phanHoi[0] == HCE_PHIEN_BAN &&
               phanHoi[doDai - 2] == 0x90 && phanHoi[doDai - 1] == 0x00;
  if (hopLe) {
    const char *HEX_CHU = "0123456789abcdef";
    maLuot = "";
    for (byte i = 1; i <= HCE_DO_DAI_MA; i++) {
      maLuot += HEX_CHU[phanHoi[i] >> 4];
      maLuot += HEX_CHU[phanHoi[i] & 0x0F];
    }
    return DIEN_THOAI_CO_MA;
  }
  // 6A82: thiet bi khong co ung dung UniPark+ dang bat (the ngan hang, dien thoai chua bam quet)
  return uidNgauNhien ? DIEN_THOAI_CHUA_BAT_QUET : KHONG_PHAI_DIEN_THOAI;
}

// Ket thuc phien ISO 14443-4 (S-DESELECT) truoc khi HaltA - de thiet bi nhan lai lan cham sau.
// Luon tra gain ve MAX (moKenhIsoDep co the da ha) - the RFID yeu can gain MAX moi doc on dinh.
void ketThucIsoDep(MFRC522 &rfid) {
  if (laThietBiIsoDep(rfid)) {
    byte deselect[] = {0xC2};
    byte nhan[8];
    byte doDaiNhan = sizeof(nhan);
    guiKhungIsoDep(rfid, deselect, sizeof(deselect), nhan, &doDaiNhan, 50);
  }
  rfid.PCD_SetAntennaGain(MFRC522::RxGain_max);
  // Mac dinh cua chip cho lan quet the sau (PICC_IsNewCardPresent tu xoa RxNoErr trong RxModeReg)
  rfid.PCD_WriteRegister(MFRC522::RxSelReg, 0x84);
}

String inThongTinThe(const char *label, MFRC522 &rfid) {
  String uid = docUID(rfid);
  MFRC522::PICC_Type loaiThe = rfid.PICC_GetType(rfid.uid.sak);

  Serial.print("RFID phat hien the tai ");
  Serial.println(label);
  Serial.print("ID the / UID: ");
  Serial.println(uid);
  Serial.print("Loai the: ");
  Serial.println(rfid.PICC_GetTypeName(loaiThe));

  return uid;
}

void khoiTaoBusRfid() {
  pinMode(SS_VAO, OUTPUT);
  pinMode(SS_RA, OUTPUT);
  pinMode(RST_VAO, OUTPUT);
  pinMode(RST_RA, OUTPUT);

  digitalWrite(SS_VAO, HIGH);
  digitalWrite(SS_RA, HIGH);
  digitalWrite(RST_VAO, HIGH);
  digitalWrite(RST_RA, HIGH);

  SPI.begin(SPI_SCK, SPI_MISO, SPI_MOSI);
  delay(50);
}

void khoiTaoDauDocRfid(const char *label, MFRC522 &rfid, int ssPin) {
  boChonTatCaRfid();
  rfid.PCD_Init();
  delay(50);
  rfid.PCD_AntennaOn();
  // Module clone (version 0x18/0x82/0x88...) bat song yeu o gain mac dinh - de MAX moi doc on dinh
  rfid.PCD_SetAntennaGain(MFRC522::RxGain_max);
  inPhienBanRfid(label, rfid, ssPin);
}

bool coTinHieuTheRfid(MFRC522 &rfid) {
  boChonTatCaRfid();
  return rfid.PICC_IsNewCardPresent();
}

// Day RFID long/chap chon (hoac nhieu tu servo) lam dau doc mat cau hinh - cu 5s kiem tra
// VersionReg, loi thi khoi tao lai thay vi im lang khong doc duoc the cho toi luc reset board.
void kiemTraSucKhoeRfid() {
  static unsigned long lanKiemTraCuoi = 0;
  if (millis() - lanKiemTraCuoi < CHU_KY_KIEM_TRA_RFID_MS) return;
  lanKiemTraCuoi = millis();

  boChonTatCaRfid();
  if (!versionRfidHopLe(rfidVao.PCD_ReadRegister(MFRC522::VersionReg))) {
    Serial.println("RFID CONG VAO mat ket noi - khoi tao lai");
    khoiTaoDauDocRfid("CONG VAO", rfidVao, SS_VAO);
  }
  if (!versionRfidHopLe(rfidRa.PCD_ReadRegister(MFRC522::VersionReg))) {
    Serial.println("RFID CONG RA mat ket noi - khoi tao lai");
    khoiTaoDauDocRfid("CONG RA", rfidRa, SS_RA);
  }
}

// LED 4 so = so cho trong; LED o do sang theo so xe trong bai (toi da SO_LED_O_DO den).
void capNhatHienThiSoCho() {
  display.showNumberDec(constrain(soChoTrong, 0, 9999), false);
  for (int i = 0; i < SO_LED_O_DO; i++) {
    digitalWrite(ledPins[i], i < soXeTrongBai ? HIGH : LOW);
  }
}

void apDungSoChoTuBe(long tong, long soXe, long trong) {
  if (tong < 0 || soXe < 0 || trong < 0) {
    Serial.println("Ban tin so cho tu BE thieu truong, bo qua");
    return;
  }
  bool doi = !daDongBoSoChoTuBe || tong != tongSoCho || soXe != soXeTrongBai ||
             trong != soChoTrong;
  tongSoCho = tong;
  soXeTrongBai = soXe;
  soChoTrong = trong;
  daDongBoSoChoTuBe = true;
  capNhatHienThiSoCho();
  if (doi) {
    Serial.print("Dong bo so cho tu BE: trong ");
    Serial.print(soChoTrong);
    Serial.print("/");
    Serial.print(tongSoCho);
    Serial.print(" (xe trong bai: ");
    Serial.print(soXeTrongBai);
    Serial.println(")");
  }
}

// BE dang day so cho thi KHONG tu cong/tru - BE da tinh xe nay luc mo/dong phien va se gui so moi.
bool dangDongBoVoiBe() {
  return daDongBoSoChoTuBe && mqttClient.connected();
}

// Barrier vua dong sau khi xe qua. Chi tu dem khi mat ket noi BE (vd mo bang nut khan cap luc
// rot mang) - co mang lai thi ban tin retained/30s cua BE se ghi de ve so dung.
void ghiNhanXeQuaCong(bool laCongVao) {
  if (dangDongBoVoiBe()) {
    Serial.println("So cho do BE cap nhat (MQTT unipark/parking/slots)");
    return;
  }
  soXeTrongBai = constrain(soXeTrongBai + (laCongVao ? 1 : -1), 0, tongSoCho);
  soChoTrong = tongSoCho - soXeTrongBai;
  capNhatHienThiSoCho();
  Serial.print("Mat ket noi BE - tu dem so cho trong: ");
  Serial.println(soChoTrong);
}

// Lay so cho 1 lan luc boot - phong khi broker lam rot ban tin retained.
void taiSoChoTuBackend() {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.begin(String(backendBaseUrl) + "/vehicle-checkin/slots");
  http.setTimeout(5000);
  int maHttp = http.GET();
  if (maHttp == 200) {
    String body = http.getString();
    apDungSoChoTuBe(layGiaTriSoJson(body, "totalSlots"), layGiaTriSoJson(body, "occupiedSlots"),
                    layGiaTriSoJson(body, "availableSlots"));
  } else {
    Serial.print("Khong tai duoc so cho tu BE (HTTP ");
    Serial.print(maHttp);
    Serial.println(") - cho ban tin MQTT");
  }
  http.end();
}

// Buoc 1: chi xin BE cho phep, KHONG tu mo barrier. Dung chung cho quet the that, lenh debug
// Serial va ca 2 cong.
void batDauChoDuyet(Cong &cong, const String &uid) {
  if (cong.trangThai != CONG_RANH) {
    Serial.print(cong.ten);
    Serial.println(" dang ban, bo qua luot quet nay.");
    return;
  }
  // Cong vao: bai day thi tu choi ngay tai cho. Cong ra luon hoi BE - bo dem cuc bo co the lech
  // (vd ESP32 vua khoi dong lai trong khi bai van con xe) nen khong dung no de chan xe ra.
  if (cong.laCongVao && soChoTrong <= 0) {
    Serial.println("Bai da day, tu choi ngay khong can hoi BE");
    guiSuKienCong(cong, "LOT_FULL");
    return;
  }

  cong.trangThai = CONG_CHO_DUYET;
  cong.uidDangCho = uid;
  cong.thoiDiemBatDauChoDuyet = millis();
  guiMqtt(cong.topicRfid, "{\"cardUid\":\"" + uid + "\"}");
}

// Dien thoai Android da dua ma luot cham: xin BE duyet giong the. cardUid la UID tam
// "HCE-<8 ky tu dau cua ma>" de DENY khop dung luot. Khong tu chan khi bai day nhu the - BE tra
// LOT_FULL de app bao ro cho khach.
void batDauChoDuyetDienThoai(Cong &cong, const String &maLuot) {
  if (cong.trangThai != CONG_RANH) {
    Serial.print(cong.ten);
    Serial.println(" dang ban, bo qua luot cham dien thoai nay.");
    return;
  }
  String uidCho = "HCE-" + maLuot.substring(0, 8);
  uidCho.toUpperCase();

  cong.trangThai = CONG_CHO_DUYET;
  cong.uidDangCho = uidCho;
  cong.thoiDiemBatDauChoDuyet = millis();

  // Khong in ma luot cham ra Serial (giong backend khong ghi ma ra log)
  Serial.print("[MQTT gui] ");
  Serial.print(cong.topicRfid);
  Serial.print(" -> dien thoai ");
  Serial.println(uidCho);
  String payload = "{\"cardUid\":\"" + uidCho + "\",\"phoneToken\":\"" + maLuot + "\"}";
  if (mqttClient.connected()) {
    mqttClient.publish(cong.topicRfid, payload.c_str());
  } else {
    Serial.println("CANH BAO: MQTT chua ket noi, khong gui duoc luot cham dien thoai.");
  }
}

// Buoc 2 (goi lien tuc trong loop() khi cong DANG_MO): mo barrier 1 lan, doi HC-SR04 xac nhan
// xe da qua het roi moi dong - khong dung delay() cung.
void xuLyCongDangMo(Cong &cong) {
  if (!cong.servoDaMo) {
    cong.servo->write(cong.gocMo);
    cong.servoDaMo = true;
    cong.xeDaVaoDuoiCamBien = false;
    cong.thoiDiemBatDauXeRoiCamBien = 0;
    cong.thoiDiemMatEcho = 0;
    cong.soLanThayXe = 0;
    cong.thoiDiemMoBarrier = millis();
    Serial.print("Barrier ");
    Serial.print(cong.ten);
    Serial.println(": MO");
  }

  float khoangCach = docKhoangCach(cong.trigPin, cong.echoPin);
  bool coXe = khoangCach > 0 && khoangCach < nguongPhatHienXeCm;

  if (khoangCach > 0) cong.thoiDiemMatEcho = 0;
  else if (cong.thoiDiemMatEcho == 0) cong.thoiDiemMatEcho = millis();
  bool matEchoDuLau = cong.thoiDiemMatEcho != 0 &&
                      millis() - cong.thoiDiemMatEcho >= THOI_GIAN_MAT_ECHO_COI_NHU_TRONG_MS;

  if (millis() - cong.lanLogCamBienCuoi >= CHU_KY_LOG_CAM_BIEN_MS) {
    cong.lanLogCamBienCuoi = millis();
    Serial.print("HC-SR04 ");
    Serial.print(cong.ten);
    Serial.print(": ");
    if (khoangCach > 0) {
      Serial.print(khoangCach, 1);
      Serial.print("cm");
    } else {
      Serial.print("khong co echo");
    }
    Serial.println(coXe ? " -> CO XE" : "");
  }

  if (!coXe) cong.soLanThayXe = 0;
  else if (cong.soLanThayXe < SO_LAN_XAC_NHAN_CO_XE) cong.soLanThayXe++;

  if (!cong.xeDaVaoDuoiCamBien && cong.soLanThayXe >= SO_LAN_XAC_NHAN_CO_XE) {
    cong.xeDaVaoDuoiCamBien = true;
    Serial.print("HC-SR04 ");
    Serial.print(cong.ten);
    Serial.println(": phat hien xe duoi cam bien");
  }

  // Het bi che = do duoc khoang cach >= nguong. Mat echo chi tinh la trong khi keo dai.
  bool dangHetBiChe =
      cong.xeDaVaoDuoiCamBien && !coXe && (khoangCach > 0 || matEchoDuLau);

  if (dangHetBiChe) {
    if (cong.thoiDiemBatDauXeRoiCamBien == 0) {
      cong.thoiDiemBatDauXeRoiCamBien = millis();
      Serial.print("HC-SR04 ");
      Serial.print(cong.ten);
      Serial.println(": het bi che, bat dau dem tre truoc khi dong");
    }
  } else if (coXe && cong.thoiDiemBatDauXeRoiCamBien != 0) {
    Serial.print("HC-SR04 ");
    Serial.print(cong.ten);
    Serial.println(": lai phat hien vat can, huy dem tre");
    cong.thoiDiemBatDauXeRoiCamBien = 0;
  }

  bool duTreSauKhiQua =
      cong.thoiDiemBatDauXeRoiCamBien != 0 &&
      millis() - cong.thoiDiemBatDauXeRoiCamBien >= treDongBarrierSauKhiQuaMs;
  // Da thay xe thi chi dong theo duTreSauKhiQua - het gio an toan chi cho luot khong co xe toi
  bool quaThoiGianAnToan = !cong.xeDaVaoDuoiCamBien &&
                           !coXe && millis() - cong.thoiDiemMoBarrier > THOI_GIAN_CHO_XE_TOI_MS;

  bool duThoiGianMoToiThieu = millis() - cong.thoiDiemMoBarrier >= THOI_GIAN_MO_BARRIER;

  if ((!duTreSauKhiQua && !quaThoiGianAnToan) || !duThoiGianMoToiThieu) {
    return;
  }

  cong.servo->write(cong.gocDong);
  Serial.print(cong.ten);
  Serial.println(quaThoiGianAnToan && !duTreSauKhiQua
                      ? ": CANH BAO dong barrier do khong thay xe nao toi"
                      : ": da du tre sau khi xe qua, dong barrier");
  Serial.print("  Lan do cuoi: ");
  Serial.print(khoangCach, 1);
  Serial.print("cm (0 = khong echo), nguong ");
  Serial.print(nguongPhatHienXeCm, 1);
  Serial.println("cm");

  ghiNhanXeQuaCong(cong.laCongVao);

  // BE bo qua sessionId rong (mo bang nut khan cap) - van gui de log phia BE thay barrier da dong
  guiMqtt(cong.topicTrangThai,
          "{\"sessionId\":\"" + cong.sessionIdDuocDuyet + "\",\"state\":\"CLOSED\"}");

  datVeRanh(cong);
}

// Chay 1 vong cua may trang thai cho 1 cong: het han cho BE -> RANH, duoc duyet -> mo/dong.
void capNhatCong(Cong &cong) {
  unsigned long thoiGianCho =
      cong.choKhachVangLai ? THOI_GIAN_CHO_KHACH_VANG_LAI_MS : timeoutChoDuyetBeMs;
  if (cong.trangThai == CONG_CHO_DUYET && millis() - cong.thoiDiemBatDauChoDuyet > thoiGianCho) {
    Serial.print(cong.ten);
    Serial.println(": qua thoi gian cho BE phan hoi - huy yeu cau");
    // Luot khach vang lai het 90s thuong la dang cho chuyen khoan (QR van hien tren man) - khong
    // bao loi. Luot the/nut khan cap het gio moi la BE phan hoi cham.
    if (!cong.choKhachVangLai) guiSuKienCong(cong, "TIMEOUT");
    datVeRanh(cong);
  }

  if (cong.trangThai == CONG_DANG_MO) {
    xuLyCongDangMo(cong);
  }
}

// Doc 1 dau doc RFID: nhan the khi cong RANH, hoac khi dang cho luot khach vang lai (thanh vien
// lo bam nut) - khi do nhuong cho luong the, BE tu huy luot vang lai.
void quetTheCong(Cong &cong, MFRC522 &rfid) {
  bool coTheNhanThe = cong.trangThai == CONG_RANH ||
                      (cong.trangThai == CONG_CHO_DUYET && cong.choKhachVangLai);
  if (!coTheNhanThe || !coTinHieuTheRfid(rfid)) {
    return;
  }

  if (!rfid.PICC_ReadCardSerial()) {
    Serial.print("RFID phat hien the tai ");
    Serial.print(cong.ten);
    Serial.println(" nhung khong doc duoc UID");
  } else {
    String maLuot;
    KetQuaDienThoai dienThoai = docDienThoai(rfid, maLuot);
    if (dienThoai == DIEN_THOAI_CHUA_BAT_QUET) {
      Serial.print(cong.ten);
      Serial.println(": dien thoai chua bat quet - mo app UniPark+, bam \"Bat dau cham\" roi cham lai");
      guiSuKienCong(cong, "PHONE_NOT_READY");
    } else if (dienThoai == DIEN_THOAI_MAT_KET_NOI) {
      Serial.print(cong.ten);
      Serial.println(": khong noi chuyen duoc voi dien thoai (song yeu) - dat giua dau doc, giu yen roi cham lai");
      guiSuKienCong(cong, "PHONE_WEAK");
    } else {
      if (cong.choKhachVangLai) {
        Serial.print(cong.ten);
        Serial.println(": co thanh vien cham - bo luot khach vang lai, chuyen sang luong the");
        datVeRanh(cong);
      }
      if (dienThoai == DIEN_THOAI_CO_MA) {
        batDauChoDuyetDienThoai(cong, maLuot);
      } else {
        batDauChoDuyet(cong, inThongTinThe(cong.ten, rfid));
      }
    }
    ketThucIsoDep(rfid);
  }

  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();
}

// Nut khach vang lai: bat theo canh nhan nhu nut khan cap, cong dang ban thi bo qua.
void xuLyNutKhachVangLai(Cong &cong, NutNhan &nut) {
  if (digitalRead(nut.pin) != LOW) {
    nut.dangGiu = false;
    nut.batDauThap = 0;
    return;
  }
  if (nut.batDauThap == 0) nut.batDauThap = millis();
  if (millis() - nut.batDauThap < THOI_GIAN_GIU_NUT_MS) return;
  if (nut.dangGiu || millis() - nut.lanNhanCuoi <= CHU_KY_CHONG_DOI_PHIM_MS) {
    return;
  }
  nut.dangGiu = true;
  nut.lanNhanCuoi = millis();

  if (cong.trangThai != CONG_RANH) {
    Serial.print(cong.ten);
    Serial.println(": cong dang ban, bo qua nut khach vang lai");
    return;
  }
  if (cong.laCongVao && soChoTrong <= 0) {
    Serial.println("Bai da day - khong mo luot khach vang lai");
    guiSuKienCong(cong, "LOT_FULL");
    return;
  }

  Serial.print(">>> NUT KHACH VANG LAI ");
  Serial.println(cong.ten);
  cong.trangThai = CONG_CHO_DUYET;
  cong.choKhachVangLai = true;
  cong.uidDangCho = ""; // BE gui DENY voi cardUid rong khi luot vang lai dung
  cong.thoiDiemBatDauChoDuyet = millis();
  guiMqtt(cong.topicNutKhachVangLai,
          String("{\"gate\":\"") + (cong.laCongVao ? "entry" : "exit") + "\"}");
}

// Giu nut khan cap: bao ve da nhin tan mat, mo ngay tai cho (chay duoc ca khi mat mang). Khong tao
// phien gui xe, khong chup bien so. Bo qua ca truong hop bai day hoac dang cho BE.
void moBarrierKhanCap(Cong &cong) {
  Serial.print(">>> GIU NUT KHAN CAP ");
  Serial.println(cong.ten);
  if (cong.trangThai == CONG_DANG_MO) {
    Serial.println("Barrier dang mo san.");
    return;
  }
  bool dangChoBe = cong.trangThai == CONG_CHO_DUYET;
  datVeRanh(cong);
  cong.choPhienTre = dangChoBe;
  cong.trangThai = CONG_DANG_MO;
  Serial.println("Mo barrier ngay, khong hoi BE.");
}

// Nut khan cap (khach khong co the / the loi):
// - Nhan nhanh roi nha: nho BE chup camera + AI doc bien so, BE tu mo phien (vao) hoac tinh phi +
//   dong phien (ra) roi gui OPEN. AI that bai thi man giam sat hien canh bao de bao ve xu ly tren web.
// - Giu THOI_GIAN_GIU_MO_KHAN_CAP_MS: mo ngay (moBarrierKhanCap).
// Nhan nhanh chi tinh luc NHA nut de phan biet voi giu. Moi lan giu chi tinh 1 lan. Nut da bi giu
// san luc cap nguon (dangGiu = true trong setup) phai nha ra roi moi co tac dung.
void xuLyNutKhanCap(Cong &cong, NutNhan &nut, const char *gate) {
  if (nut.pin < 0) return;

  if (digitalRead(nut.pin) == LOW) {
    nut.batDauNha = 0;
    if (nut.batDauThap == 0) nut.batDauThap = millis();
    if (!nut.dangGiu && millis() - nut.batDauThap >= THOI_GIAN_GIU_MO_KHAN_CAP_MS) {
      nut.dangGiu = true;
      nut.lanNhanCuoi = millis();
      moBarrierKhanCap(cong);
    }
    return;
  }

  if (nut.batDauThap == 0) {
    nut.dangGiu = false;
    return;
  }
  if (nut.batDauNha == 0) nut.batDauNha = millis();
  if (millis() - nut.batDauNha < THOI_GIAN_GIU_NUT_MS) return;

  unsigned long thoiGianGiu = nut.batDauNha - nut.batDauThap;
  bool daXuLy = nut.dangGiu;
  nut.batDauThap = 0;
  nut.batDauNha = 0;
  nut.dangGiu = false;
  if (daXuLy || thoiGianGiu < THOI_GIAN_GIU_NUT_MS ||
      millis() - nut.lanNhanCuoi <= CHU_KY_CHONG_DOI_PHIM_MS) {
    return;
  }
  nut.lanNhanCuoi = millis();

  Serial.print(">>> NUT KHAN CAP ");
  Serial.print(cong.ten);
  Serial.println(" - yeu cau BE chup camera + AI doc bien so");

  if (cong.trangThai != CONG_RANH) {
    Serial.println("Cong dang ban (dang cho BE / dang mo), bo qua lan nhan nay.");
    return;
  }
  if (cong.laCongVao && soChoTrong <= 0) {
    Serial.println("Bai da day, tu choi emergency scan cong vao.");
    guiSuKienCong(cong, "LOT_FULL");
    return;
  }

  String requestId = String(cong.laCongVao ? "ENTRY_EMERGENCY_" : "EXIT_EMERGENCY_") +
                     String(millis());
  // Cho BE nhu 1 luot quet the (khong co UID) - BE khong gui DENY cho emergency scan nen het
  // timeoutChoDuyetBeMs ma chua co OPEN thi cong tu ve RANH
  cong.trangThai = CONG_CHO_DUYET;
  cong.uidDangCho = "";
  cong.thoiDiemBatDauChoDuyet = millis();
  guiMqtt(cong.laCongVao ? TOPIC_ENTRY_EMERGENCY_SCAN : TOPIC_EXIT_EMERGENCY_SCAN,
          String("{\"reason\":\"emergency_button\",\"gate\":\"") + gate +
              "\",\"requestId\":\"" + requestId + "\",\"cardUid\":null}");
}

void inHuongDanDebugSerial() {
  Serial.println("Lenh debug Serial:");
  Serial.println("  v = gia lap quet RFID CONG VAO (cho lenh OPEN/DENY that tu BE qua MQTT)");
  Serial.println("  r = gia lap quet RFID CONG RA  (cho lenh OPEN/DENY that tu BE qua MQTT)");
  Serial.println("  p = in lai pin mapping va version 2 dau doc RFID");
  Serial.println("  s = in trang thai 2 cong va so cho trong");
  Serial.println("Dien thoai Android: mo app UniPark+, bam \"Bat dau cham\" roi cham vao dau doc RFID");
}

const char *tenTrangThai(TrangThaiCong trangThai) {
  switch (trangThai) {
    case CONG_RANH: return "RANH";
    case CONG_CHO_DUYET: return "CHO_DUYET";
    case CONG_DANG_MO: return "DANG_MO";
  }
  return "?";
}

void xuLyLenhSerialDebug() {
  while (Serial.available() > 0) {
    char lenh = Serial.read();
    if (lenh == '\n' || lenh == '\r' || lenh == ' ') {
      continue;
    }

    if (lenh == 'v' || lenh == 'V') {
      Serial.println("DEBUG: gia lap RFID CONG VAO");
      batDauChoDuyet(congVao, "DEBUG_VAO");
    } else if (lenh == 'r' || lenh == 'R') {
      Serial.println("DEBUG: gia lap RFID CONG RA");
      batDauChoDuyet(congRa, "DEBUG_RA");
    } else if (lenh == 'p' || lenh == 'P') {
      inPinMapping();
      inPhienBanRfid("CONG VAO", rfidVao, SS_VAO);
      inPhienBanRfid("CONG RA", rfidRa, SS_RA);
    } else if (lenh == 's' || lenh == 'S') {
      Serial.print("CONG VAO: ");
      Serial.print(tenTrangThai(congVao.trangThai));
      Serial.print(" | CONG RA: ");
      Serial.print(tenTrangThai(congRa.trangThai));
      Serial.print(" | Cho trong: ");
      Serial.print(soChoTrong);
      Serial.print("/");
      Serial.print(tongSoCho);
      Serial.println(dangDongBoVoiBe() ? " (dong bo BE)" : " (tu dem - chua dong bo BE)");
      Serial.print("Khoang cach VAO=");
      Serial.print(docKhoangCach(TRIG_VAO, ECHO_VAO));
      Serial.print("cm RA=");
      Serial.print(docKhoangCach(TRIG_RA, ECHO_RA));
      Serial.println("cm");
    } else {
      Serial.println("Lenh debug khong hop le. Dung v, r, p hoac s.");
    }
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("UniPark+ ESP32 dieu khien chinh (v9) bat dau");
  inPinMapping();

  khoiTaoBusRfid();
  khoiTaoDauDocRfid("CONG VAO", rfidVao, SS_VAO);
  khoiTaoDauDocRfid("CONG RA", rfidRa, SS_RA);
  Serial.println("2 dau doc RFID da san sang - mo Serial Monitor 115200 de xem log");
  inHuongDanDebugSerial();

  servoVao.attach(SERVO_VAO_PIN);
  servoRa.attach(SERVO_RA_PIN);
  servoVao.write(VAO_DONG);
  servoRa.write(RA_DONG);

  pinMode(TRIG_VAO, OUTPUT); pinMode(ECHO_VAO, INPUT);
  pinMode(TRIG_RA, OUTPUT);  pinMode(ECHO_RA, INPUT);
  pinMode(BTN_KHAN_CAP_VAO, INPUT_PULLUP);
  if (BTN_KHAN_CAP_RA >= 0) pinMode(BTN_KHAN_CAP_RA, INPUT);
  // Luc cap nguon ma chan nut dang LOW (bi giu/chap) thi coi nhu "dang giu" - khong tu kich
  nutKhanCapVao.dangGiu = digitalRead(BTN_KHAN_CAP_VAO) == LOW;
  if (BTN_KHAN_CAP_RA >= 0) nutKhanCapRa.dangGiu = digitalRead(BTN_KHAN_CAP_RA) == LOW;
  pinMode(BTN_KHACH_VANG_LAI_VAO, CHE_DO_NUT_KHACH_VANG_LAI);
  pinMode(BTN_KHACH_VANG_LAI_RA, CHE_DO_NUT_KHACH_VANG_LAI);
  nutKhachVangLaiVao.dangGiu = digitalRead(BTN_KHACH_VANG_LAI_VAO) == LOW;
  nutKhachVangLaiRa.dangGiu = digitalRead(BTN_KHACH_VANG_LAI_RA) == LOW;

  for (int i = 0; i < SO_LED_O_DO; i++) {
    pinMode(ledPins[i], OUTPUT);
  }

  display.setBrightness(5);
  capNhatHienThiSoCho();

  randomSeed(analogRead(0));
  ketNoiWifi();
  taiCauHinhTuBackend();
  taiSoChoTuBackend();
  mqttClient.setServer(mqttServer, mqttPort);
  // Mac dinh 15s - broker khong toi duoc thi moi lan thu connect chan loop() rat lau
  mqttClient.setSocketTimeout(2);
  // DENY khach vang lai mang ly do tieng Viet dai - 256 byte mac dinh khong du
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(xuLyTinNhanMqtt);
}

void loop() {
  dambaoWifiKetNoi();
  dambaoMqttKetNoi();
  kiemTraSucKhoeRfid();
  mqttClient.loop(); // lenh OPEN/DENY tu BE duoc xu ly trong xuLyTinNhanMqtt()

  xuLyLenhSerialDebug();

  quetTheCong(congVao, rfidVao);
  quetTheCong(congRa, rfidRa);

  xuLyNutKhanCap(congVao, nutKhanCapVao, "entry");
  xuLyNutKhanCap(congRa, nutKhanCapRa, "exit");

  xuLyNutKhachVangLai(congVao, nutKhachVangLaiVao);
  xuLyNutKhachVangLai(congRa, nutKhachVangLaiRa);

  capNhatCong(congVao);
  capNhatCong(congRa);

  baoTrangThaiCong(congVao);
  baoTrangThaiCong(congRa);
}
