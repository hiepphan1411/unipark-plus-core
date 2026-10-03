/*
 * UniPark+ — Sketch ESP32 điều khiển chính (cổng vào/ra)
 *
 * Cổng vào: quẹt thẻ RFID -> publish MQTT cho BE xác thực biển số (qua ảnh AI service) ->
 * chờ lệnh OPEN thật từ BE -> mở barrier -> dùng HC-SR04 xác nhận xe đã qua het -> tự đóng
 * barrier -> publish MQTT xac nhan da dong.
 * Cong ra: quet the RFID hoac nut emergency -> publish MQTT cho BE xu ly checkout/camera/AI ->
 * chi mo barrier khi BE gui lenh OPEN qua MQTT.
 */

#include <SPI.h>
#include <MFRC522.h>
#include <ESP32Servo.h>
#include <TM1637Display.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <HTTPClient.h>

// ===== Cau hinh mang/MQTT/Backend that =====
const char *ssid = "LUMIERE COFFEE 1";
const char *password = "Camonquykhach";
const char *mqttServer = "broker.emqx.io"; // Phai khop voi MQTT_BROKER_URL ben backend (.env)
const int mqttPort = 1883;
// IP:port cua UniPark+ Core (NestJS) - dung de fetch cau hinh gate luc boot.
// CAN CHINH DUNG IP may chay Core that (khong tu suy ra tu mqttServer).
const char *backendBaseUrl = "http://192.168.230.31:3000";

const unsigned long THOI_GIAN_CHO_WIFI_MS = 8000;
const unsigned long CHU_KY_THU_LAI_MQTT_MS = 3000;
const unsigned long CHU_KY_LOG_CHO_THE_MS = 2000;
const unsigned long CHU_KY_LOG_RFID_RA_MS = 3000;

WiFiClient espClient;
PubSubClient mqttClient(espClient);

// ===== Topic MQTT (khop voi VEHICLE_CHECKIN_MQTT_TOPICS ben backend) =====
const char *TOPIC_ENTRY_RFID = "unipark/gate/entry/rfid";
const char *TOPIC_EXIT_RFID = "unipark/gate/exit/rfid";
const char *TOPIC_ENTRY_BARRIER_COMMAND = "unipark/gate/entry/barrier/command";
const char *TOPIC_EXIT_BARRIER_COMMAND = "unipark/gate/exit/barrier/command";
const char *TOPIC_ENTRY_BARRIER_STATUS = "unipark/gate/entry/barrier/status";
const char *TOPIC_EXIT_BARRIER_STATUS = "unipark/gate/exit/barrier/status";
const char *TOPIC_ENTRY_EMERGENCY_SCAN = "unipark/gate/entry/emergency-scan";
const char *TOPIC_EXIT_EMERGENCY_SCAN = "unipark/gate/exit/emergency-scan";

// ===== Trang thai cong vao: cho phep BE quyet dinh mo barrier (dua tren AI doc bien so) =====
enum TrangThaiCongVao { CONG_VAO_RANH, CONG_VAO_CHO_DUYET, CONG_VAO_DANG_MO };
TrangThaiCongVao trangThaiCongVao = CONG_VAO_RANH;
enum TrangThaiCongRa { CONG_RA_RANH, CONG_RA_DANG_MO };
TrangThaiCongRa trangThaiCongRa = CONG_RA_RANH;

// Gia tri mac dinh/fallback - se duoc ghi de boi taiCauHinhTuBackend() luc boot neu fetch thanh
// cong (GET {backendBaseUrl}/vehicle-checkin/gate-config). Khong con hardcode co dinh nua.
unsigned long timeoutChoDuyetBeMs = 30000;      // toi da cho BE tra loi (rong hon truoc vi BE gio
                                                 // phai tu goi camera + AI, co the mat 5-20s)
unsigned long timeoutAnToanMoBarrierMs = 15000; // an toan: tu dong neu mo qua lau
long nguongPhatHienXeCm = 15;                   // duoi nguong nay = co xe duoi cam bien
unsigned long treDongBarrierSauKhiQuaMs = 5000; // cho them sau khi cam bien het bi che moi dong that

unsigned long thoiDiemBatDauChoDuyet = 0;
unsigned long thoiDiemMoBarrier = 0;
unsigned long thoiDiemBatDauXeRoiCamBien = 0; // 0 = chua bat dau dem tre
unsigned long lanThuMqttCuoi = 0;
bool servoVaoDaMo = false;
bool xeDaVaoDuoiCamBien = false;
String sessionIdDuocDuyet = "";
bool servoRaDaMo = false;
bool xeDaRaDuoiCamBien = false;
unsigned long thoiDiemMoBarrierRa = 0;
unsigned long thoiDiemBatDauXeRaRoiCamBien = 0;
String sessionIdRaDuocDuyet = "";

#define SPI_SCK  18
#define SPI_MISO 19
#define SPI_MOSI 23

// ===== RFID cổng vào/ra => dùng chung 1 bus SPI (SCK=18, MOSI=23, MISO=19) =====
// Luu y phan cung: RST_RA dung chung GPIO4 voi RST_VAO (2 day RST noi chung vao 1 chan, giu
// HIGH co dinh) de tiet kiem chan va tranh GPIO16/17 (nghi bi PSRAM chiem tren module WROVER).
// SS_RA dat o GPIO0 (chan trong duy nhat con lai tren board nay ngoai 16/17) - KHONG dat trung
// voi bat ky chan LED/servo/cam bien nao khac. Truoc day tung dat SS_RA=15 nhung trung
// ledPins[3]=15 nen lam gian doan SPI cua dau doc cong ra moi lan LED o so 4 doi trang thai.
#define SS_VAO  5
#define RST_VAO 4
#define SS_RA   0
#define RST_RA  4
MFRC522 rfidVao(SS_VAO, RST_VAO);
MFRC522 rfidRa(SS_RA, RST_RA);

// ===== Servo =====
#define SERVO_VAO_PIN 13
#define SERVO_RA_PIN  14
Servo servoVao, servoRa;

// ===== Cảm biến siêu âm =====
#define TRIG_VAO 27
#define ECHO_VAO 34
#define TRIG_RA  26
#define ECHO_RA  35

// ===== Màn hình TM1637 =====
#define TM_CLK 32
#define TM_DIO 33
TM1637Display display(TM_CLK, TM_DIO);

const int TONG_SO_CHO = 5;

// ===== LED trạng thái 5 ô đậu xe =====
const int ledPins[TONG_SO_CHO] = {25, 21, 22, 15, 2};
bool trangThaiO[TONG_SO_CHO] = {false};

// ===== Nut khan cap: 2 nut rieng cho cong vao (checkin) va cong ra (checkout) =====
// Nut khan cap chi publish MQTT de Core chup IP camera + goi AI-service. Firmware khong tu mo
// barrier; barrier chi mo khi Core gui lenh OPEN ve topic barrier/command.
#define BTN_KHAN_CAP_VAO 12 // GND + D12 (da noi san)
#define BTN_KHAN_CAP_RA  16 // GND + RX2 (= GPIO16). Neu lenh 'b' luon HIGH khi bam, doi sang pin khac.
const unsigned long CHU_KY_CHONG_DOI_PHIM_MS = 800; // chong nhan lap lai do giu nut lau
unsigned long lanNhanNutKhanCapVaoCuoi = 0;
unsigned long lanNhanNutKhanCapRaCuoi = 0;

int soChoTrong = TONG_SO_CHO;
unsigned long lanLogChoTheCuoi = 0;
unsigned long lanLogRfidRaCuoi = 0;

void dambaoMqttKetNoi(bool force = false);

long docKhoangCach(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  return duration * 0.034 / 2;
}

void guiMqtt(const char *topic, String payload) {
  Serial.print("[MQTT gui] ");
  Serial.print(topic);
  Serial.print(" -> ");
  Serial.println(payload);

  if (!mqttClient.connected()) {
    Serial.println("MQTT chua ket noi, thu ket noi lai truoc khi gui.");
    dambaoMqttKetNoi(true);
    mqttClient.loop();
  }

  if (mqttClient.connected()) {
    bool ok = mqttClient.publish(topic, payload.c_str());
    if (ok) {
      Serial.println("[MQTT gui OK]");
    } else {
      Serial.print("[MQTT gui FAIL] rc=");
      Serial.println(mqttClient.state());
    }
  } else {
    Serial.print("CANH BAO: MQTT van chua ket noi, khong gui duoc thong diep tren. rc=");
    Serial.println(mqttClient.state());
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

// Trich gia tri so tu JSON phang dang {"key":123,...} - dung cho cau hinh gate lay tu backend.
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

void xuLyCongRaDangMo();

// Goi 1 lan luc boot (sau khi WiFi da ket noi) de lay nguong/timeout tu backend thay vi hardcode.
// Neu fetch loi (chua ket noi WiFi, Core chua chay, sai IP...) thi giu nguyen gia tri mac dinh
// da khoi tao o tren, khong chan qua trinh boot.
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
    long nguong = layGiaTriSoJson(body, "distanceThresholdCm");
    long antoan = layGiaTriSoJson(body, "barrierSafetyTimeoutMs");
    long choDuyet = layGiaTriSoJson(body, "waitForBackendTimeoutMs");
    long treDong = layGiaTriSoJson(body, "barrierCloseDelayMs");

    if (nguong > 0) nguongPhatHienXeCm = nguong;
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

void xuLyTinNhanMqtt(char *topic, byte *payload, unsigned int length) {
  String noiDung;
  for (unsigned int i = 0; i < length; i++) noiDung += (char)payload[i];

  Serial.print("[MQTT nhan] ");
  Serial.print(topic);
  Serial.print(" -> ");
  Serial.println(noiDung);

  if (String(topic) == TOPIC_ENTRY_BARRIER_COMMAND) {
    String action = layGiaTriJson(noiDung, "action");
    if (action == "OPEN" && trangThaiCongVao == CONG_VAO_CHO_DUYET) {
      sessionIdDuocDuyet = layGiaTriJson(noiDung, "sessionId");
      trangThaiCongVao = CONG_VAO_DANG_MO;
    }
  } else if (String(topic) == TOPIC_EXIT_BARRIER_COMMAND) {
    String action = layGiaTriJson(noiDung, "action");
    if (action == "OPEN") {
      if (trangThaiCongRa != CONG_RA_RANH) {
        Serial.println("Barrier CONG RA dang ban, bo qua lenh OPEN moi");
        return;
      }
      if (soChoTrong >= TONG_SO_CHO) {
        Serial.println("Bai dang trong, khong co xe de ra - tu choi mo barrier cong ra");
        return;
      }
      Serial.println("Barrier CONG RA: nhan lenh OPEN tu BE");
      sessionIdRaDuocDuyet = layGiaTriJson(noiDung, "sessionId");
      trangThaiCongRa = CONG_RA_DANG_MO;
    }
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

void dambaoMqttKetNoi(bool force) {
  if (mqttClient.connected()) return;
  if (!force && millis() - lanThuMqttCuoi < CHU_KY_THU_LAI_MQTT_MS) return;
  lanThuMqttCuoi = millis();

  Serial.print("Dang ket noi MQTT broker ");
  Serial.print(mqttServer);
  String clientId = "unipark-esp32-" + String(random(0xffff), HEX);
  if (mqttClient.connect(clientId.c_str())) {
    Serial.println(" -> thanh cong.");
    mqttClient.subscribe(TOPIC_ENTRY_BARRIER_COMMAND);
    mqttClient.subscribe(TOPIC_EXIT_BARRIER_COMMAND);
  } else {
    Serial.print(" -> that bai, rc=");
    Serial.println(mqttClient.state());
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
  Serial.print("NUT KHAN CAP: VAO=");
  Serial.print(BTN_KHAN_CAP_VAO);
  Serial.print(", RA=");
  Serial.println(BTN_KHAN_CAP_RA);
  Serial.println("  Luu y: nut dau vao dung INPUT_PULLUP, HIGH=chua bam, LOW=dang bam.");
}

void inTrangThaiNutKhanCap() {
  int trangThaiVao = digitalRead(BTN_KHAN_CAP_VAO);
  int trangThaiRa = digitalRead(BTN_KHAN_CAP_RA);

  Serial.print("[BUTTON DEBUG] CONG VAO GPIO");
  Serial.print(BTN_KHAN_CAP_VAO);
  Serial.print(" = ");
  Serial.print(trangThaiVao == LOW ? "LOW (dang bam)" : "HIGH (chua bam)");
  Serial.print("; CONG RA GPIO");
  Serial.print(BTN_KHAN_CAP_RA);
  Serial.print(" = ");
  Serial.println(trangThaiRa == LOW ? "LOW (dang bam)" : "HIGH (chua bam)");
}

byte inPhienBanRfid(const char *label, MFRC522 &rfid, int ssPin) {
  digitalWrite(SS_VAO, HIGH);
  digitalWrite(SS_RA, HIGH);
  digitalWrite(ssPin, LOW);
  delayMicroseconds(5);
  byte version = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  digitalWrite(ssPin, HIGH);

  Serial.print("RFID ");
  Serial.print(label);
  Serial.print(" version: 0x");
  if (version < 0x10) Serial.print("0");
  Serial.println(version, HEX);

  if (version == 0x00 || version == 0xFF) {
    Serial.print("CANH BAO: RFID ");
    Serial.print(label);
    Serial.println(" khong phan hoi hop le.");
    Serial.print("Kiem tra day SDA/SS=");
    Serial.print(ssPin);
    Serial.println(", SCK=18, MOSI=23, MISO=19, RST, 3.3V, GND.");
  }

  return version;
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
  Serial.print("Do dai UID: ");
  Serial.print(rfid.uid.size);
  Serial.println(" byte");

  return uid;
}

void boChonTatCaRfid() {
  digitalWrite(SS_VAO, HIGH);
  digitalWrite(SS_RA, HIGH);
  delayMicroseconds(5);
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
  inPhienBanRfid(label, rfid, ssPin);
}

bool coTinHieuTheRfid(const char *label, MFRC522 &rfid, int ssPin) {
  boChonTatCaRfid();
  digitalWrite(ssPin, LOW);
  delayMicroseconds(5);
  bool coThe = rfid.PICC_IsNewCardPresent();
  digitalWrite(ssPin, HIGH);

  if (!coThe) {
    return false;
  }

  Serial.print("RFID co tin hieu the tai ");
  Serial.println(label);
  return true;
}

void logChanDoanRfidRaNeuChuaDocThe() {
  if (millis() - lanLogRfidRaCuoi < CHU_KY_LOG_RFID_RA_MS) {
    return;
  }
  lanLogRfidRaCuoi = millis();

  byte version = inPhienBanRfid("CONG RA", rfidRa, SS_RA);
  if (version != 0x00 && version != 0xFF) {
    Serial.println("RFID CONG RA giao tiep OK nhung chua thay the.");
    Serial.println("Neu quet cong ra ma khong co dong 'RFID co tin hieu the tai CONG RA' thi ESP32 chua bat duoc the o dau doc ra.");
    Serial.print("Den sang chi xac nhan module co nguon; van can kiem tra day SDA/SS=");
    Serial.print(SS_RA);
    Serial.print(", RST=");
    Serial.print(RST_RA);
    Serial.println(", SPI va khoang cach the.");
  }
}

void capNhatManHinhSoChoTrong() {
  display.showNumberDec(soChoTrong, false);
}

void capNhatLed(int index) {
  digitalWrite(ledPins[index], trangThaiO[index] ? HIGH : LOW);
}

void inTrangThaiSoCho(int soChoTrongTruoc) {
  Serial.print("So cho trong truoc: ");
  Serial.println(soChoTrongTruoc);
  Serial.print("So cho trong sau: ");
  Serial.println(soChoTrong);
}

// Buoc 1 cua cong vao: chi xin BE cho phep, KHONG tu mo barrier. Dung chung cho ca quet the
// that lan lenh debug 'v' de luon di qua dung duong MQTT that.
void batDauChoDuyetCongVao(const String &uid) {
  if (soChoTrong > 0) {
    trangThaiCongVao = CONG_VAO_CHO_DUYET;
    thoiDiemBatDauChoDuyet = millis();
    guiMqtt(TOPIC_ENTRY_RFID, "{\"cardUid\":\"" + uid + "\"}");
  } else {
    Serial.println("Bai da day, tu choi ngay khong can hoi BE");
  }
}

// Buoc 2 cua cong vao (goi lien tuc trong loop() khi trangThaiCongVao == CONG_VAO_DANG_MO):
// mo barrier 1 lan, doi HC-SR04 xac nhan xe da qua het roi moi dong - khong dung delay() cung.
void xuLyCongVaoDangMo() {
  if (!servoVaoDaMo) {
    servoVao.write(90);
    servoVaoDaMo = true;
    xeDaVaoDuoiCamBien = false;
    thoiDiemBatDauXeRoiCamBien = 0;
    thoiDiemMoBarrier = millis();
    Serial.println("Barrier CONG VAO: MO (theo lenh BE)");
  }

  long khoangCach = docKhoangCach(TRIG_VAO, ECHO_VAO);

  if (!xeDaVaoDuoiCamBien && khoangCach > 0 && khoangCach < nguongPhatHienXeCm) {
    xeDaVaoDuoiCamBien = true;
    Serial.println("HC-SR04 CONG VAO: phat hien xe duoi cam bien");
  }

  bool dangHetBiChe =
      xeDaVaoDuoiCamBien && (khoangCach == 0 || khoangCach >= nguongPhatHienXeCm);

  if (dangHetBiChe) {
    if (thoiDiemBatDauXeRoiCamBien == 0) {
      thoiDiemBatDauXeRoiCamBien = millis();
      Serial.println("HC-SR04 CONG VAO: het bi che, bat dau dem tre truoc khi dong");
    }
  } else if (thoiDiemBatDauXeRoiCamBien != 0) {
    Serial.println("HC-SR04 CONG VAO: lai phat hien vat can, huy dem tre");
    thoiDiemBatDauXeRoiCamBien = 0;
  }

  bool duTreSauKhiQua =
      thoiDiemBatDauXeRoiCamBien != 0 &&
      millis() - thoiDiemBatDauXeRoiCamBien >= treDongBarrierSauKhiQuaMs;
  bool quaThoiGianAnToan = millis() - thoiDiemMoBarrier > timeoutAnToanMoBarrierMs;

  if (!duTreSauKhiQua && !quaThoiGianAnToan) {
    return;
  }

  int soChoTrongTruoc = soChoTrong;
  servoVao.write(0);
  Serial.println(quaThoiGianAnToan && !duTreSauKhiQua
                      ? "CANH BAO: dong barrier CONG VAO do qua thoi gian an toan"
                      : "HC-SR04 CONG VAO: da du tre sau khi xe qua, dong barrier");

  soChoTrong--;
  capNhatManHinhSoChoTrong();
  for (int i = 0; i < TONG_SO_CHO; i++) {
    if (!trangThaiO[i]) {
      trangThaiO[i] = true;
      capNhatLed(i);
      break;
    }
  }
  inTrangThaiSoCho(soChoTrongTruoc);

  guiMqtt(TOPIC_ENTRY_BARRIER_STATUS,
          "{\"sessionId\":\"" + sessionIdDuocDuyet + "\",\"state\":\"CLOSED\"}");

  trangThaiCongVao = CONG_VAO_RANH;
  servoVaoDaMo = false;
  xeDaVaoDuoiCamBien = false;
  thoiDiemBatDauXeRoiCamBien = 0;
  sessionIdDuocDuyet = "";
}

void xuLyCongRaDangMo() {
  int soChoTrongTruoc = soChoTrong;

  if (!servoRaDaMo) {
    servoRa.write(90);
    servoRaDaMo = true;
    xeDaRaDuoiCamBien = false;
    thoiDiemBatDauXeRaRoiCamBien = 0;
    thoiDiemMoBarrierRa = millis();
    Serial.println("Barrier CONG RA: MO (theo lenh BE)");
  }

  long khoangCach = docKhoangCach(TRIG_RA, ECHO_RA);

  if (!xeDaRaDuoiCamBien && khoangCach > 0 && khoangCach < nguongPhatHienXeCm) {
    xeDaRaDuoiCamBien = true;
    Serial.println("HC-SR04 CONG RA: phat hien xe duoi cam bien");
  }

  bool dangHetBiChe =
      xeDaRaDuoiCamBien && (khoangCach == 0 || khoangCach >= nguongPhatHienXeCm);

  if (dangHetBiChe) {
    if (thoiDiemBatDauXeRaRoiCamBien == 0) {
      thoiDiemBatDauXeRaRoiCamBien = millis();
      Serial.println("HC-SR04 CONG RA: het bi che, bat dau dem tre truoc khi dong");
    }
  } else if (thoiDiemBatDauXeRaRoiCamBien != 0) {
    Serial.println("HC-SR04 CONG RA: lai phat hien vat can, huy dem tre");
    thoiDiemBatDauXeRaRoiCamBien = 0;
  }

  bool duTreSauKhiQua =
      thoiDiemBatDauXeRaRoiCamBien != 0 &&
      millis() - thoiDiemBatDauXeRaRoiCamBien >= treDongBarrierSauKhiQuaMs;
  bool quaThoiGianAnToan = millis() - thoiDiemMoBarrierRa > timeoutAnToanMoBarrierMs;

  if (!duTreSauKhiQua && !quaThoiGianAnToan) {
    return;
  }

  servoRa.write(0);
  Serial.println(quaThoiGianAnToan && !duTreSauKhiQua
                      ? "CANH BAO: dong barrier CONG RA do qua thoi gian an toan"
                      : "HC-SR04 CONG RA: da du tre sau khi xe qua, dong barrier");
  soChoTrong++;
  capNhatManHinhSoChoTrong();

  for (int i = TONG_SO_CHO - 1; i >= 0; i--) {
    if (trangThaiO[i]) {
      trangThaiO[i] = false;
      capNhatLed(i);
      break;
    }
  }

  inTrangThaiSoCho(soChoTrongTruoc);

  guiMqtt(TOPIC_EXIT_BARRIER_STATUS,
          "{\"sessionId\":\"" + sessionIdRaDuocDuyet + "\",\"state\":\"CLOSED\"}");

  trangThaiCongRa = CONG_RA_RANH;
  servoRaDaMo = false;
  xeDaRaDuoiCamBien = false;
  thoiDiemBatDauXeRaRoiCamBien = 0;
  sessionIdRaDuocDuyet = "";
}

void inHuongDanDebugSerial() {
  Serial.println("Lenh debug Serial:");
  Serial.println("  v = gia lap quet RFID CONG VAO (van phai cho lenh OPEN that tu BE qua MQTT, khong tu mo barrier)");
  Serial.println("  r = gia lap quet RFID CONG RA (cho lenh OPEN that tu BE)");
  Serial.println("  i = gia lap nut emergency CONG VAO de scan camera + AI");
  Serial.println("  e = gia lap nut emergency CONG RA de scan camera + AI");
  Serial.println("  b = in trang thai nut emergency (HIGH=chua bam, LOW=dang bam)");
  Serial.println("  p = in lai pin mapping va version 2 dau doc RFID");
}

void xuLyLenhSerialDebug() {
  while (Serial.available() > 0) {
    char lenh = Serial.read();
    if (lenh == '\n' || lenh == '\r' || lenh == ' ') {
      continue;
    }

    if (lenh == 'v' || lenh == 'V') {
      if (trangThaiCongVao != CONG_VAO_RANH) {
        Serial.println("Cong vao dang ban (khong o trang thai RANH), bo qua lenh debug 'v'.");
      } else {
        Serial.println("DEBUG: gia lap RFID CONG VAO - cho BE xac thuc bien so qua MQTT that");
        batDauChoDuyetCongVao("DEBUG_VAO");
      }
    } else if (lenh == 'r' || lenh == 'R') {
      Serial.println("DEBUG: gia lap RFID CONG RA - cho BE checkout va gui lenh OPEN");
      guiMqtt(TOPIC_EXIT_RFID, "{\"cardUid\":\"DEBUG_RA\"}");
    } else if (lenh == 'i' || lenh == 'I') {
      if (trangThaiCongVao != CONG_VAO_RANH) {
        Serial.println("Cong vao dang ban (khong o trang thai RANH), bo qua lenh debug 'i'.");
      } else if (soChoTrong <= 0) {
        Serial.println("Bai da day, bo qua lenh debug emergency CONG VAO.");
      } else {
        Serial.println("DEBUG: gia lap nut emergency CONG VAO - yeu cau BE chup camera + AI");
        String requestId = "DEBUG_ENTRY_" + String(millis());
        trangThaiCongVao = CONG_VAO_CHO_DUYET;
        thoiDiemBatDauChoDuyet = millis();
        guiMqtt(TOPIC_ENTRY_EMERGENCY_SCAN,
                "{\"reason\":\"serial_debug\",\"gate\":\"entry\",\"requestId\":\"" + requestId + "\",\"cardUid\":null}");
      }
    } else if (lenh == 'e' || lenh == 'E') {
      Serial.println("DEBUG: gia lap nut emergency CONG RA - yeu cau BE chup camera + AI");
      String requestId = "DEBUG_EXIT_" + String(millis());
      guiMqtt(TOPIC_EXIT_EMERGENCY_SCAN,
              "{\"reason\":\"serial_debug\",\"gate\":\"exit\",\"requestId\":\"" + requestId + "\",\"cardUid\":null}");
    } else if (lenh == 'b' || lenh == 'B') {
      inTrangThaiNutKhanCap();
    } else if (lenh == 'p' || lenh == 'P') {
      inPinMapping();
      inTrangThaiNutKhanCap();
      inPhienBanRfid("CONG VAO", rfidVao, SS_VAO);
      inPhienBanRfid("CONG RA", rfidRa, SS_RA);
    } else {
      Serial.println("Lenh debug khong hop le. Dung v, r, i, e, b hoac p.");
    }
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("UniPark+ ESP32 dieu khien chinh bat dau");
  inPinMapping();

  khoiTaoBusRfid();
  khoiTaoDauDocRfid("CONG VAO", rfidVao, SS_VAO);
  khoiTaoDauDocRfid("CONG RA", rfidRa, SS_RA);
  Serial.println("2 dau doc RFID da san sang - mo Serial Monitor 115200 de xem log");
  inHuongDanDebugSerial();

  servoVao.attach(SERVO_VAO_PIN);
  servoRa.attach(SERVO_RA_PIN);
  servoVao.write(0);
  servoRa.write(0);

  pinMode(TRIG_VAO, OUTPUT); pinMode(ECHO_VAO, INPUT);
  pinMode(TRIG_RA, OUTPUT);  pinMode(ECHO_RA, INPUT);
  pinMode(BTN_KHAN_CAP_VAO, INPUT_PULLUP);
  pinMode(BTN_KHAN_CAP_RA, INPUT_PULLUP);
  inTrangThaiNutKhanCap();

  for (int i = 0; i < TONG_SO_CHO; i++) {
    pinMode(ledPins[i], OUTPUT);
    capNhatLed(i);
  }

  display.setBrightness(5);
  capNhatManHinhSoChoTrong();

  randomSeed(analogRead(0));
  ketNoiWifi();
  taiCauHinhTuBackend();
  mqttClient.setServer(mqttServer, mqttPort);
  mqttClient.setCallback(xuLyTinNhanMqtt);
}

void loop() {
  bool daPhatHienThe = false;
  bool daPhatHienTheRa = false;

  if (WiFi.status() != WL_CONNECTED) ketNoiWifi();
  dambaoMqttKetNoi();
  mqttClient.loop();

  xuLyLenhSerialDebug();

  // ----- RFID cổng vào: chỉ quét thẻ mới khi cổng đang RANH -----
  if (trangThaiCongVao == CONG_VAO_RANH && coTinHieuTheRfid("CONG VAO", rfidVao, SS_VAO)) {
    daPhatHienThe = true;

    if (!rfidVao.PICC_ReadCardSerial()) {
      Serial.println("RFID phat hien the tai CONG VAO nhung khong doc duoc UID");
    } else {
      String uid = inThongTinThe("CONG VAO", rfidVao);
      // Serial.println(">>> THE QUET TAI CONG VAO - cho BE xac thuc bien so");

      // Serial.println("==================================================");
      // Serial.print("MA THE RFID VUA QUET (CONG VAO): ");
      // Serial.println(uid);
      // Serial.println("Copy ma nay de dien vao script insert-rfid-card.sql neu la the moi.");
      // Serial.println("==================================================");

      batDauChoDuyetCongVao(uid);
    }

    rfidVao.PICC_HaltA();
    rfidVao.PCD_StopCrypto1();
  }

  // ----- Cho BE tra loi (khop bien so) qua MQTT -----
  if (trangThaiCongVao == CONG_VAO_CHO_DUYET &&
      millis() - thoiDiemBatDauChoDuyet > timeoutChoDuyetBeMs) {
    Serial.println("Qua thoi gian cho BE phan hoi (co the bien so khong khop) - huy yeu cau");
    trangThaiCongVao = CONG_VAO_RANH;
  }
  // Neu xuLyTinNhanMqtt() nhan duoc lenh OPEN, no tu chuyen trangThaiCongVao sang CONG_VAO_DANG_MO

  // ----- Da duoc BE duyet: mo barrier, dung HC-SR04 xac nhan xe da qua het roi moi dong -----
  if (trangThaiCongVao == CONG_VAO_DANG_MO) {
    xuLyCongVaoDangMo();
  }

  // ----- RFID cong ra: gui Core checkout, chi mo barrier khi Core tra lenh OPEN -----
  if (trangThaiCongRa == CONG_RA_RANH && coTinHieuTheRfid("CONG RA", rfidRa, SS_RA)) {
    daPhatHienThe = true;
    daPhatHienTheRa = true;

    if (!rfidRa.PICC_ReadCardSerial()) {
      Serial.println("RFID phat hien the tai CONG RA nhung khong doc duoc UID");
    } else {
      String uid = inThongTinThe("CONG RA", rfidRa);
      Serial.println(">>> THE QUET TAI CONG RA");
      guiMqtt(TOPIC_EXIT_RFID, "{\"cardUid\":\"" + uid + "\"}");
    }

    rfidRa.PICC_HaltA();
    rfidRa.PCD_StopCrypto1();
  }

  if (trangThaiCongRa == CONG_RA_DANG_MO) {
    xuLyCongRaDangMo();
  }

  if (!daPhatHienTheRa) {
    // TAM COMMENT DE DE THEO DOI LOG KHOANG CACH HC-SR04 - BO COMMENT LAI SAU KHI XONG
    // logChanDoanRfidRaNeuChuaDocThe();
  }

  if (!daPhatHienThe && millis() - lanLogChoTheCuoi >= CHU_KY_LOG_CHO_THE_MS) {
    // TAM COMMENT DE DE THEO DOI LOG KHOANG CACH HC-SR04 - BO COMMENT LAI SAU KHI XONG
    // Serial.print("RFID dang cho the o cong vao/cong ra... So cho trong hien tai: ");
    // Serial.println(soChoTrong);
    lanLogChoTheCuoi = millis();
  }

  // ----- Nut khan cap CONG VAO: yeu cau Core chup camera + AI, khong tu mo barrier -----
  if (millis() - lanNhanNutKhanCapVaoCuoi > CHU_KY_CHONG_DOI_PHIM_MS &&
      digitalRead(BTN_KHAN_CAP_VAO) == LOW) {
    lanNhanNutKhanCapVaoCuoi = millis();
    Serial.println(">>> NUT KHAN CAP CONG VAO - yeu cau Core chup camera va AI detect bien so");
    if (trangThaiCongVao != CONG_VAO_RANH) {
      Serial.println("Cong vao dang ban, khong the mo thu cong luc nay.");
    } else if (soChoTrong <= 0) {
      Serial.println("Bai da day, tu choi emergency scan cong vao.");
    } else {
      String requestId = "ENTRY_EMERGENCY_" + String(millis());
      sessionIdDuocDuyet = "";
      trangThaiCongVao = CONG_VAO_CHO_DUYET;
      thoiDiemBatDauChoDuyet = millis();
      guiMqtt(TOPIC_ENTRY_EMERGENCY_SCAN,
              "{\"reason\":\"emergency_button\",\"gate\":\"entry\",\"requestId\":\"" + requestId + "\",\"cardUid\":null}");
    }
  }

  // ----- Nut khan cap CONG RA: yeu cau Core chup camera + AI, khong tu mo barrier -----
  if (millis() - lanNhanNutKhanCapRaCuoi > CHU_KY_CHONG_DOI_PHIM_MS &&
      digitalRead(BTN_KHAN_CAP_RA) == LOW) {
    lanNhanNutKhanCapRaCuoi = millis();
    Serial.println(">>> NUT KHAN CAP CONG RA - yeu cau Core chup camera va AI detect bien so");
    String requestId = "EXIT_EMERGENCY_" + String(millis());
    guiMqtt(TOPIC_EXIT_EMERGENCY_SCAN,
            "{\"reason\":\"emergency_button\",\"gate\":\"exit\",\"requestId\":\"" + requestId + "\",\"cardUid\":null}");
  }

  // ----- Đọc cảm biến siêu âm định kỳ (log tham khảo, tách biệt với logic đóng barrier ở trên) -----
  static unsigned long lastRead = 0;
  if (millis() - lastRead > 2000) {
    long dVao = docKhoangCach(TRIG_VAO, ECHO_VAO);
    long dRa = docKhoangCach(TRIG_RA, ECHO_RA);
    //Serial.print("Khoang cach cong vao: "); Serial.print(dVao); Serial.println(" cm");
    //Serial.print("Khoang cach cong ra: ");  Serial.print(dRa);  Serial.println(" cm");
    lastRead = millis();
  }
}
