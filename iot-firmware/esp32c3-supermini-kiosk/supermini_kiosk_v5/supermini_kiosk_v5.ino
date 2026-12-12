/*
 * UniPark+ — ESP32-C3 Super Mini: KIOSK THÔNG BÁO TẠI CỔNG (màn TFT + loa + đèn giao thông) - BẢN V5
 *
 * V5 = V3 (../supermini_kiosk_v3, giữ nguyên) + sửa đứng hình màn TFT (ESP vẫn chạy):
 * - Mỗi lần vẽ gửi lại đủ toạ độ + chế độ màn, SPI 10 -> 5 MHz, giảm lực đẩy chân SPI.
 * - Hình tĩnh (MAN_TINH trong man_hinh.h): không hiệu ứng, đồng hồ vẽ lại mỗi phút.
 * - Đọc ngược trạng thái chip màn (SDA 2 chiều) mỗi 1s, chip vừa bị reset thì khởi tạo lại. Lệnh thử 9, 0.
 *
 * V3 = V2 (../supermini_kiosk_v2, giữ nguyên) + sửa treo:
 * - WiFi/MQTT chạy ở task riêng. V2 gọi mqtt.connect() trong loop(): hotspot mất internet thì mỗi lần
 *   thử đứng tới hàng chục giây (DNS + TCP), lại tính giờ thử lại từ lúc BẮT ĐẦU nên vừa xong là thử
 *   tiếp -> màn, đèn, thông báo đứng im suốt lúc mất mạng.
 * - Tin MQTT đưa qua hàng đợi, màn/loa/đèn vẫn chỉ do loop() đụng tới.
 * - Giám sát treo: loop() đứng 15s hoặc task mạng đứng 120s thì tự khởi động lại, lần sau in ra bước
 *   đang chạy lúc treo. V2 không có gì theo dõi nên treo là treo luôn.
 * - Serial không chờ: V2 cắm USB máy tính mà không mở Serial Monitor thì mỗi lần in chờ tới 2 giây.
 * - SPI màn 27 -> 10 MHz (ST7735S ghi tối đa khoảng 15 MHz): chạy quá mức làm chip màn nhận sai lệnh.
 * - Giờ vẫn tự đồng bộ khi WiFi vào sau lúc khởi động (V2 hiện "--:--" mãi).
 *
 * --- Mô tả V2 ---
 * V2 = bản gốc (../supermini_kiosk, giữ nguyên) + sửa lỗi không vào được WiFi:
 * - Anten trên Super Mini kém, phát công suất mặc định (~20 dBm) thường không bắt tay được với
 *   điểm phát (nhất là hotspot điện thoại) -> hạ còn 8.5 dBm ngay sau WiFi.begin().
 * - Chỉ thử kết nối lại khi chip đã thật sự bỏ cuộc, mỗi 15s, bằng disconnect + begin. Bản gốc gọi
 *   reconnect() cả lúc chip đang kết nối dở nên log liên tục "sta is connecting, return error".
 * - Âm lượng 100% -> 65%, tiếng báo lỗi nhỏ lại và vào chậm hơn: tiếng trầm + to kéo dòng lớn nhất,
 *   hay làm sụt nguồn đúng lúc báo mất kết nối.
 * - Lúc khởi động in lý do ESP reset - POWERON giữa chừng là board mất điện, BROWNOUT là sụt áp.
 * - Đèn không nháy nhanh nữa: từ chối = đỏ sáng đứng 3s, mất kết nối = vàng sáng đứng. Bật/tắt dòng LED
 *   liên tục qua dây GND chung làm chip màn nhận bit rác (nhiễu rồi trắng).
 * - Tắt mỗi thông báo và mỗi 30s gửi lại lệnh cấu hình màn (không SWRESET nên không chớp trắng),
 *   màn có bị hỏng trong lúc báo cũng sáng lại ngay.
 * - Màn không dùng DMA: I2S của loa bật/tắt mỗi câu nói, xin/trả kênh GDMA dễ làm hỏng kênh của màn.
 * - Hiệu ứng "Đang xác thực" chỉ gửi lại đúng các hàng thay đổi, vẽ 100ms/lần: bản gốc gửi cả dải
 *   64 hàng nên mỗi 60ms quét lại toàn màn, nhìn như nhiễu mỗi lần quẹt thẻ.
 * - In mã lý do mỗi lần rớt WiFi (201 = không thấy mạng, 15/204 = sai mật khẩu, 2/4/8 = điểm phát
 *   từ chối) và lúc khởi động quét tìm SSID để biết mạng có hiện ở băng 2.4 GHz hay không.
 *
 * Board riêng, KHÔNG nối dây với ESP32 DevKit - chỉ nghe MQTT (cùng broker trên EC2):
 * - Lệnh của backend: OPEN/DENY (unipark/gate/{entry|exit}/barrier/command), QR thanh toán khách
 *   vãng lai (unipark/gate/exit/payment), số chỗ (unipark/parking/slots, BE phát lại 30s - dùng
 *   luôn làm nhịp tim của máy chủ), bật/tắt vãng lai (unipark/gate/walkin-detection).
 * - Tin của DevKit: quẹt thẻ (rfid), xe vãng lai (vehicle-detected), nút khẩn cấp
 *   (emergency-scan), barrier đóng (barrier/status). Từ DevKit V6 có thêm trạng thái cổng
 *   (state, retained), sự kiện riêng (event: bãi đầy, điện thoại chưa bật chạm...) và LWT
 *   unipark/device/gate-controller/status. DevKit V5 vẫn chạy được (đèn đoán theo lệnh OPEN/DENY).
 *
 * Màn TFT: chờ khởi động hiện logo UniPark+; bình thường hiện giờ, ngày, số chỗ trống, trạng
 * thái 2 cổng, tình trạng hệ thống; có sự kiện thì hiện thông báo lớn (kèm biển số); khách vãng
 * lai ra cổng thì hiện mã VietQR + số tiền tới khi BE xác nhận đã chuyển khoản.
 * Loa: câu đọc tiếng Việt lưu sẵn trong flash (tn_giong.h) - mất mạng vẫn báo được.
 * Đèn giao thông mỗi cổng: RẢNH = đỏ, ĐANG XỬ LÝ = vàng nháy, MỞ = xanh, TỪ CHỐI = đỏ nháy,
 * mất kết nối hệ thống = vàng nháy chậm (như đèn giao thông ngoài đường khi bảo trì).
 *
 * Arduino IDE: Board "ESP32C3 Dev Module", USB CDC On Boot: Enabled,
 * Partition Scheme: "Huge APP (3MB No OTA/1MB SPIFFS)" (giọng đọc + font ~1.3 MB).
 * Thư viện: LovyanGFX, PubSubClient.
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <esp_task_wdt.h>
#include <time.h>

#include "am_thanh.h"
#include "ly_do.h"
#include "man_hinh.h"

// ===== Cấu hình mạng/MQTT - giống DevKit (../../esp-devkit-main/v6/v6.ino) =====
const char *ssid = "PPH";
const char *password = "14112004";
const char *mqttServer = "unipark-plus.duckdns.org";
const int mqttPort = 1883;
const char *mqttUser = "unipark";
const char *mqttPass = "UniparkMqttDLg4kT9v08CPktVqsTwr";

// 100% làm MAX98357A kéo dòng đỉnh ~1A, ổn áp 3.3V của Super Mini sụt áp khiến màn bị reset
const uint8_t AM_LUONG_PHAN_TRAM = 40;

// ===== Chân =====
// MAX98357A: BCLK, LRC, DIN. DIN chung GPIO8 với LED xanh trên board (LED nháy khi đang đọc)
#define I2S_BCLK 0
#define I2S_LRC 1
#define I2S_DIN 8
// Đèn giao thông [cổng][đỏ, vàng, xanh] - module có sẵn điện trở, mức CAO = sáng
const int CHAN_DEN[2][3] = {
    {3, 5, 7},    // cổng VÀO
    {10, 20, 21}  // cổng RA
};

// ===== Topic =====
const char *TOPIC_KIOSK_STATUS = "unipark/device/kiosk/status";  // retained, LWT "offline"
const char *TOPIC_DEVKIT_STATUS = "unipark/device/gate-controller/status";
const char *TOPIC_SLOTS = "unipark/parking/slots";
const char *TOPIC_WALKIN = "unipark/gate/walkin-detection";
const char *TOPIC_PAYMENT = "unipark/gate/exit/payment";
const char *TOPIC_CONG[] = {
    "unipark/gate/+/barrier/command", "unipark/gate/+/barrier/status", "unipark/gate/+/state",
    "unipark/gate/+/event",           "unipark/gate/+/rfid",           "unipark/gate/+/vehicle-detected",
    "unipark/gate/+/emergency-scan"};

// BE phát lại số chỗ mỗi 30s - quá chừng này không nhận được tin nào là máy chủ có vấn đề
const unsigned long MAY_CHU_IM_LANG_MS = 75000;
// Mất kết nối phải kéo dài chừng này mới đọc loa (tránh báo khi mạng chập chờn 1-2 giây)
const unsigned long CHO_BAO_MAT_KET_NOI_MS = 8000;
// Đèn chờ/mở không nhận được tin kết thúc (DevKit bản cũ) thì tự về đỏ
const unsigned long CHO_TOI_DA_MS = 95000;
const unsigned long MO_TOI_DA_MS = 30000;

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);  // CHI taskMang duoc dung

// ===== Trao đổi giữa taskMang và loop() =====
struct TinMqtt {
  char *topic;
  char *noiDung;
};
QueueHandle_t hangTin = nullptr;
volatile bool mqttOn = false;
volatile uint32_t nhipTaskMang = 0;
volatile uint32_t soTinBiBo = 0;
const uint32_t LOOP_TREO_MS = 15000;
const uint32_t TASK_MANG_TREO_MS = 120000;

// Giữ qua lần khởi động lại (không mất khi watchdog/panic) để biết treo ở đâu
struct DauVet {
  uint32_t ma;
  char buoc[24];
  uint32_t luc;
};
RTC_NOINIT_ATTR DauVet dauVet;
const uint32_t DAU_VET_MA = 0x55504B33;

void ghiBuoc(const char *buoc) {
  dauVet.ma = DAU_VET_MA;
  strlcpy(dauVet.buoc, buoc, sizeof(dauVet.buoc));
  dauVet.luc = millis();
}

// ===== Trạng thái =====
struct TrangThaiCong {
  TrangThaiCongHienThi trangThai;
  unsigned long tu;           // lúc vào trạng thái hiện tại
  unsigned long nhayDoDen;    // > millis(): đang nháy đỏ báo từ chối
  char bienSoMo[20];          // biển số của lệnh OPEN gần nhất - để ghi "đã vào bãi"
  char sessionMoCuoi[24];     // chống đọc 2 lần khi BE gửi OPEN trùng
  unsigned long lanMoCuoi;
};
TrangThaiCong cong[2] = {};
bool devkitCoTrangThai = false;  // DevKit V6 có gửi state -> đèn theo state là chính

ThongTinTongQuan tq = {};
unsigned long lanNhanMayChu = 0;
bool daNhanMayChu = false;

// Theo dõi để đọc loa khi đổi trạng thái kết nối
bool heThongOn = false;          // đã báo "sẵn sàng"
bool mangDaBaoMat = false;
unsigned long matMangTu = 0;
bool mayChuDaBaoMat = false;
unsigned long matMayChuTu = 0;
int8_t devkitDaBao = -1;

// Thanh toán QR đang chờ
bool dangChoThanhToan = false;
String sessionThanhToan;
unsigned long lanNhacThanhToan = 0;
bool daNhacThanhToan = false;

// ===== JSON phẳng - giống bộ hàm của DevKit, không cần ArduinoJson =====
String layChuoi(const String &json, const char *khoa) {
  String tim = String("\"") + khoa + "\":\"";
  int dau = json.indexOf(tim);
  if (dau < 0) return "";
  dau += tim.length();
  int cuoi = json.indexOf('"', dau);
  return cuoi < 0 ? "" : json.substring(dau, cuoi);
}

long laySo(const String &json, const char *khoa, long macDinh = -1) {
  String tim = String("\"") + khoa + "\":";
  int dau = json.indexOf(tim);
  if (dau < 0) return macDinh;
  dau += tim.length();
  if (dau < (int)json.length() && json[dau] == '"') dau++;  // id dạng chuỗi
  int cuoi = dau;
  while (cuoi < (int)json.length() && (isDigit(json[cuoi]) || json[cuoi] == '-' || json[cuoi] == '.')) cuoi++;
  return cuoi == dau ? macDinh : json.substring(dau, cuoi).toInt();
}

String layId(const String &json, const char *khoa) {
  String s = layChuoi(json, khoa);
  if (s.length()) return s;
  long so = laySo(json, khoa);
  return so >= 0 ? String(so) : "";
}

const char *tenCong(int c) { return c == 0 ? "CỔNG VÀO" : "CỔNG RA"; }

// ===== Bảng lý do từ chối -> câu đọc + nội dung màn =====
const LyDo BANG_LY_DO[] = {
    // Luồng thẻ/điện thoại (mã outcome của BE)
    {"CARD_NOT_FOUND", CAU_THE_KHONG_HOP_LE, TB_LOI, BT_THE, "Thẻ không hợp lệ",
     "Thẻ chưa đăng ký, đã bị khoá hoặc vô hiệu hoá"},
    {"ALREADY_PARKED", CAU_DA_CO_XE_TRONG_BAI, TB_CANH_BAO, BT_CHAM_THAN, "Đã có xe trong bãi",
     "Tài khoản đang có xe gửi - lấy xe đó ra trước"},
    {"NO_REGISTERED_VEHICLE", CAU_CHUA_DANG_KY_XE, TB_CANH_BAO, BT_CHAM_THAN, "Chưa đăng ký xe",
     "Thêm phương tiện trong ứng dụng UniPark+"},
    {"CAMERA_ERROR", CAU_CAMERA_LOI, TB_LOI, BT_BAO_VE, "Camera gặp sự cố", "Vui lòng liên hệ bảo vệ"},
    {"AI_LOW_CONFIDENCE", CAU_BIEN_KHONG_DOC_DUOC, TB_CANH_BAO, BT_BIEN_SO, "Không đọc được biển số",
     "Dừng xe ngay ngắn trước camera rồi quẹt lại"},
    {"PLATE_MISMATCH", CAU_BIEN_KHONG_KHOP, TB_LOI, BT_BIEN_SO, "Biển số không khớp",
     "Khác xe đã đăng ký - liên hệ bảo vệ"},
    {"SESSION_NOT_FOUND", CAU_KHONG_TIM_THAY_LUOT, TB_CANH_BAO, BT_CHAM_THAN, "Không tìm thấy lượt gửi",
     "Vui lòng liên hệ bảo vệ để được hỗ trợ"},
    {"GATE_BUSY", CAU_CONG_DANG_BAN, TB_CANH_BAO, BT_CHAM_THAN, "Cổng đang bận",
     "Đang xử lý xe phía trước, vui lòng chờ"},
    {"LOT_FULL", CAU_BAI_HET_CHO, TB_LOI, BT_DAU_X, "Bãi đã hết chỗ", "Mong quý khách thông cảm"},
    {"ACCOUNT_INVALID", CAU_TAI_KHOAN_KHOA, TB_LOI, BT_DAU_X, "Tài khoản bị khoá",
     "Tài khoản không còn hoạt động"},
    {"PHONE_TOKEN_INVALID", CAU_MA_CHAM_HET_HAN, TB_CANH_BAO, BT_DIEN_THOAI, "Mã chạm đã hết hạn",
     "Bấm \"Bắt đầu chạm\" trong ứng dụng rồi chạm lại"},
    {"SYSTEM_ERROR", CAU_LOI_HE_THONG, TB_LOI, BT_BAO_VE, "Hệ thống gặp sự cố", "Vui lòng liên hệ bảo vệ"},
    // Luồng khách vãng lai (field "code" của DENY)
    {"FACE_TIMEOUT", CAU_MAT_THAT_BAI, TB_LOI, BT_KHUON_MAT, "Nhận diện khuôn mặt thất bại",
     "Không chụp được khuôn mặt rõ - liên hệ bảo vệ"},
    {"FACE_MISMATCH", CAU_MAT_KHONG_KHOP, TB_LOI, BT_KHUON_MAT, "Khuôn mặt không khớp",
     "Không khớp với lúc gửi xe - liên hệ bảo vệ"},
    {"PLATE_UNREADABLE", CAU_BIEN_KHONG_DOC_DUOC, TB_CANH_BAO, BT_BIEN_SO, "Không đọc được biển số",
     "Dừng xe ngay ngắn trước camera"},
    {"WALKIN_SESSION_NOT_FOUND", CAU_KHONG_TIM_THAY_LUOT, TB_CANH_BAO, BT_BIEN_SO,
     "Không tìm thấy lượt gửi", "Biển số chưa có lượt gửi xe khách vãng lai"},
    {"PLATE_ALREADY_PARKED", CAU_BIEN_DANG_TRONG_BAI, TB_CANH_BAO, BT_BIEN_SO, "Xe đang ở trong bãi",
     "Biển số này đã có lượt gửi chưa lấy ra"},
    {"CAMERA_NOT_CONFIGURED", CAU_CAMERA_LOI, TB_LOI, BT_BAO_VE, "Camera chưa sẵn sàng",
     "Vui lòng liên hệ bảo vệ"},
    {"CANCELLED", CAU_DA_HUY, TB_THONG_TIN, BT_DAU_X, "Đã huỷ lượt", "Bảo vệ đã huỷ lượt nhận diện"},
    // Sự kiện riêng của DevKit V6
    {"PHONE_NOT_READY", CAU_DT_CHUA_BAT, TB_CANH_BAO, BT_DIEN_THOAI, "Chưa bật chạm",
     "Mở ứng dụng UniPark+, bấm \"Bắt đầu chạm\""},
    {"PHONE_WEAK", CAU_DT_SONG_YEU, TB_CANH_BAO, BT_DIEN_THOAI, "Chưa đọc được điện thoại",
     "Đặt điện thoại sát đầu đọc và giữ yên"},
    {"TIMEOUT", CAU_HE_THONG_CHAM, TB_CANH_BAO, BT_CHAM_THAN, "Hệ thống phản hồi chậm",
     "Vui lòng quẹt lại sau giây lát"},
};

const LyDo *timLyDo(const String &ma) {
  for (const LyDo &l : BANG_LY_DO) {
    if (ma == l.ma) return &l;
  }
  return nullptr;
}

// BE chưa cập nhật (DENY vãng lai chưa có "code"): đoán theo câu lý do tiếng Việt
const char *doanMaTuLyDo(const String &lyDo) {
  if (lyDo.indexOf("khuôn mặt") >= 0) return lyDo.indexOf("khớp") >= 0 ? "FACE_MISMATCH" : "FACE_TIMEOUT";
  if (lyDo.indexOf("đang có phiên") >= 0) return "PLATE_ALREADY_PARKED";
  if (lyDo.indexOf("Không có phiên") >= 0) return "WALKIN_SESSION_NOT_FOUND";
  if (lyDo.indexOf("biển") >= 0) return "PLATE_UNREADABLE";
  if (lyDo.indexOf("huỷ") >= 0 || lyDo.indexOf("hủy") >= 0) return "CANCELLED";
  if (lyDo.indexOf("camera") >= 0) return "CAMERA_NOT_CONFIGURED";
  return "SYSTEM_ERROR";
}

void baoLyDo(int c, const LyDo &l) {
  amThanhPhat1(l.cau, l.loai == TB_LOI ? CHUONG_BAO_LOI : CHUONG_DING);
  manHinhThongBao(l.loai, l.bieuTuong, tenCong(c), l.tieuDe, l.moTa, "", 7000);
}

void datCong(int c, TrangThaiCongHienThi t) {
  if (cong[c].trangThai != t) cong[c].tu = millis();
  cong[c].trangThai = t;
}

void ghiSuKien(const char *noiDung) {
  struct tm t;
  if (getLocalTime(&t, 0) && t.tm_year + 1900 >= 2024) {
    snprintf(tq.suKienGanNhat, sizeof(tq.suKienGanNhat), "%02d:%02d · %s", t.tm_hour, t.tm_min, noiDung);
  } else {
    strlcpy(tq.suKienGanNhat, noiDung, sizeof(tq.suKienGanNhat));
  }
}

// ===== Xử lý từng loại tin =====
void xuLyLenhBarrier(int c, const String &noiDung) {
  String action = layChuoi(noiDung, "action");
  if (action == "OPEN") {
    String session = layId(noiDung, "sessionId");
    // BE có chỗ gửi OPEN 2 lần cho cùng phiên (xác nhận SePay) - chỉ đọc 1 lần
    if (session.length() && session == cong[c].sessionMoCuoi && millis() - cong[c].lanMoCuoi < 15000) return;
    strlcpy(cong[c].sessionMoCuoi, session.c_str(), sizeof(cong[c].sessionMoCuoi));
    cong[c].lanMoCuoi = millis();

    String bien = layChuoi(noiDung, "plate");
    String nguon = layChuoi(noiDung, "source");
    strlcpy(cong[c].bienSoMo, bien.c_str(), sizeof(cong[c].bienSoMo));
    cong[c].nhayDoDen = 0;
    datCong(c, CONG_MO);

    bool quaThe = nguon.length() == 0 || nguon.indexOf("RFID") >= 0 || nguon.indexOf("PHONE") >= 0;
    if (c == 1 && nguon == "SEPAY_CONFIRMED") {
      dangChoThanhToan = false;
      manHinhTatThanhToan();
      MaCau cau[] = {CAU_THANH_TOAN_OK, CAU_MOI_RA};
      amThanhPhat(cau, 2);
      manHinhThongBao(TB_THANH_CONG, BT_DAU_TICH, tenCong(c), "Thanh toán thành công",
                      "Cảm ơn quý khách · Mời xe ra", bien.c_str(), 7000);
    } else if (c == 0) {
      MaCau cau[] = {CAU_XAC_THUC_OK, CAU_MOI_VAO};
      if (quaThe) amThanhPhat(cau, 2); else amThanhPhat1(CAU_MOI_VAO);
      const char *moTa = nguon == "WALK_IN"               ? "Đã ghi nhận khách vãng lai"
                         : nguon.indexOf("EMERGENCY") >= 0 ? "Bảo vệ đã xác nhận"
                                                           : "Xác thực thành công";
      manHinhThongBao(TB_THANH_CONG, BT_VAO, tenCong(c), "Mời xe vào", moTa, bien.c_str(), 6000);
    } else {
      MaCau cau[] = {CAU_XAC_THUC_OK, CAU_MOI_RA};
      if (quaThe) amThanhPhat(cau, 2); else amThanhPhat1(CAU_MOI_RA);
      manHinhThongBao(TB_THANH_CONG, BT_RA, tenCong(c), "Mời xe ra", "Hẹn gặp lại quý khách",
                      bien.c_str(), 6000);
    }
    return;
  }

  if (action == "DENY") {
    String ma = layChuoi(noiDung, "code");
    String lyDo = layChuoi(noiDung, "reason");
    if (ma.length() == 0) ma = lyDo;
    const LyDo *l = timLyDo(ma);
    if (!l) l = timLyDo(doanMaTuLyDo(lyDo));
    cong[c].nhayDoDen = millis() + 3000;
    datCong(c, CONG_RANH);
    if (l) baoLyDo(c, *l);
  }
}

void xuLySuKienDevkit(int c, const String &noiDung) {
  String suKien = layChuoi(noiDung, "event");
  const LyDo *l = timLyDo(suKien);
  if (!l) return;
  if (suKien == "LOT_FULL" || suKien == "TIMEOUT") cong[c].nhayDoDen = millis() + 3000;
  baoLyDo(c, *l);
}

void xuLyTrangThaiDevkit(int c, const String &noiDung) {
  devkitCoTrangThai = true;
  String s = layChuoi(noiDung, "state");
  if (s == "IDLE") datCong(c, CONG_RANH);
  else if (s == "WAITING") datCong(c, CONG_CHO);
  else if (s == "OPEN") datCong(c, CONG_MO);
}

void xuLyThanhToan(const String &noiDung) {
  if (layChuoi(noiDung, "action") != "SHOW") return;
  String qr = layChuoi(noiDung, "qr");
  if (qr.length() == 0) return;
  sessionThanhToan = layId(noiDung, "sessionId");
  dangChoThanhToan = true;
  daNhacThanhToan = false;
  lanNhacThanhToan = millis();
  manHinhTatThongBao();
  manHinhHienThanhToan(qr.c_str(), laySo(noiDung, "amount", 0), layChuoi(noiDung, "plate").c_str(),
                       laySo(noiDung, "durationMinutes", 0));
  amThanhPhat1(CAU_MOI_THANH_TOAN);
}

// Chạy trong taskMang: chỉ chép tin vào hàng đợi, không đụng màn/loa
void nhanTinMqtt(char *topic, byte *payload, unsigned int length) {
  TinMqtt tin;
  tin.topic = strdup(topic);
  tin.noiDung = (char *)malloc(length + 1);
  if (tin.topic && tin.noiDung) {
    memcpy(tin.noiDung, payload, length);
    tin.noiDung[length] = 0;
    if (xQueueSend(hangTin, &tin, 0) == pdTRUE) return;
  }
  free(tin.topic);
  free(tin.noiDung);
  soTinBiBo = soTinBiBo + 1;
}

void xuLyTinMqtt(const char *topic, const String &noiDung) {
  String t(topic);
  // Không in mã lượt chạm điện thoại ra Serial (giống DevKit/BE không ghi mã ra log)
  bool coMaCham = noiDung.indexOf("phoneToken") >= 0;
  Serial.printf("[MQTT] %s -> %s\n", topic, coMaCham ? "(dien thoai cham)" : noiDung.c_str());

  if (t == TOPIC_SLOTS) {
    long tong = laySo(noiDung, "totalSlots"), trong = laySo(noiDung, "availableSlots");
    if (tong >= 0 && trong >= 0) {
      tq.coSoCho = true;
      tq.tongCho = tong;
      tq.choTrong = trong;
    }
    lanNhanMayChu = millis();
    daNhanMayChu = true;
    return;
  }
  if (t == TOPIC_WALKIN) {
    tq.vangLaiBat = noiDung.indexOf("\"enabled\":true") >= 0;
    lanNhanMayChu = millis();
    daNhanMayChu = true;
    return;
  }
  if (t == TOPIC_DEVKIT_STATUS) {
    tq.boDieuKhien = noiDung == "online" ? 1 : 0;
    return;
  }
  if (t == TOPIC_PAYMENT) {
    xuLyThanhToan(noiDung);
    return;
  }

  int c = t.startsWith("unipark/gate/entry/") ? 0 : t.startsWith("unipark/gate/exit/") ? 1 : -1;
  if (c < 0) return;
  String loai = t.substring(t.indexOf('/', 13) + 1);  // phần sau "unipark/gate/<cổng>/"

  if (loai == "barrier/command") {
    xuLyLenhBarrier(c, noiDung);
  } else if (loai == "barrier/status") {
    if (layChuoi(noiDung, "state") == "CLOSED") {
      datCong(c, CONG_RANH);
      char s[48];
      snprintf(s, sizeof(s), "%s %s", cong[c].bienSoMo[0] ? cong[c].bienSoMo : "Xe",
               c == 0 ? "vào bãi" : "rời bãi");
      ghiSuKien(s);
      cong[c].bienSoMo[0] = 0;
    }
  } else if (loai == "state") {
    xuLyTrangThaiDevkit(c, noiDung);
  } else if (loai == "event") {
    xuLySuKienDevkit(c, noiDung);
  } else if (loai == "rfid") {
    datCong(c, CONG_CHO);
    bool dienThoai = coMaCham;
    amThanhTit();
    manHinhThongBao(TB_DANG_XU_LY, dienThoai ? BT_DIEN_THOAI : BT_THE, tenCong(c), "Đang xác thực…",
                    dienThoai ? "Đã nhận điện thoại - camera đang đọc biển số"
                              : "Đã nhận thẻ - camera đang đọc biển số",
                    "", 0);
  } else if (loai == "vehicle-detected") {
    datCong(c, CONG_CHO);
    amThanhPhat1(c == 0 ? CAU_VANG_LAI_VAO : CAU_VANG_LAI_RA);
    manHinhThongBao(TB_DANG_XU_LY, BT_KHUON_MAT, tenCong(c), "Xin chào quý khách!",
                    c == 0 ? "Nhìn thẳng vào camera để nhận diện khuôn mặt"
                           : "Giữ xe đứng yên, sau đó nhìn thẳng vào camera",
                    "", 0);
  } else if (loai == "emergency-scan") {
    datCong(c, CONG_CHO);
    amThanhPhat1(CAU_KIEM_TRA_THU_CONG);
    manHinhThongBao(TB_DANG_XU_LY, BT_BAO_VE, tenCong(c), "Đang kiểm tra thủ công",
                    "Camera đang đọc biển số, vui lòng chờ", "", 0);
  }
}

// ===== Kết nối =====
void xuLyHangTin() {
  TinMqtt tin;
  while (xQueueReceive(hangTin, &tin, 0) == pdTRUE) {
    ghiBuoc("xu ly tin MQTT");
    xuLyTinMqtt(tin.topic, String(tin.noiDung));
    free(tin.topic);
    free(tin.noiDung);
  }
}

unsigned long lanThuMqtt = 0;
unsigned long lanThuWifi = 0;

bool daThuMqtt = false;

void ketNoiMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  if (daThuMqtt && millis() - lanThuMqtt < 5000) return;
  daThuMqtt = true;
  String id = "unipark-kiosk-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.print("Ket noi MQTT... ");
  if (mqtt.connect(id.c_str(), mqttUser, mqttPass, TOPIC_KIOSK_STATUS, 1, true, "offline")) {
    Serial.println("OK");
    mqtt.publish(TOPIC_KIOSK_STATUS, "online", true);
    mqtt.subscribe(TOPIC_SLOTS);
    mqtt.subscribe(TOPIC_WALKIN);
    mqtt.subscribe(TOPIC_DEVKIT_STATUS);
    mqtt.subscribe(TOPIC_PAYMENT);
    for (const char *topic : TOPIC_CONG) mqtt.subscribe(topic);
  } else {
    Serial.printf("loi rc=%d\n", mqtt.state());
  }
  lanThuMqtt = millis();  // tính từ lúc thử XONG
}

void batDauWifi() {
  WiFi.disconnect(false, false);
  WiFi.begin(ssid, password);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
}

void giuWifi() {
  wl_status_t trangThai = WiFi.status();
  if (trangThai == WL_CONNECTED) return;
  if (millis() - lanThuWifi < 15000) return;
  lanThuWifi = millis();
  Serial.printf("WiFi: thu ket noi lai (status=%d)\n", trangThai);
  batDauWifi();
}

void taskMang(void *) {
  mqtt.setServer(mqttServer, mqttPort);
  mqtt.setCallback(nhanTinMqtt);
  mqtt.setBufferSize(1024);  // tin QR thanh toán + DENY có câu tiếng Việt dài
  mqtt.setSocketTimeout(3);
  mqtt.setKeepAlive(15);
  for (;;) {
    nhipTaskMang = millis();
    giuWifi();
    ketNoiMqtt();
    mqtt.loop();
    mqttOn = mqtt.connected();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

const char *lyDoKhoiDong() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "POWERON (cap nguon)";
    case ESP_RST_BROWNOUT: return "BROWNOUT (sut ap - kiem tra nguon/loa)";
    case ESP_RST_PANIC: return "PANIC (loi chuong trinh)";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return "WATCHDOG";
    case ESP_RST_SW: return "SOFTWARE";
    case ESP_RST_USB: return "USB";
    default: return "KHAC";
  }
}

void baoLyDoRotWifi(WiFiEvent_t event, WiFiEventInfo_t info) {
  Serial.printf("WiFi: mat ket noi, ly do=%d\n", info.wifi_sta_disconnected.reason);
}

void quetTimMang() {
  int soMang = WiFi.scanNetworks();
  bool thay = false;
  for (int i = 0; i < soMang; i++) {
    if (WiFi.SSID(i) == ssid) {
      thay = true;
      Serial.printf("WiFi: thay \"%s\" kenh %d, RSSI %d dBm\n", ssid, WiFi.channel(i), WiFi.RSSI(i));
    }
  }
  if (!thay) {
    Serial.printf("WiFi: KHONG thay \"%s\" (%d mang 2.4GHz) - kiem tra hotspot bat bang 2.4GHz\n", ssid, soMang);
  }
  WiFi.scanDelete();
}

// Đọc loa khi kết nối đổi trạng thái (có trễ để không báo lúc mạng chập chờn)
void theoDoiKetNoi() {
  unsigned long bayGio = millis();
  tq.wifi = WiFi.status() == WL_CONNECTED;
  tq.mqtt = mqttOn;
  tq.mayChu = tq.mqtt && daNhanMayChu && bayGio - lanNhanMayChu < MAY_CHU_IM_LANG_MS;
  if (!heThongOn) return;

  bool mangOn = tq.wifi && tq.mqtt;
  if (!mangOn) {
    if (matMangTu == 0) matMangTu = bayGio;
    if (!mangDaBaoMat && bayGio - matMangTu >= CHO_BAO_MAT_KET_NOI_MS) {
      mangDaBaoMat = true;
      amThanhPhat1(tq.wifi ? CAU_MAT_MAY_CHU : CAU_MAT_WIFI, CHUONG_BAO_LOI);
      manHinhThongBao(TB_LOI, BT_MAT_MANG, "HỆ THỐNG", tq.wifi ? "Mất kết nối máy chủ" : "Mất kết nối WiFi",
                      "Đang thử kết nối lại - vui lòng liên hệ bảo vệ nếu cần", "", 8000);
    }
  } else {
    matMangTu = 0;
    if (mangDaBaoMat) {
      mangDaBaoMat = false;
      mayChuDaBaoMat = false;
      amThanhPhat1(CAU_CO_MAY_CHU);
      manHinhThongBao(TB_THANH_CONG, BT_DAU_TICH, "HỆ THỐNG", "Đã kết nối lại", "Hệ thống hoạt động bình thường",
                      "", 4000);
    }
  }

  // Có mạng mà backend im lặng (BE chết, broker vẫn sống)
  if (mangOn && !tq.mayChu && daNhanMayChu) {
    if (matMayChuTu == 0) matMayChuTu = bayGio;
    if (!mayChuDaBaoMat) {
      mayChuDaBaoMat = true;
      amThanhPhat1(CAU_MAT_MAY_CHU, CHUONG_BAO_LOI);
      manHinhThongBao(TB_CANH_BAO, BT_MAT_MANG, "HỆ THỐNG", "Máy chủ không phản hồi",
                      "Cổng tạm thời chưa xử lý được - liên hệ bảo vệ", "", 8000);
    }
  } else if (tq.mayChu) {
    matMayChuTu = 0;
    if (mayChuDaBaoMat && !mangDaBaoMat) {
      mayChuDaBaoMat = false;
      amThanhPhat1(CAU_CO_MAY_CHU);
    }
  }

  if (tq.boDieuKhien != devkitDaBao) {
    if (tq.boDieuKhien == 0) {
      amThanhPhat1(CAU_MAT_BO_DIEU_KHIEN, CHUONG_BAO_LOI);
      manHinhThongBao(TB_LOI, BT_MAT_MANG, "HỆ THỐNG", "Bộ điều khiển cổng mất kết nối",
                      "Barrier và đầu đọc thẻ tạm ngưng - kiểm tra ESP32 DevKit", "", 8000);
    } else if (tq.boDieuKhien == 1 && devkitDaBao == 0) {
      amThanhPhat1(CAU_CO_BO_DIEU_KHIEN);
    }
    devkitDaBao = tq.boDieuKhien;
  }
}

// ===== Đèn giao thông =====
void ghiDen(int c, bool d, bool v, bool x) {
  digitalWrite(CHAN_DEN[c][0], d);
  digitalWrite(CHAN_DEN[c][1], v);
  digitalWrite(CHAN_DEN[c][2], x);
}

void capNhatDen() {
  unsigned long bayGio = millis();
  bool vua = (bayGio / 400) % 2;
  bool suCo = !tq.mqtt || tq.boDieuKhien == 0;
  for (int c = 0; c < 2; c++) {
    // DevKit bản cũ không báo state: tự về đỏ nếu chờ/mở quá lâu
    if (!devkitCoTrangThai) {
      unsigned long daQua = bayGio - cong[c].tu;
      if ((cong[c].trangThai == CONG_CHO && daQua > CHO_TOI_DA_MS) ||
          (cong[c].trangThai == CONG_MO && daQua > MO_TOI_DA_MS)) {
        datCong(c, CONG_RANH);
      }
    }
    if (suCo) {
      // Vàng sáng đứng, không nháy: GPIO5 nằm sát chân SPI của màn, bật/tắt dòng LED liên tục trong lúc
      // màn đang vẽ làm nhiễu dây dữ liệu -> màn hiện điểm nhiễu rồi nhận nhầm lệnh reset (trắng màn)
      ghiDen(c, false, true, false);
    } else if (cong[c].nhayDoDen > bayGio) {
      // Đỏ sáng đứng 3s thay vì nháy 150ms: bật/tắt dòng LED liên tục lúc màn đang vẽ làm nhiễu GND chung
      ghiDen(c, true, false, false);
    } else if (cong[c].trangThai == CONG_MO) {
      ghiDen(c, false, false, true);
    } else if (cong[c].trangThai == CONG_CHO) {
      ghiDen(c, false, vua, false);
    } else if (c == 1 && dangChoThanhToan) {
      ghiDen(c, false, true, false);  // xe vãng lai đứng chờ chuyển khoản
    } else {
      ghiDen(c, true, false, false);
    }
    tq.cong[c] = cong[c].trangThai;
  }
}

void thuDen() {  // chạy thử đỏ -> vàng -> xanh lúc bật nguồn để kiểm tra dây
  for (int k = 0; k < 3; k++) {
    for (int c = 0; c < 2; c++) ghiDen(c, k == 0, k == 1, k == 2);
    delay(250);
  }
  for (int c = 0; c < 2; c++) ghiDen(c, false, false, false);
}

// ===== Khởi động =====
void setup() {
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);  // máy tính không đọc thì bỏ dòng log, không đứng chờ
#endif
  delay(200);
  Serial.printf("[CHAN DOAN] ESP khoi dong (v5), ly do: %s\n", lyDoKhoiDong());
  if (dauVet.ma == DAU_VET_MA && esp_reset_reason() != ESP_RST_POWERON) {
    dauVet.buoc[sizeof(dauVet.buoc) - 1] = 0;
    Serial.printf("[CHAN DOAN] Lan truoc dung o buoc \"%s\" luc %lus\n", dauVet.buoc,
                  (unsigned long)(dauVet.luc / 1000));
  }
  ghiBuoc("khoi dong");
  hangTin = xQueueCreate(24, sizeof(TinMqtt));
  Serial.println("[THU] Go 1-6: 1 man loi, 2 am thanh loi, 3 den do, 4 man dang xac thuc, 5 man + am, 6 tieng tit, 7 gui lai cau hinh man, 8 reset day du man, 9 doc chip man, 0 theo doi day man 60s");
  for (int c = 0; c < 2; c++) {
    for (int i = 0; i < 3; i++) pinMode(CHAN_DEN[c][i], OUTPUT);
  }
  thuDen();

  manHinhBatDau();
  manHinhKhoiDong("Khởi động…", 8);
  amThanhBatDau(I2S_BCLK, I2S_LRC, I2S_DIN, AM_LUONG_PHAN_TRAM);
  tq.boDieuKhien = -1;
  cong[0].trangThai = cong[1].trangThai = CONG_CHUA_RO;

  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(false);
  WiFi.onEvent(baoLyDoRotWifi, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  quetTimMang();
  batDauWifi();
  lanThuWifi = millis();
  char buoc[64];
  snprintf(buoc, sizeof(buoc), "Kết nối WiFi %s…", ssid);
  unsigned long batDau = millis();
  uint8_t phanTram = 15;
  while (WiFi.status() != WL_CONNECTED && millis() - batDau < 20000) {
    manHinhKhoiDong(buoc, phanTram);
    if (phanTram < 45) phanTram += 2;
    delay(300);
  }

  // Gọi cả khi chưa có WiFi: có mạng lúc nào thì tự đồng bộ lúc đó
  configTzTime("ICT-7", "pool.ntp.org", "time.google.com", "time.cloudflare.com");
  nhipTaskMang = millis();
  xTaskCreate(taskMang, "mang", 8192, nullptr, 1, nullptr);

  if (WiFi.status() == WL_CONNECTED) {
    manHinhKhoiDong("Đồng bộ giờ…", 55);
    struct tm t;
    getLocalTime(&t, 5000);

    manHinhKhoiDong("Kết nối máy chủ…", 75);
    unsigned long cho = millis();
    while (!mqttOn && millis() - cho < 8000) delay(20);
    // Chờ chút cho các tin retained (số chỗ, trạng thái cổng) về trước khi vào màn chính
    cho = millis();
    while (mqttOn && millis() - cho < 1500) {
      xuLyHangTin();
      delay(20);
    }
    manHinhKhoiDong(mqttOn ? "Sẵn sàng" : "Chưa có máy chủ", 100);
  } else {
    manHinhKhoiDong("Chưa có WiFi", 100);
  }
  delay(600);

  for (int c = 0; c < 2; c++) {
    if (cong[c].trangThai == CONG_CHUA_RO) datCong(c, CONG_RANH);
  }
  theoDoiKetNoi();
  devkitDaBao = tq.boDieuKhien;  // trạng thái lúc bật không đọc lại thành "vừa mất/vừa có"
  heThongOn = true;
  if (mqttOn) amThanhPhat1(CAU_SAN_SANG);
  capNhatDen();
  manHinhCapNhatTongQuan(tq);

  esp_task_wdt_config_t wdt = {};
  wdt.timeout_ms = LOOP_TREO_MS;
  wdt.idle_core_mask = 0;
  wdt.trigger_panic = true;
  if (esp_task_wdt_reconfigure(&wdt) != ESP_OK) esp_task_wdt_init(&wdt);
  enableLoopWDT();  // loop() tự báo nhịp mỗi vòng
}

// Mỗi 30s in sức khoẻ; loopMax lớn là có bước nào đó đứng lâu
void theoDoiSucKhoe() {
  static uint32_t vongTruoc = millis(), lanIn = 0, loopMax = 0;
  uint32_t bayGio = millis();
  if (bayGio - vongTruoc > loopMax) loopMax = bayGio - vongTruoc;
  vongTruoc = bayGio;
  if (bayGio - lanIn >= 30000) {
    lanIn = bayGio;
    Serial.printf("[SUC KHOE] %lus heap=%u min=%u khoiLon=%u loopMax=%lums stack=%u tinBo=%lu wifi=%d mqtt=%d rssi=%d\n",
                  (unsigned long)(bayGio / 1000), (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getMinFreeHeap(),
                  (unsigned)ESP.getMaxAllocHeap(), (unsigned long)loopMax,
                  (unsigned)uxTaskGetStackHighWaterMark(nullptr), (unsigned long)soTinBiBo, (int)tq.wifi,
                  (int)mqttOn, tq.wifi ? WiFi.RSSI() : 0);
    manHinhInTrangThaiChip();
    loopMax = 0;
  }
  uint32_t nhip = nhipTaskMang;
  if (millis() - nhip > TASK_MANG_TREO_MS && (int32_t)(millis() - nhip) > 0) {
    ghiBuoc("task mang treo");
    Serial.println("[CHAN DOAN] Task mang dung qua lau - khoi dong lai");
    delay(100);
    ESP.restart();
  }
}

// Lệnh thử qua Serial Monitor (gõ 1 ký tự rồi Enter) - bật riêng từng phần của một lượt quẹt thẻ
void xuLyLenhThu() {
  if (!Serial.available()) return;
  char lenh = Serial.read();
  switch (lenh) {
    case '1':
      Serial.println("[THU] 1 = chi man thong bao loi");
      manHinhThongBao(TB_LOI, BT_THE, "CỔNG VÀO", "Thẻ không hợp lệ",
                      "Thẻ chưa đăng ký, đã bị khoá hoặc vô hiệu hoá", "", 4000);
      break;
    case '2':
      Serial.println("[THU] 2 = chi am thanh bao loi");
      amThanhPhat1(CAU_THE_KHONG_HOP_LE, CHUONG_BAO_LOI);
      break;
    case '3':
      Serial.println("[THU] 3 = chi den do bao tu choi 3s");
      cong[0].nhayDoDen = millis() + 3000;
      break;
    case '4':
      Serial.println("[THU] 4 = chi man dang xac thuc (hieu ung xoay)");
      manHinhThongBao(TB_DANG_XU_LY, BT_THE, "CỔNG VÀO", "Đang xác thực",
                      "Vui lòng chờ trong giây lát", "", 4000);
      break;
    case '5':
      Serial.println("[THU] 5 = man thong bao + am thanh (khong doi den)");
      amThanhPhat1(CAU_THE_KHONG_HOP_LE, CHUONG_BAO_LOI);
      manHinhThongBao(TB_LOI, BT_THE, "CỔNG VÀO", "Thẻ không hợp lệ",
                      "Thẻ chưa đăng ký, đã bị khoá hoặc vô hiệu hoá", "", 4000);
      break;
    case '6':
      Serial.println("[THU] 6 = chi tieng tit");
      amThanhTit();
      break;
    case '7':
      manHinhGuiLaiCauHinh();
      break;
    case '8':
      manHinhResetDayDu();
      break;
    case '9':
      manHinhInTrangThaiChip();
      break;
    case '0':
      manHinhTheoDoiDay(60000);
      break;
    default:
      return;
  }
}

void loop() {
  ghiBuoc("lenh thu");
  xuLyLenhThu();
  xuLyHangTin();
  theoDoiSucKhoe();

  static unsigned long lanKiemTra = 0;
  if (millis() - lanKiemTra >= 500) {
    lanKiemTra = millis();
    ghiBuoc("theo doi ket noi");
    theoDoiKetNoi();
    // Nhắc lại 1 lần nếu khách chưa chuyển khoản sau 60s
    if (dangChoThanhToan && !daNhacThanhToan && millis() - lanNhacThanhToan > 60000) {
      daNhacThanhToan = true;
      amThanhPhat1(CAU_MOI_THANH_TOAN);
    }
    if (dangChoThanhToan && !manHinhDangThanhToan()) dangChoThanhToan = false;  // hết 10 phút
  }

  capNhatDen();
  ghiBuoc("ve tong quan");
  manHinhCapNhatTongQuan(tq);
  ghiBuoc("lam moi man");
  manHinhLamMoiDinhKy();
  ghiBuoc("chay hieu ung man");
  manHinhChay();
  delay(5);
}
