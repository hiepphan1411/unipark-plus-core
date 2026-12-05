#include "am_thanh.h"

#include <ESP_I2S.h>
#include <driver/gpio.h>

#include "tn_giong.h"

namespace {

// Bảng IMA ADPCM chuẩn - phải khớp ma_hoa_adpcm() trong tools/tao_tai_nguyen.py
const int16_t BUOC_ADPCM[89] = {
    7,     8,     9,     10,    11,    12,    13,    14,    16,    17,    19,    21,    23,
    25,    28,    31,    34,    37,    41,    45,    50,    55,    60,    66,    73,    80,
    88,    97,    107,   118,   130,   143,   157,   173,   190,   209,   230,   253,   279,
    307,   337,   371,   408,   449,   494,   544,   598,   658,   724,   796,   876,   963,
    1060,  1166,  1282,  1411,  1552,  1707,  1878,  2066,  2272,  2499,  2749,  3024,  3327,
    3660,  4026,  4428,  4871,  5358,  5894,  6484,  7132,  7845,  8630,  9493,  10442, 11487,
    12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767};
const int8_t DOI_CHI_SO[8] = {-1, -1, -1, -1, 2, 4, 6, 8};

const int SO_MAU_KHOI = 256;

struct YeuCau {
  MaCau cau[4];
  uint8_t soCau;
  KieuChuong chuong;
  bool tit;
  bool dung;  // chỉ ngắt tiếng, không phát gì
};

I2SClass i2s;
QueueHandle_t hangDoi = nullptr;
volatile bool coYeuCauMoi = false;
volatile bool dangPhat = false;
volatile uint32_t lucGui = 0;
YeuCau yeuCauCho;
bool coYeuCauCho = false;
// Task loa có kẹt thì cũng không giữ màn đứng quá chừng này (câu dài nhất ngắn hơn)
const uint32_t PHAT_TOI_DA_MS = 15000;
volatile uint8_t amLuong = 70;
int chanBclk_ = -1, chanLrc_ = -1, chanDin_ = -1;
bool i2sDangBat = false;

int16_t khoiMono[SO_MAU_KHOI];
int16_t khoiStereo[SO_MAU_KHOI * 2];
int16_t bangSin[256];

// Có yêu cầu mới thì bỏ dở câu đang đọc - khách nghe trạng thái mới nhất
bool nenDung() { return coYeuCauMoi; }

void batI2s() {
  if (i2sDangBat) return;
  i2s.setPins(chanBclk_, chanLrc_, chanDin_);
  // Stereo L = R: MAX98357A để chân SD trống đọc (L+R)/2, chế độ mono của I2S có bản chỉ ra kênh trái
  i2sDangBat = i2s.begin(I2S_MODE_STD, GIONG_TAN_SO, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO);
  if (!i2sDangBat) Serial.println("[LOA] Khong khoi dong duoc I2S");
  // Sườn xung chậm lại: chân loa nằm sát chân DC/CS của màn, sườn gắt dội nhiễu sang
  gpio_set_drive_capability((gpio_num_t)chanBclk_, GPIO_DRIVE_CAP_0);
  gpio_set_drive_capability((gpio_num_t)chanLrc_, GPIO_DRIVE_CAP_0);
  gpio_set_drive_capability((gpio_num_t)chanDin_, GPIO_DRIVE_CAP_0);
}

// Nhả chân I2S khi im lặng: DIN chung chân GPIO8 với LED xanh trên board (sáng khi mức thấp) -
// để I2S chạy không thì LED sáng suốt. Kéo cao cho LED tắt.
void tatI2s() {
  if (!i2sDangBat) return;
  i2s.end();
  i2sDangBat = false;
  pinMode(chanDin_, OUTPUT);
  digitalWrite(chanDin_, HIGH);
}

void ghiKhoi(const int16_t *mono, int n) {
  if (!i2sDangBat) return;
  // Âm lượng theo bình phương để thang 0-100 nghe đều tai hơn; 100% = giữ nguyên
  int32_t heSo = (int32_t)amLuong * amLuong * 256 / 10000;
  for (int i = 0; i < n; i++) {
    int16_t v = (int16_t)(((int32_t)mono[i] * heSo) >> 8);
    khoiStereo[2 * i] = v;
    khoiStereo[2 * i + 1] = v;
  }
  i2s.write((uint8_t *)khoiStereo, n * 4);
}

void phatLang(uint16_t ms) {
  memset(khoiMono, 0, sizeof(khoiMono));
  uint32_t conLai = (uint32_t)GIONG_TAN_SO * ms / 1000;
  while (conLai > 0) {
    int n = conLai > SO_MAU_KHOI ? SO_MAU_KHOI : conLai;
    ghiKhoi(khoiMono, n);
    conLai -= n;
  }
}

// 1 nốt chuông: sin + hoạ âm bậc 2 (nghe giống chuông hơn sin trơn), vào 15ms rồi tắt dần hàm mũ.
// C3 không có FPU nên dùng bảng sin + pha số nguyên, chỉ tính float 1 lần cho hệ số tắt dần.
void phatNot(uint16_t tanSo, uint16_t daiMs, int16_t bienDo) {
  uint32_t soMau = (uint32_t)GIONG_TAN_SO * daiMs / 1000;
  uint32_t buocPha = (uint32_t)(((uint64_t)tanSo << 32) / GIONG_TAN_SO);
  uint32_t pha1 = 0, pha2 = 0;
  // Sau daiMs còn ~3% biên độ
  int32_t heSoTat = (int32_t)(expf(logf(0.03f) / soMau) * 32768.0f);
  int32_t baoHinh = 32767;
  // Vào 15ms: dòng qua loa tăng dần, nguồn không bị giật như khi vào gắt
  uint32_t mauVao = GIONG_TAN_SO * 15 / 1000;

  uint32_t i = 0;
  while (i < soMau) {
    if (nenDung()) return;
    int n = 0;
    while (n < SO_MAU_KHOI && i < soMau) {
      int32_t s = bangSin[pha1 >> 24] + (bangSin[pha2 >> 24] * 3 >> 3);
      int32_t bh = i < mauVao ? baoHinh * (int32_t)i / (int32_t)mauVao : baoHinh;
      khoiMono[n++] = (int16_t)((s * bh >> 15) * bienDo >> 15);
      pha1 += buocPha;
      pha2 += buocPha * 2;
      baoHinh = baoHinh * heSoTat >> 15;
      i++;
    }
    ghiKhoi(khoiMono, n);
  }
}

void phatCau(MaCau cau) {
  if (cau >= SO_CAU) return;
  const CauDoc &c = DANH_SACH_CAU[cau];
  int32_t duDoan = 0;
  int chiSo = 0;
  uint32_t i = 0;
  while (i < c.soMau) {
    if (nenDung()) return;
    int n = 0;
    while (n < SO_MAU_KHOI && i < c.soMau) {
      uint8_t b = c.duLieu[i >> 1];
      uint8_t ma = (i & 1) ? (b >> 4) : (b & 0x0F);
      int buoc = BUOC_ADPCM[chiSo];
      int delta = buoc >> 3;
      if (ma & 4) delta += buoc;
      if (ma & 2) delta += buoc >> 1;
      if (ma & 1) delta += buoc >> 2;
      duDoan += (ma & 8) ? -delta : delta;
      if (duDoan > 32767) duDoan = 32767;
      if (duDoan < -32768) duDoan = -32768;
      chiSo += DOI_CHI_SO[ma & 7];
      if (chiSo < 0) chiSo = 0;
      if (chiSo > 88) chiSo = 88;
      khoiMono[n++] = (int16_t)duDoan;
      i++;
    }
    ghiKhoi(khoiMono, n);
  }
}

void taskAmThanh(void *) {
  YeuCau yc;
  for (;;) {
    if (xQueueReceive(hangDoi, &yc, portMAX_DELAY) != pdTRUE) continue;
    dangPhat = true;
    coYeuCauMoi = false;
    if (yc.dung) {
      if (uxQueueMessagesWaiting(hangDoi) == 0) tatI2s();
      dangPhat = false;
      continue;
    }
    batI2s();
    phatLang(30);  // MAX98357A cần vài ms xung clock để thoát chế độ nghỉ, không mất âm đầu

    if (yc.tit) {
      phatNot(1568, 110, 9000);
    } else {
      if (yc.chuong == CHUONG_DING) {
        phatNot(784, 320, 11000);   // G5
        phatNot(659, 700, 11000);   // E5
        phatLang(80);
      } else if (yc.chuong == CHUONG_BAO_LOI) {
        phatNot(392, 180, 9000);    // G4
        phatLang(60);
        phatNot(392, 260, 9000);
        phatLang(80);
      }
      for (uint8_t k = 0; k < yc.soCau && !nenDung(); k++) {
        phatCau(yc.cau[k]);
        if (k + 1 < yc.soCau) phatLang(220);
      }
    }

    phatLang(40);
    if (uxQueueMessagesWaiting(hangDoi) == 0) tatI2s();
    dangPhat = false;
  }
}

void guiYeuCau(const YeuCau &yc) {
  yeuCauCho = yc;
  coYeuCauCho = true;
}

void guiNgay(const YeuCau &yc) {
  if (!hangDoi) return;
  lucGui = millis();
  coYeuCauMoi = true;
  xQueueOverwrite(hangDoi, &yc);
}

}  // namespace

void amThanhBatDau(int chanBclk, int chanLrc, int chanDin, uint8_t amLuongPhanTram) {
  chanBclk_ = chanBclk;
  chanLrc_ = chanLrc;
  chanDin_ = chanDin;
  amLuong = amLuongPhanTram > 100 ? 100 : amLuongPhanTram;
  pinMode(chanDin_, OUTPUT);
  digitalWrite(chanDin_, HIGH);  // LED xanh trên board tắt
  for (int i = 0; i < 256; i++) {
    bangSin[i] = (int16_t)(sinf(i * 2.0f * PI / 256.0f) * 32767.0f);
  }
  hangDoi = xQueueCreate(1, sizeof(YeuCau));
  // Ưu tiên cao hơn loop() (1) để vẽ màn hình không làm giật tiếng; i2s.write chờ DMA nên vẫn
  // nhường CPU cho loop()
  xTaskCreate(taskAmThanh, "am_thanh", 4096, nullptr, 3, nullptr);
}

void amThanhPhat(const MaCau *cacCau, uint8_t soCau, KieuChuong chuong) {
  YeuCau yc = {};
  yc.soCau = soCau > 4 ? 4 : soCau;
  for (uint8_t i = 0; i < yc.soCau; i++) yc.cau[i] = cacCau[i];
  yc.chuong = chuong;
  yc.tit = false;
  guiYeuCau(yc);
}

void amThanhPhat1(MaCau cau, KieuChuong chuong) { amThanhPhat(&cau, 1, chuong); }

void amThanhTit() {
  YeuCau yc = {};
  yc.tit = true;
  guiYeuCau(yc);
}

void amThanhDatAmLuong(uint8_t phanTram) { amLuong = phanTram > 100 ? 100 : phanTram; }

void amThanhChay() {
  if (!coYeuCauCho) return;
  coYeuCauCho = false;
  guiNgay(yeuCauCho);
}

bool amThanhDangPhat() {
  return (coYeuCauMoi || dangPhat) && millis() - lucGui < PHAT_TOI_DA_MS;
}

void amThanhDungVaCho(uint32_t toiDaMs) {
  if (!amThanhDangPhat()) return;
  YeuCau yc = {};
  yc.dung = true;
  guiNgay(yc);
  uint32_t batDau = millis();
  while (amThanhDangPhat() && millis() - batDau < toiDaMs) delay(5);
}
