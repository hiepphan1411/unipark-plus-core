/*
 * UniPark+ - Debug phần cứng RFID RC522 (2 đầu đọc chung bus SPI). Không phải firmware chạy thật.
 * Chân giống v9. Không WiFi (trừ lệnh w), không MQTT, không servo.
 * Serial Monitor 115200:
 *   t = chạy đủ bài kiểm tra (tự chạy khi khởi động)
 *   m = theo dõi liên tục, chỉ in khi trạng thái đổi (để lắc dây); gõ phím bất kỳ để dừng
 *   l = thử vòng D23/D18 -> D19 (phải RÚT 2 đầu đọc, xem hướng dẫn khi gõ l)
 *   w = đọc lại khi bật WiFi (xem có sụt nguồn không)
 */
#include <SPI.h>
#include <WiFi.h>

#define SCK_PIN  18
#define MISO_PIN 19
#define MOSI_PIN 23

struct DauDoc {
  const char *ten;
  int ss;
  int rst;
};
DauDoc dauDoc[2] = {{"CONG VAO", 5, 4}, {"CONG RA", 17, 16}};

const int SO_LAN_DOC = 50;
const byte REG_VERSION = 0x37;
const byte REG_THU_GHI = 0x2D; // TReloadRegL - ghi/doc tu do, khong anh huong gi

// ===== SPI =====
void batSpi() {
  SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN, -1);
}

// Chi 1 dau doc duoc chay, dau con lai giu RST thap. -1 = ca 2 cung chay.
void datChanDieuKhien(int chiDung) {
  for (int i = 0; i < 2; i++) {
    pinMode(dauDoc[i].ss, OUTPUT);
    digitalWrite(dauDoc[i].ss, HIGH);
    pinMode(dauDoc[i].rst, OUTPUT);
    digitalWrite(dauDoc[i].rst, (chiDung == -1 || chiDung == i) ? HIGH : LOW);
  }
  delay(60); // cho thach anh cua RC522
}

byte docReg(int i, byte reg, uint32_t tocDo) {
  SPI.beginTransaction(SPISettings(tocDo, MSBFIRST, SPI_MODE0));
  digitalWrite(dauDoc[i].ss, LOW);
  delayMicroseconds(5);
  SPI.transfer(0x80 | (reg << 1));
  byte v = SPI.transfer(0x00);
  delayMicroseconds(5);
  digitalWrite(dauDoc[i].ss, HIGH);
  SPI.endTransaction();
  return v;
}

void ghiReg(int i, byte reg, byte giaTri, uint32_t tocDo) {
  SPI.beginTransaction(SPISettings(tocDo, MSBFIRST, SPI_MODE0));
  digitalWrite(dauDoc[i].ss, LOW);
  delayMicroseconds(5);
  SPI.transfer(reg << 1);
  SPI.transfer(giaTri);
  delayMicroseconds(5);
  digitalWrite(dauDoc[i].ss, HIGH);
  SPI.endTransaction();
}

// Cung danh sach voi versionRfidHopLe() trong v9. 0x00/0xFF = khong phan hoi; gia tri khac
// ngoai danh sach (0xC0, 0xEF, 0xFE...) la bit rac do tiep xuc chap chon, KHONG phai OK.
bool versionHopLe(byte v) {
  return v == 0x88 || v == 0x18 || v == 0x82 || v == 0xB2 || v == 0x90 || v == 0x91 ||
         v == 0x92 || v == 0x12;
}

// ===== Bai 1: chan bi cham GND/3V3 hoac cham nhau =====
struct ChanThu {
  int pin;
  const char *ten;
};
ChanThu chanThu[] = {{SCK_PIN, "D18 SCK"}, {MISO_PIN, "D19 MISO"}, {MOSI_PIN, "D23 MOSI"},
                     {5, "D5 SDA vao"},    {17, "TX2 SDA ra"},     {4, "D4 RST vao"},
                     {16, "RX2 RST ra"},   {22, "D22 nut vao"},    {21, "D21 nut ra"}};
const int SO_CHAN = sizeof(chanThu) / sizeof(chanThu[0]);

void tatCaKeoLen() {
  for (int i = 0; i < SO_CHAN; i++) pinMode(chanThu[i].pin, INPUT_PULLUP);
  delay(5);
}

bool laSsHoacRst(int pin) {
  return pin == 5 || pin == 17 || pin == 4 || pin == 16;
}

void baiChamChan() {
  Serial.println("\n[1] Chan bi cham (nha tay khoi 2 nut)");
  bool loi = false;
  SPI.end();
  tatCaKeoLen();
  for (int i = 0; i < SO_CHAN; i++) {
    if (digitalRead(chanThu[i].pin) == LOW) {
      Serial.printf("  LOI: %s bi keo xuong GND\n", chanThu[i].ten);
      loi = true;
    }
  }
  for (int i = 0; i < SO_CHAN; i++) {
    // SDA/RST tren module co the co dien tro keo len san nen khong xet
    if (laSsHoacRst(chanThu[i].pin)) continue;
    pinMode(chanThu[i].pin, INPUT_PULLDOWN);
    delay(2);
    if (digitalRead(chanThu[i].pin) == HIGH) {
      Serial.printf("  NGHI: %s bi keo len 3V3\n", chanThu[i].ten);
      loi = true;
    }
    pinMode(chanThu[i].pin, INPUT_PULLUP);
  }
  tatCaKeoLen();
  for (int i = 0; i < SO_CHAN; i++) {
    if (digitalRead(chanThu[i].pin) == LOW) continue; // da bao o tren
    bool truoc[SO_CHAN];
    for (int j = 0; j < SO_CHAN; j++) truoc[j] = digitalRead(chanThu[j].pin);
    pinMode(chanThu[i].pin, OUTPUT);
    digitalWrite(chanThu[i].pin, LOW);
    delay(2);
    for (int j = 0; j < SO_CHAN; j++) {
      if (j == i || !truoc[j]) continue;
      // Keo SDA/RST xuong thi RC522 tu dieu khien MISO - khong phai cham
      if (laSsHoacRst(chanThu[i].pin) && chanThu[j].pin == MISO_PIN) continue;
      if (digitalRead(chanThu[j].pin) == LOW) {
        Serial.printf("  LOI: %s cham %s\n", chanThu[i].ten, chanThu[j].ten);
        loi = true;
      }
    }
    pinMode(chanThu[i].pin, INPUT_PULLUP);
    delay(2);
  }
  if (!loi) Serial.println("  OK, khong thay cham");
}

// ===== Bai 2: dau doc co lai duoc chan MISO khong =====
void docMisoTheoKeo(int &keoLen, int &keoXuong) {
  pinMode(MISO_PIN, INPUT_PULLUP);
  delay(2);
  keoLen = digitalRead(MISO_PIN);
  pinMode(MISO_PIN, INPUT_PULLDOWN);
  delay(2);
  keoXuong = digitalRead(MISO_PIN);
}

void baiMiso() {
  Serial.println("\n[2] Duong MISO (D19)");
  SPI.end();
  pinMode(SCK_PIN, OUTPUT);
  digitalWrite(SCK_PIN, LOW);
  pinMode(MOSI_PIN, OUTPUT);
  digitalWrite(MOSI_PIN, LOW);
  datChanDieuKhien(-1);
  int len, xuong;
  docMisoTheoKeo(len, xuong);
  if (len == 1 && xuong == 0) {
    Serial.println("  Khong chon dau doc nao: MISO tha noi (dung)");
  } else {
    Serial.printf("  Khong chon dau doc nao: MISO bi giu o %d (SAI - co dau doc giu bus hoac bi cham)\n", len);
  }
  for (int i = 0; i < 2; i++) {
    datChanDieuKhien(i);
    digitalWrite(dauDoc[i].ss, LOW);
    delay(2);
    docMisoTheoKeo(len, xuong);
    digitalWrite(dauDoc[i].ss, HIGH);
    if (len == xuong) {
      Serial.printf("  Chon %s: MISO duoc lai o muc %d (chip co phan ung)\n", dauDoc[i].ten, len);
    } else {
      Serial.printf("  Chon %s: MISO van tha noi (chip khong phan ung: dut MISO/SDA/RST/GND/3V3 hoac chip hong)\n",
                    dauDoc[i].ten);
    }
  }
}

// ===== Bai 3: doc version + ghi/doc thanh ghi =====
bool baiDocDauDoc(int i, uint32_t tocDo, byte &pho, int &soDung) {
  int dem[256] = {0};
  for (int n = 0; n < SO_LAN_DOC; n++) dem[docReg(i, REG_VERSION, tocDo)]++;
  int tot = 0;
  for (int v = 1; v < 256; v++) {
    if (dem[v] > dem[tot]) tot = v;
  }
  pho = (byte)tot;
  soDung = dem[tot];
  return versionHopLe(pho) && soDung == SO_LAN_DOC;
}

int demGhiDocDung(int i, uint32_t tocDo) {
  const byte mau[] = {0x55, 0xAA, 0x0F, 0xF0, 0x01, 0x80};
  int dung = 0;
  for (int n = 0; n < 6; n++) {
    ghiReg(i, REG_THU_GHI, mau[n], tocDo);
    if (docReg(i, REG_THU_GHI, tocDo) == mau[n]) dung++;
  }
  return dung;
}

// Bit-bang rat cham, khong dung bo SPI phan cung
byte docVersionBitBang(int i) {
  SPI.end();
  pinMode(SCK_PIN, OUTPUT);
  pinMode(MOSI_PIN, OUTPUT);
  pinMode(MISO_PIN, INPUT);
  digitalWrite(SCK_PIN, LOW);
  datChanDieuKhien(i);
  digitalWrite(dauDoc[i].ss, LOW);
  delayMicroseconds(50);
  uint16_t gui = (uint16_t)(0x80 | (REG_VERSION << 1)) << 8;
  uint16_t nhan = 0;
  for (int b = 15; b >= 0; b--) {
    digitalWrite(MOSI_PIN, (gui >> b) & 1);
    delayMicroseconds(50);
    digitalWrite(SCK_PIN, HIGH);
    delayMicroseconds(25);
    nhan = (nhan << 1) | digitalRead(MISO_PIN);
    delayMicroseconds(25);
    digitalWrite(SCK_PIN, LOW);
  }
  delayMicroseconds(50);
  digitalWrite(dauDoc[i].ss, HIGH);
  return nhan & 0xFF;
}

void baiSpi() {
  const uint32_t tocDo[] = {100000, 1000000, 4000000};
  bool docRieng[2][3], docChung[2];
  bool bitBang[2];

  Serial.println("\n[3] Bit-bang cham (bo qua SPI phan cung), tung dau doc rieng");
  for (int i = 0; i < 2; i++) {
    byte v = docVersionBitBang(i);
    bitBang[i] = versionHopLe(v);
    Serial.printf("  %s: 0x%02X %s\n", dauDoc[i].ten, v, bitBang[i] ? "OK" : "LOI");
  }

  Serial.println("\n[4] SPI phan cung, tung dau doc rieng (dau kia giu RESET)");
  batSpi();
  for (int i = 0; i < 2; i++) {
    datChanDieuKhien(i);
    for (int t = 0; t < 3; t++) {
      byte v;
      int dung;
      bool docOk = baiDocDauDoc(i, tocDo[t], v, dung);
      int ghi = demGhiDocDung(i, tocDo[t]);
      docRieng[i][t] = docOk && ghi == 6;
      Serial.printf("  %s @%4lukHz: version 0x%02X (%d/%d lan giong nhau), ghi-doc dung %d/6 %s\n",
                    dauDoc[i].ten, (unsigned long)(tocDo[t] / 1000), v, dung, SO_LAN_DOC, ghi,
                    docRieng[i][t] ? "OK" : "LOI");
    }
  }

  Serial.println("\n[5] SPI phan cung, ca 2 cung chay (giong firmware that)");
  datChanDieuKhien(-1);
  for (int i = 0; i < 2; i++) {
    byte v;
    int dung;
    bool docOk = baiDocDauDoc(i, 4000000, v, dung);
    int ghi = demGhiDocDung(i, 4000000);
    docChung[i] = docOk && ghi == 6;
    Serial.printf("  %s: version 0x%02X (%d/%d), ghi-doc dung %d/6 %s\n", dauDoc[i].ten, v, dung,
                  SO_LAN_DOC, ghi, docChung[i] ? "OK" : "LOI");
  }

  Serial.println("\n===== KET LUAN =====");
  bool riengOk[2] = {docRieng[0][2], docRieng[1][2]};
  bool chamOk[2] = {docRieng[0][0] || bitBang[0], docRieng[1][0] || bitBang[1]};
  if (docChung[0] && docChung[1]) {
    Serial.println("Ca 2 dau doc TOT luc nay. Neu firmware that van loi: tiep xuc chap chon (go m roi lac");
    Serial.println("day) hoac sut nguon khi bat WiFi (go w).");
  } else if (riengOk[0] && riengOk[1]) {
    Serial.println("Tung cai rieng thi tot, chung thi loi -> 2 dau doc tranh nhau MISO (xem SDA D5 va TX2).");
  } else if (!chamOk[0] && !chamOk[1]) {
    Serial.println("Ca 2 deu khong phan hoi du doc cham -> duong CHUNG (D18/D19/D23/GND/3V3), 1 module hong");
    Serial.println("giu bus, hoac chan ESP32 hong. Go l de tach: day/chan ESP32 hay module.");
  } else if (chamOk[0] != chamOk[1]) {
    int hong = chamOk[0] ? 1 : 0;
    Serial.printf("Chi %s khong phan hoi -> day SDA/RST/nguon rieng cua no hoac module do hong.\n", dauDoc[hong].ten);
    Serial.println("Duong chung D18/D19/D23 toi dau doc con lai van dung duoc.");
  } else {
    Serial.println("Doc cham duoc, doc nhanh loi -> day dai/tiep xuc kem/GND yeu.");
  }
}

// ===== Lenh l: thu vong de biet chan ESP32 + day con song khong =====
bool thuNoi(int phat, int thu) {
  SPI.end();
  pinMode(thu, INPUT_PULLUP);
  pinMode(phat, OUTPUT);
  bool dung = true;
  for (int n = 0; n < 20; n++) {
    digitalWrite(phat, n & 1);
    delay(1);
    if (digitalRead(thu) != (n & 1)) dung = false;
  }
  pinMode(phat, INPUT);
  return dung;
}

void baiVong() {
  Serial.println("\n[l] Thu vong. Rut nguon, RUT HET DAY khoi CA 2 dau doc (ke ca 3V3), roi:");
  Serial.println("  - Lan 1: 1 day noi thang D23 voi D19 tren DevKit -> thu chan ESP32");
  Serial.println("  - Lan 2: 1 day noi thang D18 voi D19 -> thu chan ESP32");
  Serial.println("  - Lan 3: cam lai day, noi dau day MOSI voi dau day MISO (phia dau doc) -> thu day");
  Serial.println("  - Lan 4: noi dau day SCK voi dau day MISO (phia dau doc) -> thu day");
  bool mosi = thuNoi(MOSI_PIN, MISO_PIN);
  bool sck = thuNoi(SCK_PIN, MISO_PIN);
  Serial.printf("  D23 -> D19: %s\n", mosi ? "THONG" : "khong thong");
  Serial.printf("  D18 -> D19: %s\n", sck ? "THONG" : "khong thong");
  Serial.println("  (chi duong dang duoc noi moi THONG, duong kia khong thong la dung)");
}

// ===== Lenh m: theo doi de lac day =====
void theoDoi() {
  Serial.println("\n[m] Theo doi. Lac tung day, giu 1-2 giay. Go phim bat ky de dung.");
  while (Serial.available()) Serial.read();
  batSpi();
  datChanDieuKhien(-1);
  byte truoc[2] = {0, 0};
  bool lanDau = true;
  while (!Serial.available()) {
    byte v[2];
    for (int i = 0; i < 2; i++) v[i] = docReg(i, REG_VERSION, 1000000);
    if (lanDau || v[0] != truoc[0] || v[1] != truoc[1]) {
      Serial.printf("  %8lums  VAO=0x%02X %-4s  RA=0x%02X %s\n", (unsigned long)millis(), v[0],
                    versionHopLe(v[0]) ? "OK" : "LOI", v[1], versionHopLe(v[1]) ? "OK" : "LOI");
      truoc[0] = v[0];
      truoc[1] = v[1];
      lanDau = false;
    }
    delay(100);
  }
  while (Serial.available()) Serial.read();
  Serial.println("  Dung theo doi.");
}

// ===== Lenh w: doc khi WiFi dang hoat dong =====
void baiWifi() {
  Serial.println("\n[w] Doc 10 giay trong luc WiFi quet mang");
  batSpi();
  datChanDieuKhien(-1);
  WiFi.mode(WIFI_STA);
  int loi[2] = {0, 0}, tong = 0;
  unsigned long batDau = millis();
  WiFi.scanNetworks(true);
  while (millis() - batDau < 10000) {
    if (WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      WiFi.scanDelete();
      WiFi.scanNetworks(true);
    }
    for (int i = 0; i < 2; i++) {
      if (!versionHopLe(docReg(i, REG_VERSION, 4000000))) loi[i]++;
    }
    tong++;
    delay(20);
  }
  WiFi.mode(WIFI_OFF);
  Serial.printf("  VAO loi %d/%d, RA loi %d/%d\n", loi[0], tong, loi[1], tong);
}

void chayTatCa() {
  baiChamChan();
  baiMiso();
  baiSpi();
  Serial.println("\nLenh: t = chay lai, m = theo doi lac day, l = thu vong, w = thu voi WiFi");
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\nUniPark+ debug RFID");
  esp_reset_reason_t lyDo = esp_reset_reason();
  Serial.printf("Ly do khoi dong: %d%s\n", (int)lyDo, lyDo == ESP_RST_BROWNOUT ? " (SUT NGUON)" : "");
  chayTatCa();
}

void loop() {
  if (!Serial.available()) return;
  char c = Serial.read();
  if (c == 't') chayTatCa();
  else if (c == 'm') theoDoi();
  else if (c == 'l') baiVong();
  else if (c == 'w') baiWifi();
}
