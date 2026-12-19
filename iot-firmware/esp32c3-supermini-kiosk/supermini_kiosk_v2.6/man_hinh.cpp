#include "man_hinh.h"

#include <LovyanGFX.hpp>
#include <driver/gpio.h>
#include <soc/gpio_sig_map.h>
#include <lgfx/utility/lgfx_qrcode.h>
#include <time.h>

#include "tn_font.h"
#include "tn_logo.h"

// ===== Chân TFT trên Super Mini =====
// GPIO2 / GPIO9 là chân strapping: chỉ nối đầu vào trở kháng cao của TFT (CS, DC) cho chắc
// board vẫn khởi động bình thường. RES nối thẳng 3.3V (hết chân) - dùng reset mềm SWRESET.
#define TFT_SCK 4
#define TFT_MOSI 6
#define TFT_CS 2
#define TFT_DC 9

class LGFX_UniPark : public lgfx::LGFX_Device {
#if TFT_CHIP == 7789
  lgfx::Panel_ST7789 _panel;
#else
  lgfx::Panel_ST7735S _panel;
#endif
  lgfx::Bus_SPI _bus;

 public:
  LGFX_UniPark() {
    {
      auto cfg = _bus.config();
      cfg.spi_host = SPI2_HOST;
      cfg.spi_mode = 0;
      // ST7735S chạy ổn ở 27 MHz; ST7789 chịu được 40 MHz
      cfg.freq_write = TFT_CHIP == 7789 ? 40000000 : 27000000;
      // V2.5: đọc trạng thái màn qua SDA (spi_3wire) - ST7735S chỉ đọc được ở tần số thấp (~6 MHz trở xuống)
      cfg.freq_read = 4000000;
      cfg.spi_3wire = true;
      cfg.use_lock = true;
      // Không dùng DMA: I2S của loa xin/trả kênh GDMA mỗi câu nói, dễ làm hỏng kênh của màn (nhiễu rồi trắng)
      cfg.dma_channel = 0;
      cfg.pin_sclk = TFT_SCK;
      cfg.pin_mosi = TFT_MOSI;
      cfg.pin_miso = -1;
      cfg.pin_dc = TFT_DC;
      _bus.config(cfg);
      _panel.setBus(&_bus);
    }
    {
      auto cfg = _panel.config();
      cfg.pin_cs = TFT_CS;
      cfg.pin_rst = -1;
      cfg.pin_busy = -1;
      // RAM màn của chip: ST7789 240x320, ST7735S theo TFT_RAM_RONG/CAO (man_hinh.h).
      // Chỉ dùng để tính lề khi xoay 180 độ: lề = RAM - kích thước - lệch.
      cfg.memory_width = TFT_CHIP == 7789 ? 240 : TFT_RAM_RONG;
      cfg.memory_height = TFT_CHIP == 7789 ? 320 : TFT_RAM_CAO;
      cfg.panel_width = TFT_RONG;
      cfg.panel_height = TFT_CAO;
      cfg.offset_x = TFT_LECH_X;
      cfg.offset_y = TFT_LECH_Y;
      cfg.offset_rotation = 0;
      cfg.readable = false;
      cfg.invert = TFT_DAO_MAU;
      cfg.rgb_order = TFT_DOI_DO_XANH;
      cfg.dlen_16bit = false;
      // Tự xử lý bit giả khi đọc trạng thái (xem manDangTot)
      cfg.dummy_read_bits = 0;
      cfg.bus_shared = false;
      _panel.config(cfg);
    }
    setPanel(&_panel);
  }
};

namespace {

using lgfx::textdatum_t;

LGFX_UniPark lcd;
LGFX_Sprite bang(&lcd);

const int W = TFT_RONG;
const int H = TFT_CAO;
// Màn 128x128: bộ font/logo nhỏ + bố cục gọn riêng (các hàm vẽ rẽ nhánh theo NHO)
const bool NHO = TFT_CAO <= 160;
const int CAO_BANG = 64;  // 240 x 64 x 2 byte = 30 KB - đủ nhỏ cho C3 khi WiFi đang chạy

#if TFT_CAO <= 160
#define LOGO_KHOI_DONG LOGO_LON_128
#define LOGO_KHOI_DONG_KT LOGO_LON_128_KT
#define LOGO_DAU LOGO_NHO_128
#define LOGO_DAU_KT LOGO_NHO_128_KT
#define DL_FONT_NHO FONT_NHO_128
#define DL_FONT_THUONG FONT_THUONG_128
#define DL_FONT_TIEU_DE FONT_TIEU_DE_128
#define DL_FONT_SO_VUA FONT_SO_VUA_128
#define DL_FONT_SO_LON FONT_SO_LON_128
#else
#define LOGO_KHOI_DONG LOGO_LON
#define LOGO_KHOI_DONG_KT LOGO_LON_KT
#define LOGO_DAU LOGO_NHO
#define LOGO_DAU_KT LOGO_NHO_KT
#define DL_FONT_NHO FONT_NHO
#define DL_FONT_THUONG FONT_THUONG
#define DL_FONT_TIEU_DE FONT_TIEU_DE
#define DL_FONT_SO_VUA FONT_SO_VUA
#define DL_FONT_SO_LON FONT_SO_LON
#endif
int yBang = 0;

inline int Y(int y) { return y - yBang; }
inline bool trongBang(int y, int h) { return y < yBang + CAO_BANG && y + h > yBang; }

// ===== Bảng màu - tông tối của UniPark+ (brand #059669/#10b981, tint #7ff0c4) + màu trạng thái iOS =====
const uint32_t MAU_NEN_TREN = 0x07291F;
const uint32_t MAU_NEN_DUOI = 0x020B08;
const uint32_t MAU_THE = 0x0B2A21;
const uint32_t MAU_VIEN = 0x164536;
const uint32_t MAU_CHU = 0xFFFFFF;
const uint32_t MAU_CHU_PHU = 0x9DBDB2;
const uint32_t MAU_CHU_MO = 0x5C8577;
const uint32_t MAU_THUONG_HIEU = 0x10B981;
const uint32_t MAU_TINT = 0x7FF0C4;
const uint32_t MAU_OK = 0x30D158;
const uint32_t MAU_LOI = 0xFF453A;
const uint32_t MAU_CANH_BAO = 0xFF9F0A;
const uint32_t MAU_VANG = 0xFFD60A;
const uint32_t MAU_THONG_TIN = 0x0A84FF;

uint32_t tron(uint32_t a, uint32_t b, uint8_t t) {  // t/255 của a + phần còn lại của b
  uint32_t r = (((a >> 16) & 0xFF) * t + ((b >> 16) & 0xFF) * (255 - t)) / 255;
  uint32_t g = (((a >> 8) & 0xFF) * t + ((b >> 8) & 0xFF) * (255 - t)) / 255;
  uint32_t bl = ((a & 0xFF) * t + (b & 0xFF) * (255 - t)) / 255;
  return (r << 16) | (g << 8) | bl;
}

// ===== Font (VLW trong flash, nạp 1 lần) =====
lgfx::PointerWrapper duLieuFont[5];
lgfx::VLWfont fontNho, fontThuong, fontTieuDe, fontSoVua, fontSoLon;

void napFont(lgfx::VLWfont &font, lgfx::PointerWrapper &duLieu, const uint8_t *mang) {
  duLieu.set(mang);
  if (!font.loadFont(&duLieu)) Serial.println("[TFT] Nap font loi");
}

// ===== Nền: dải màu dọc + quầng sáng tròn mờ. Tính sẵn màu từng hàng, quầng sáng tra bảng =====
uint8_t hangR[TFT_CAO], hangG[TFT_CAO], hangB[TFT_CAO];
uint8_t bangQuang[256];
uint32_t mauQuang = MAU_THUONG_HIEU;
int quangX = W / 2, quangY = 0, quangR = W;

void datNen(uint32_t mau, int x, int y, int r, uint8_t doDam) {
  mauQuang = mau;
  quangX = x;
  quangY = y;
  quangR = r;
  for (int i = 0; i < 256; i++) {
    float t = 1.0f - sqrtf(i / 255.0f);
    bangQuang[i] = (uint8_t)(t * t * doDam);
  }
}

void tinhMauHang() {
  for (int y = 0; y < H; y++) {
    uint32_t c = tron(MAU_NEN_DUOI, MAU_NEN_TREN, (uint8_t)(y * 255 / (H - 1)));
    hangR[y] = c >> 16;
    hangG[y] = c >> 8;
    hangB[y] = c;
  }
}

inline uint16_t mau565DaoByte(uint8_t r, uint8_t g, uint8_t b) {
  uint16_t c = ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
  return (c >> 8) | (c << 8);  // buffer sprite 16 bit lưu RGB565 big-endian
}

void veNen() {
  uint16_t *buf = (uint16_t *)bang.getBuffer();
  int32_t r2 = (int32_t)quangR * quangR;
  uint8_t qr = mauQuang >> 16, qg = mauQuang >> 8, qb = mauQuang;
  for (int hang = 0; hang < CAO_BANG; hang++) {
    int y = yBang + hang;
    uint16_t *p = buf + hang * W;
    if (y >= H) {
      for (int x = 0; x < W; x++) p[x] = 0;
      continue;
    }
    uint8_t r = hangR[y], g = hangG[y], b = hangB[y];
    int32_t dy2 = (int32_t)(y - quangY) * (y - quangY);
    if (dy2 >= r2) {
      uint16_t c = mau565DaoByte(r, g, b);
      for (int x = 0; x < W; x++) p[x] = c;
      continue;
    }
    for (int x = 0; x < W; x++) {
      int32_t d2 = (int32_t)(x - quangX) * (x - quangX) + dy2;
      if (d2 >= r2) {
        p[x] = mau565DaoByte(r, g, b);
      } else {
        uint16_t a = bangQuang[(d2 * 255) / r2];
        p[x] = mau565DaoByte(r + ((qr - r) * a >> 8), g + ((qg - g) * a >> 8), b + ((qb - b) * a >> 8));
      }
    }
  }
}

// ===== Vẽ cơ bản (toạ độ tuyệt đối trên màn, tự trừ yBang) =====
void the(int x, int y, int w, int h, int r, uint32_t mau = MAU_THE, uint32_t vien = MAU_VIEN) {
  if (!trongBang(y, h)) return;
  bang.fillSmoothRoundRect(x, Y(y), w, h, r, vien);
  bang.fillSmoothRoundRect(x + 1, Y(y) + 1, w - 2, h - 2, r - 1, mau);
}

void chu(const char *s, int x, int yChan, lgfx::VLWfont &font, uint32_t mau,
         textdatum_t canh = textdatum_t::baseline_left) {
  if (!trongBang(yChan - font.maxAscent, font.maxAscent + font.maxDescent)) return;
  bang.setFont(&font);
  bang.setTextColor(mau);
  bang.setTextDatum(canh);
  bang.drawString(s, x, Y(yChan));
}

int rongChu(const char *s, lgfx::VLWfont &font) {
  bang.setFont(&font);
  return bang.textWidth(s);
}

// Ngắt dòng theo từ cho vừa rongMax; trả số dòng (tối đa toiDa)
int ngatDong(const char *s, lgfx::VLWfont &font, int rongMax, String *dong, int toiDa) {
  bang.setFont(&font);
  String conLai(s), hienTai;
  int so = 0;
  while (conLai.length() > 0 && so < toiDa) {
    int cach = conLai.indexOf(' ');
    String tu = cach < 0 ? conLai : conLai.substring(0, cach);
    conLai = cach < 0 ? "" : conLai.substring(cach + 1);
    String thu = hienTai.length() ? hienTai + " " + tu : tu;
    if (hienTai.length() == 0 || bang.textWidth(thu) <= rongMax) {
      hienTai = thu;
    } else {
      dong[so++] = hienTai;
      hienTai = tu;
    }
  }
  bool conChu = conLai.length() > 0;
  if (hienTai.length()) {
    if (so < toiDa) dong[so++] = hienTai;
    else conChu = true;
  }
  // Không đủ dòng: thêm "…" vào dòng cuối thay vì cắt mất chữ không báo
  if (conChu && so > 0) {
    String &cuoi = dong[so - 1];
    while (cuoi.length() > 0 && bang.textWidth(cuoi + "…") > rongMax) {
      int cat = cuoi.lastIndexOf(' ');
      cuoi = cat > 0 ? cuoi.substring(0, cat) : "";
    }
    cuoi += "…";
  }
  return so;
}

void viDong(int x, int y, int w, int h, int r, uint32_t mauNen, const char *s, uint32_t mauChu) {
  if (!trongBang(y, h)) return;
  bang.fillSmoothRoundRect(x, Y(y), w, h, r, mauNen);
  chu(s, x + w / 2, y + h / 2 + 5, fontNho, mauChu, textdatum_t::baseline_center);
}

void logoChu(int xGiua, int yChan, lgfx::VLWfont &font) {  // "UniPark" trắng + "+" xanh
  int w1 = rongChu("UniPark", font), w2 = rongChu("+", font);
  int x = xGiua - (w1 + w2) / 2;
  chu("UniPark", x, yChan, font, MAU_CHU);
  chu("+", x + w1, yChan, font, MAU_THUONG_HIEU);
}

void veBieuTuong(BieuTuong bt, int cx, int cyTuyetDoi, int R, uint32_t mauNen) {
  int cy = Y(cyTuyetDoi);
  const uint32_t T = MAU_CHU;
  auto L = [&](float x0, float y0, float x1, float y1, float day) {
    bang.drawWideLine((int32_t)(cx + x0 * R), (int32_t)(cy + y0 * R), (int32_t)(cx + x1 * R),
                      (int32_t)(cy + y1 * R), day * R, T);
  };
  auto O = [&](float x, float y, float r, uint32_t mau) {
    bang.fillSmoothCircle((int32_t)(cx + x * R), (int32_t)(cy + y * R), (int32_t)(r * R), mau);
  };
  auto HCN = [&](float x, float y, float w, float h, float r, uint32_t mau) {
    bang.fillSmoothRoundRect((int32_t)(cx + x * R), (int32_t)(cy + y * R), (int32_t)(w * R),
                             (int32_t)(h * R), (int32_t)(r * R), mau);
  };
  switch (bt) {
    case BT_DAU_TICH:
      L(-0.40f, 0.02f, -0.12f, 0.30f, 0.09f);
      L(-0.12f, 0.30f, 0.42f, -0.28f, 0.09f);
      break;
    case BT_DAU_X:
      L(-0.28f, -0.28f, 0.28f, 0.28f, 0.09f);
      L(-0.28f, 0.28f, 0.28f, -0.28f, 0.09f);
      break;
    case BT_CHAM_THAN:
      L(0, -0.42f, 0, 0.10f, 0.10f);
      O(0, 0.36f, 0.10f, T);
      break;
    case BT_VAO:
      L(0, 0.42f, 0, -0.36f, 0.09f);
      L(-0.30f, -0.08f, 0, -0.40f, 0.09f);
      L(0.30f, -0.08f, 0, -0.40f, 0.09f);
      break;
    case BT_RA:
      L(-0.42f, 0, 0.36f, 0, 0.09f);
      L(0.08f, -0.30f, 0.40f, 0, 0.09f);
      L(0.08f, 0.30f, 0.40f, 0, 0.09f);
      break;
    case BT_KHUON_MAT:
      for (int sx = -1; sx <= 1; sx += 2) {
        for (int sy = -1; sy <= 1; sy += 2) {
          L(sx * 0.52f, sy * 0.52f, sx * 0.52f, sy * 0.28f, 0.06f);
          L(sx * 0.52f, sy * 0.52f, sx * 0.28f, sy * 0.52f, 0.06f);
        }
      }
      O(-0.15f, -0.10f, 0.07f, T);
      O(0.15f, -0.10f, 0.07f, T);
      bang.fillArc(cx, cy + (int)(0.02f * R), (int)(0.20f * R), (int)(0.28f * R), 25, 155, T);
      break;
    case BT_THE:
      HCN(-0.48f, -0.32f, 0.96f, 0.64f, 0.10f, T);
      HCN(-0.40f, -0.24f, 0.80f, 0.48f, 0.05f, mauNen);
      HCN(-0.40f, -0.14f, 0.80f, 0.11f, 0, T);
      HCN(-0.30f, 0.06f, 0.20f, 0.09f, 0.02f, T);
      break;
    case BT_DIEN_THOAI:
      HCN(-0.27f, -0.46f, 0.54f, 0.92f, 0.10f, T);
      HCN(-0.19f, -0.36f, 0.38f, 0.66f, 0.03f, mauNen);
      O(0, 0.385f, 0.045f, mauNen);
      break;
    case BT_BIEN_SO:
      HCN(-0.50f, -0.28f, 1.00f, 0.56f, 0.08f, T);
      HCN(-0.43f, -0.21f, 0.86f, 0.42f, 0.04f, mauNen);
      L(-0.26f, -0.05f, 0.26f, -0.05f, 0.045f);
      L(-0.16f, 0.09f, 0.16f, 0.09f, 0.045f);
      break;
    case BT_MAT_MANG:
      bang.fillArc(cx, cy + (int)(0.28f * R), (int)(0.60f * R), (int)(0.70f * R), 225, 315, T);
      bang.fillArc(cx, cy + (int)(0.28f * R), (int)(0.36f * R), (int)(0.46f * R), 225, 315, T);
      O(0, 0.28f, 0.08f, T);
      L(-0.42f, -0.42f, 0.42f, 0.42f, 0.06f);
      break;
    case BT_BAO_VE:
      O(0, -0.20f, 0.17f, T);
      bang.fillArc(cx, cy + (int)(0.40f * R), 0, (int)(0.36f * R), 180, 360, T);
      break;
  }
}

// ===== Bố cục theo chiều cao màn =====
struct BoCuc {
  int dauCao, dongHoChan, ngayChan, choY, choCao, congY, congCao, chanY, chanCao;
};
BoCuc bc;

void tinhBoCuc() {
  if (NHO) {
    bc = {18, 54, 68, 74, 26, 104, 21, H, 0};  // không có dòng chân trang
  } else if (H >= 320) {
    bc = {38, 106, 130, 144, 72, 224, 50, 282, 30};
  } else if (H >= 280) {
    bc = {34, 94, 116, 128, 64, 200, 44, 250, 26};
  } else {
    bc = {30, 82, 100, 108, 56, 170, 38, 212, 24};
  }
}

// ===== Trạng thái màn =====
enum ManNen : uint8_t { NEN_KHOI_DONG, NEN_TONG_QUAN, NEN_THANH_TOAN };
ManNen manNen = NEN_KHOI_DONG;

char khoiDongBuoc[64] = "";
uint8_t khoiDongPhanTram = 0;

ThongTinTongQuan tq = {};
bool daCoTongQuan = false;

struct {
  bool bat;
  long soTien;
  long soPhut;
  char bienSo[20];
  uint32_t batDau;
  QRCode qr;
  uint8_t duLieuQr[1200];  // đủ cho QR phiên bản 20 (97x97 module)
} tt;
const uint32_t THANH_TOAN_TOI_DA_MS = 10UL * 60 * 1000;

struct {
  bool bat;
  LoaiThongBao loai;
  BieuTuong bieuTuong;
  char nhan[32];
  char tieuDe[80];
  char moTa[160];
  char bienSo[20];
  uint32_t batDau;
  uint32_t thoiGian;
} tb;
const uint32_t THONG_BAO_TOI_DA_MS = 40000;

int giayDaVe = -1;
uint32_t lanVeHieuUng = 0;
uint32_t lanDoiChan = 0;
bool chanHienSuKien = false;

uint32_t mauTheoLoai(LoaiThongBao loai) {
  switch (loai) {
    case TB_THANH_CONG: return MAU_OK;
    case TB_LOI: return MAU_LOI;
    case TB_CANH_BAO: return MAU_CANH_BAO;
    case TB_THONG_TIN: return MAU_THONG_TIN;
    default: return MAU_THUONG_HIEU;
  }
}

// ===== Màn khởi động =====
void veKhoiDongNho() {
  if (trongBang(8, LOGO_KHOI_DONG_KT)) {
    bang.pushAlphaImage(W / 2 - LOGO_KHOI_DONG_KT / 2, Y(8), LOGO_KHOI_DONG_KT, LOGO_KHOI_DONG_KT,
                        (const lgfx::argb8888_t *)LOGO_KHOI_DONG);
  }
  logoChu(W / 2, 80, fontTieuDe);
  int rong = W - 40, y = 92;
  if (trongBang(y, 4)) {
    bang.fillSmoothRoundRect(W / 2 - rong / 2, Y(y), rong, 4, 2, MAU_VIEN);
    int dai = rong * khoiDongPhanTram / 100;
    if (dai >= 4) bang.fillSmoothRoundRect(W / 2 - rong / 2, Y(y), dai, 4, 2, MAU_THUONG_HIEU);
  }
  chu(khoiDongBuoc, W / 2, 114, fontNho, MAU_CHU_PHU, textdatum_t::baseline_center);
}

void veKhoiDong() {
  if (NHO) {
    veKhoiDongNho();
    return;
  }
  int cy = H * 36 / 100;
  if (trongBang(cy - 58, LOGO_KHOI_DONG_KT)) {
    bang.pushAlphaImage(W / 2 - LOGO_KHOI_DONG_KT / 2, Y(cy - 58), LOGO_KHOI_DONG_KT, LOGO_KHOI_DONG_KT,
                        (const lgfx::argb8888_t *)LOGO_KHOI_DONG);
  }
  logoChu(W / 2, cy + 66, fontTieuDe);
  chu("Bãi đỗ xe thông minh", W / 2, cy + 88, fontNho, MAU_CHU_PHU, textdatum_t::baseline_center);

  int y = H * 80 / 100;
  int rong = 168;
  if (trongBang(y, 6)) {
    bang.fillSmoothRoundRect(W / 2 - rong / 2, Y(y), rong, 6, 3, MAU_VIEN);
    int dai = rong * khoiDongPhanTram / 100;
    if (dai >= 6) bang.fillSmoothRoundRect(W / 2 - rong / 2, Y(y), dai, 6, 3, MAU_THUONG_HIEU);
  }
  chu(khoiDongBuoc, W / 2, y + 26, fontNho, MAU_CHU_PHU, textdatum_t::baseline_center);
  if (H >= 280) {
    chu("UniPark+ Kiosk · ESP32-C3", W / 2, H - 10, fontNho, MAU_CHU_MO, textdatum_t::baseline_center);
  }
}

// ===== Màn tổng quan =====
const char *THU[] = {"Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"};

void trangThaiHeThong(const char *&noiDung, uint32_t &mau) {
  if (!tq.wifi) {
    noiDung = NHO ? "Mất WiFi" : "Mất kết nối WiFi - đang thử lại";
    mau = MAU_LOI;
  } else if (!tq.mqtt) {
    noiDung = NHO ? "Mất máy chủ" : "Mất kết nối máy chủ - đang thử lại";
    mau = MAU_LOI;
  } else if (!tq.mayChu) {
    noiDung = NHO ? "Máy chủ lỗi" : "Máy chủ không phản hồi";
    mau = MAU_CANH_BAO;
  } else if (tq.boDieuKhien == 0) {
    noiDung = NHO ? "Mất bộ điều khiển" : "Bộ điều khiển cổng mất kết nối";
    mau = MAU_LOI;
  } else {
    noiDung = "Ổn định";  // ngắn để chừa chỗ cho "Vãng lai: bật" bên phải
    mau = MAU_OK;
  }
}

void veDauTongQuan() {
  int cy = bc.dauCao / 2 + 2;
  if (trongBang(cy - 11, 22)) {
    bang.pushAlphaImage(12, Y(cy - 11), LOGO_DAU_KT, LOGO_DAU_KT, (const lgfx::argb8888_t *)LOGO_DAU);
  }
  int wUni = rongChu("UniPark", fontThuong);
  chu("UniPark", 40, cy + 6, fontThuong, MAU_CHU);
  chu("+", 40 + wUni, cy + 6, fontThuong, MAU_THUONG_HIEU);

  const char *nhan;
  uint32_t mau;
  if (!tq.wifi || !tq.mqtt) {
    nhan = "Ngoại tuyến";
    mau = MAU_LOI;
  } else if (!tq.mayChu || tq.boDieuKhien == 0) {
    nhan = "Có sự cố";
    mau = MAU_CANH_BAO;
  } else {
    nhan = "Trực tuyến";
    mau = MAU_OK;
  }
  int w = rongChu(nhan, fontNho) + 24;
  int x = W - 12 - w;
  if (trongBang(cy - 10, 20)) {
    bang.fillSmoothRoundRect(x, Y(cy - 10), w, 20, 10, tron(mau, MAU_NEN_TREN, 45));
    bang.fillSmoothCircle(x + 10, Y(cy), 3, mau);
  }
  chu(nhan, x + 17, cy + 5, fontNho, mau);
}

void veDongHo() {
  struct tm t;
  bool coGio = getLocalTime(&t, 0) && t.tm_year + 1900 >= 2024;
  char gio[3] = "--", phut[3] = "--";
  if (coGio) {
    snprintf(gio, sizeof(gio), "%02d", t.tm_hour);
    snprintf(phut, sizeof(phut), "%02d", t.tm_min);
  }
  int wGio = rongChu(gio, fontSoLon), wHai = rongChu(":", fontSoLon), wPhut = rongChu(phut, fontSoLon);
  int x = W / 2 - (wGio + wHai + wPhut) / 2;
  uint32_t mauSo = coGio ? MAU_CHU : MAU_CHU_MO;
  chu(gio, x, bc.dongHoChan, fontSoLon, mauSo);
  // Dấu ":" nhấp nháy theo giây
  chu(":", x + wGio, bc.dongHoChan - (NHO ? 2 : 3), fontSoLon,
      (coGio && t.tm_sec % 2 == 0) ? MAU_THUONG_HIEU : tron(MAU_THUONG_HIEU, MAU_NEN_TREN, 70));
  chu(phut, x + wGio + wHai, bc.dongHoChan, fontSoLon, mauSo);

  char ngay[48];
  if (coGio && NHO) {
    snprintf(ngay, sizeof(ngay), "%s, %02d/%02d", THU[t.tm_wday], t.tm_mday, t.tm_mon + 1);
  } else if (coGio) {
    snprintf(ngay, sizeof(ngay), "%s, %02d/%02d/%04d", THU[t.tm_wday], t.tm_mday, t.tm_mon + 1,
             t.tm_year + 1900);
  } else {
    snprintf(ngay, sizeof(ngay), NHO ? "Đồng bộ giờ…" : "Đang đồng bộ thời gian…");
  }
  chu(ngay, W / 2, bc.ngayChan, fontNho, MAU_CHU_PHU, textdatum_t::baseline_center);
}

void veSoCho() {
  int x = 12, y = bc.choY, w = W - 24, h = bc.choCao;
  the(x, y, w, h, 16);
  bool het = tq.coSoCho && tq.choTrong <= 0;
  uint32_t mauMuc = !tq.coSoCho ? MAU_CHU_MO
                    : het       ? MAU_LOI
                    : tq.tongCho > 0 && tq.choTrong * 10 <= tq.tongCho * 3 ? MAU_CANH_BAO
                                                                       : MAU_OK;
  bool gon = h < 64;
  chu(het ? "BÃI ĐÃ HẾT CHỖ" : "CHỖ TRỐNG", x + 16, y + (gon ? 18 : 22), fontNho, het ? MAU_LOI : MAU_CHU_PHU);

  char so[12], tong[12];
  if (tq.coSoCho) {
    snprintf(so, sizeof(so), "%d", tq.choTrong);
    snprintf(tong, sizeof(tong), "/%d", tq.tongCho);
  } else {
    snprintf(so, sizeof(so), "--");
    tong[0] = 0;
  }
  int chan = y + h - (gon ? 8 : 13);
  chu(so, x + 16, chan, fontSoVua, het ? MAU_LOI : MAU_CHU);
  chu(tong, x + 18 + rongChu(so, fontSoVua), chan, fontThuong, MAU_CHU_PHU);

  // Vòng tỉ lệ lấp đầy bên phải
  int r = h / 2 - 9;
  int cx = x + w - 16 - r, cy = y + h / 2;
  if (trongBang(cy - r, r * 2 + 1)) {
    bang.fillArc(cx, Y(cy), r - 6, r, 0, 360, MAU_VIEN);
    if (tq.coSoCho && tq.tongCho > 0) {
      int daGui = tq.tongCho - tq.choTrong;
      if (daGui < 0) daGui = 0;
      float goc = 360.0f * daGui / tq.tongCho;
      if (goc > 0.5f) bang.fillArc(cx, Y(cy), r - 6, r, -90, -90 + goc, mauMuc);
    }
  }
  char phanTram[8];
  if (tq.coSoCho && tq.tongCho > 0) {
    snprintf(phanTram, sizeof(phanTram), "%d%%", (tq.tongCho - tq.choTrong) * 100 / tq.tongCho);
  } else {
    snprintf(phanTram, sizeof(phanTram), "--");
  }
  chu(phanTram, cx, cy + 5, fontNho, MAU_CHU, textdatum_t::baseline_center);
}

void veMotCong(int x, int y, int w, int h, const char *ten, TrangThaiCongHienThi tt) {
  the(x, y, w, h, 14);
  uint32_t mauDen;
  const char *chuTrangThai;
  switch (tt) {
    case CONG_RANH: mauDen = MAU_LOI; chuTrangThai = "Sẵn sàng"; break;
    case CONG_CHO: mauDen = MAU_VANG; chuTrangThai = "Đang xử lý"; break;
    case CONG_MO: mauDen = MAU_OK; chuTrangThai = "Đang mở"; break;
    default: mauDen = MAU_CHU_MO; chuTrangThai = "Chưa rõ"; break;
  }
  bool gon = h < 44;
  int yDong1 = y + (gon ? 15 : 19);
  if (trongBang(yDong1 - 8, 10)) bang.fillSmoothCircle(x + 14, Y(yDong1 - 4), 4, mauDen);
  chu(ten, x + 24, yDong1, fontNho, MAU_CHU_PHU);
  chu(chuTrangThai, x + 12, y + h - (gon ? 7 : 11), gon ? fontNho : fontThuong,
      tt == CONG_CHO ? MAU_VANG : tt == CONG_MO ? MAU_OK : MAU_CHU);
}

void veCong() {
  int w = (W - 24 - 8) / 2;
  veMotCong(12, bc.congY, w, bc.congCao, "Cổng vào", tq.cong[0]);
  veMotCong(12 + w + 8, bc.congY, w, bc.congCao, "Cổng ra", tq.cong[1]);
}

void veChan() {
  int x = 12, y = bc.chanY, w = W - 24, h = bc.chanCao;
  the(x, y, w, h, h / 2);
  const char *noiDung;
  uint32_t mau;
  trangThaiHeThong(noiDung, mau);
  // Hệ thống ổn định thì xen kẽ hiện sự kiện gần nhất
  if (mau == MAU_OK && chanHienSuKien && tq.suKienGanNhat[0]) {
    noiDung = tq.suKienGanNhat;
    mau = MAU_TINT;
  }
  int cy = y + h / 2;
  if (trongBang(cy - 4, 9)) bang.fillSmoothCircle(x + 14, Y(cy), 4, mau);
  chu(noiDung, x + 26, cy + 5, fontNho, mau == MAU_OK || mau == MAU_TINT ? MAU_CHU_PHU : mau);
  if (mau == MAU_OK) {
    chu(tq.vangLaiBat ? "Vãng lai: bật" : "Vãng lai: tắt", x + w - 14, cy + 5, fontNho, MAU_CHU_MO,
        textdatum_t::baseline_right);
  }
}

// ----- Bản 128x128: đầu trang, đồng hồ, ô số chỗ, 2 cổng (hoặc dòng sự cố) - không có chân trang
void veTongQuanNho() {
  if (trongBang(3, LOGO_DAU_KT)) {
    bang.pushAlphaImage(5, Y(3), LOGO_DAU_KT, LOGO_DAU_KT, (const lgfx::argb8888_t *)LOGO_DAU);
  }
  int wUni = rongChu("UniPark", fontNho);
  chu("UniPark", 23, 14, fontNho, MAU_CHU);
  chu("+", 23 + wUni, 14, fontNho, MAU_THUONG_HIEU);
  const char *suCo;
  uint32_t mauHeThong;
  trangThaiHeThong(suCo, mauHeThong);
  if (trongBang(4, 12)) {
    bang.fillSmoothCircle(W - 10, Y(10), 5, tron(mauHeThong, MAU_NEN_TREN, 60));
    bang.fillSmoothCircle(W - 10, Y(10), 3, mauHeThong);
  }

  veDongHo();

  // Ô số chỗ: nhãn trái, số phải, thanh lấp đầy mảnh ở đáy
  int x = 4, y = bc.choY, w = W - 8, h = bc.choCao;
  the(x, y, w, h, 8);
  bool het = tq.coSoCho && tq.choTrong <= 0;
  chu(het ? "Full" : "Slot", x + 8, y + 15, fontNho, het ? MAU_LOI : MAU_CHU_PHU);
  char so[12], tong[12];
  if (tq.coSoCho) {
    snprintf(so, sizeof(so), "%d", tq.choTrong);
    snprintf(tong, sizeof(tong), "/%d", tq.tongCho);
  } else {
    snprintf(so, sizeof(so), "--");
    tong[0] = 0;
  }
  int wTong = rongChu(tong, fontNho);
  chu(tong, x + w - 8, y + 17, fontNho, MAU_CHU_PHU, textdatum_t::baseline_right);
  chu(so, x + w - 9 - wTong, y + 17, fontSoVua, het ? MAU_LOI : MAU_CHU, textdatum_t::baseline_right);
  if (trongBang(y + h - 6, 3)) {
    int dai = w - 16;
    bang.fillRect(x + 8, Y(y + h - 6), dai, 2, MAU_VIEN);
    if (tq.coSoCho && tq.tongCho > 0) {
      int daGui = constrain(tq.tongCho - tq.choTrong, 0, tq.tongCho);
      uint32_t mau = het ? MAU_LOI : tq.choTrong * 10 <= tq.tongCho * 3 ? MAU_CANH_BAO : MAU_OK;
      bang.fillRect(x + 8, Y(y + h - 6), dai * daGui / tq.tongCho, 2, mau);
    }
  }

  // Hàng cuối: có sự cố thì báo sự cố, không thì 2 cổng (chấm màu = màu đèn giao thông)
  y = bc.congY;
  h = bc.congCao;
  if (mauHeThong != MAU_OK) {
    the(4, y, W - 8, h, 8);
    String dong[1];
    ngatDong(suCo, fontNho, W - 26, dong, 1);
    if (trongBang(y + h / 2 - 3, 7)) bang.fillSmoothCircle(12, Y(y + h / 2), 3, mauHeThong);
    chu(dong[0].c_str(), 20, y + h / 2 + 4, fontNho, mauHeThong);
    return;
  }
  int wCong = (W - 8 - 4) / 2;
  const char *ten[2] = {"Vào", "Ra"};  // "Cổng vào" không vừa ô 58px
  for (int c = 0; c < 2; c++) {
    int xc = 4 + c * (wCong + 4);
    the(xc, y, wCong, h, 8);
    uint32_t mauDen = tq.cong[c] == CONG_MO     ? MAU_OK
                      : tq.cong[c] == CONG_CHO  ? MAU_VANG
                      : tq.cong[c] == CONG_RANH ? MAU_LOI
                                                : MAU_CHU_MO;
    if (trongBang(y + h / 2 - 3, 7)) bang.fillSmoothCircle(xc + 8, Y(y + h / 2), 3, mauDen);
    chu(ten[c], xc + 14, y + h / 2 + 4, fontNho, MAU_CHU_PHU);
  }
}

void veTongQuan() {
  if (NHO) {
    veTongQuanNho();
    return;
  }
  veDauTongQuan();
  veDongHo();
  veSoCho();
  veCong();
  veChan();
}

// ===== Màn QR thanh toán =====
struct BoCucThanhToan {
  int tieuDeChan, phuDeChan, qrY, qrCanh, tienChan, thongTinChan;
};

BoCucThanhToan boCucThanhToan() {
  BoCucThanhToan b;
  if (NHO) {
    // 128x128: chỉ QR + số tiền, loa đã đọc hướng dẫn. QR cạnh 106 -> module 2px cho QR tới 49x49
    b.tieuDeChan = b.phuDeChan = b.thongTinChan = -1;
    b.qrY = 1;
    b.qrCanh = 106;
    b.tienChan = 125;
    return b;
  }
  bool rong = H >= 280;
  b.tieuDeChan = rong ? 26 : 22;
  b.phuDeChan = rong ? 44 : -1;
  b.qrY = rong ? 54 : 32;
  int duoi = rong ? 62 : 50;
  b.qrCanh = min(W - 24, H - b.qrY - duoi);
  b.tienChan = b.qrY + b.qrCanh + (rong ? 34 : 28);
  b.thongTinChan = b.tienChan + (rong ? 20 : 17);
  return b;
}

void dinhDangTien(long soTien, char *out, size_t n) {  // 15000 -> "15.000đ"
  char so[20];
  snprintf(so, sizeof(so), "%ld", soTien < 0 ? 0 : soTien);
  int len = strlen(so), j = 0;
  for (int i = 0; i < len && j < (int)n - 4; i++) {
    out[j++] = so[i];
    if ((len - i - 1) % 3 == 0 && i < len - 1) out[j++] = '.';
  }
  strcpy(out + j, "đ");
}

void veThanhToan() {
  BoCucThanhToan b = boCucThanhToan();
  if (b.tieuDeChan > 0) {
    chu("Thanh toán phí gửi xe", W / 2, b.tieuDeChan, fontThuong, MAU_CHU, textdatum_t::baseline_center);
  }
  if (b.phuDeChan > 0) {
    chu("Quét mã bằng ứng dụng ngân hàng", W / 2, b.phuDeChan, fontNho, MAU_CHU_PHU,
        textdatum_t::baseline_center);
  }

  int x0 = (W - b.qrCanh) / 2;
  if (trongBang(b.qrY, b.qrCanh)) {
    bang.fillSmoothRoundRect(x0, Y(b.qrY), b.qrCanh, b.qrCanh, NHO ? 6 : 14, 0xFFFFFFu);
    int n = tt.qr.size;
    int o = b.qrCanh / (n + 4);  // chừa lề trắng >= 2 module mỗi bên
    if (o < 2) o = b.qrCanh / (n + 2);  // màn nhỏ: bớt lề để module không xuống 1px
    if (n > 0 && o > 0) {
      int canh = o * n;
      int qx = x0 + (b.qrCanh - canh) / 2, qy = b.qrY + (b.qrCanh - canh) / 2;
      for (int hang = 0; hang < n; hang++) {
        int y = qy + hang * o;
        if (!trongBang(y, o)) continue;
        int cot = 0;
        while (cot < n) {  // gộp các module đen liền nhau thành 1 hình chữ nhật
          if (!lgfx_qrcode_getModule(&tt.qr, cot, hang)) {
            cot++;
            continue;
          }
          int dau = cot;
          while (cot < n && lgfx_qrcode_getModule(&tt.qr, cot, hang)) cot++;
          bang.fillRect(qx + dau * o, Y(y), (cot - dau) * o, o, 0x061A14u);
        }
      }
    }
  }

  char tien[24];
  dinhDangTien(tt.soTien, tien, sizeof(tien));
  chu(tien, W / 2, b.tienChan, fontSoVua, MAU_TINT, textdatum_t::baseline_center);

  if (b.thongTinChan < 0) return;
  char thongTin[64];
  long gio = tt.soPhut / 60, phut = tt.soPhut % 60;
  if (gio > 0) {
    snprintf(thongTin, sizeof(thongTin), "%s · %ld giờ %ld phút", tt.bienSo, gio, phut);
  } else {
    snprintf(thongTin, sizeof(thongTin), "%s · %ld phút", tt.bienSo, phut);
  }
  chu(thongTin, W / 2, b.thongTinChan, fontNho, MAU_CHU_PHU, textdatum_t::baseline_center);
}

// ===== Màn thông báo =====
struct BoCucThongBao {
  int nhanY, iconY, iconR, khoangTieuDe;
};

// Có biển số thì kéo biểu tượng lên + thu nhỏ để còn chỗ cho 2 dòng mô tả
BoCucThongBao boCucThongBao() {
  if (NHO) return {0, 36, 17, 21};
  if (H >= 300) return tb.bienSo[0] ? BoCucThongBao{12, H / 4, 38, 40} : BoCucThongBao{12, H * 31 / 100, 44, 44};
  return {8, 70, 28, 32};
}

void veIconThongBao() {
  BoCucThongBao b = boCucThongBao();
  uint32_t mau = mauTheoLoai(tb.loai);
  int R = b.iconR;
  if (!trongBang(b.iconY - R - 12, (R + 12) * 2)) return;
  int cy = Y(b.iconY);
  int vanhTrong = R + (NHO ? 3 : 6), vanhNgoai = R + (NHO ? 6 : 10);
  if (tb.loai == TB_DANG_XU_LY) {
    // Vòng xoay quanh biểu tượng
    bang.fillArc(W / 2, cy, vanhTrong, vanhNgoai, 0, 360, tron(mau, MAU_NEN_TREN, 60));
    float goc = (millis() / 3) % 360;
    bang.fillArc(W / 2, cy, vanhTrong, vanhNgoai, goc, goc + 110, mau);
  } else {
    bang.fillSmoothCircle(W / 2, cy, vanhNgoai, tron(mau, MAU_NEN_TREN, 55));
  }
  bang.fillSmoothCircle(W / 2, cy, R, mau);
  veBieuTuong(tb.bieuTuong, W / 2, b.iconY, R, mau);
}

int yBienSo() { return H - (NHO ? 25 : H >= 300 ? 60 : 50); }

void veThongBao() {
  BoCucThongBao b = boCucThongBao();
  uint32_t mau = mauTheoLoai(tb.loai);

  if (tb.nhan[0] && NHO) {
    chu(tb.nhan, W / 2, 11, fontNho, tron(mau, 0xFFFFFF, 170), textdatum_t::baseline_center);
  } else if (tb.nhan[0]) {
    int w = rongChu(tb.nhan, fontNho) + 28;
    viDong(W / 2 - w / 2, b.nhanY, w, 24, 12, tron(mau, MAU_NEN_TREN, 50), tb.nhan, tron(mau, 0xFFFFFF, 140));
  }
  veIconThongBao();

  bool coBien = tb.bienSo[0] != 0;
  String dong[3];
  int yChan = b.iconY + b.iconR + b.khoangTieuDe;
  int dongTieuDe = NHO ? 17 : 28, dongMoTa = NHO ? 13 : 21;
  lgfx::VLWfont &fontMoTa = NHO ? fontNho : fontThuong;
  // Màn nhỏ không có biển số: cho tiêu đề 3 dòng ("Nhận diện khuôn mặt thất bại")
  int soDongTieuDe = ngatDong(tb.tieuDe, fontTieuDe, W - (NHO ? 8 : 28), dong, NHO && !coBien ? 3 : 2);
  for (int i = 0; i < soDongTieuDe; i++) {
    chu(dong[i].c_str(), W / 2, yChan, fontTieuDe, MAU_CHU, textdatum_t::baseline_center);
    yChan += dongTieuDe;
  }
  yChan += -2;
  int gioiHanDuoi = coBien ? yBienSo() - (NHO ? 4 : 10) : H - (NHO ? 5 : 12);
  int toiDaDong = constrain((gioiHanDuoi - yChan) / dongMoTa + 1, 0, 3);
  int soDongMoTa = ngatDong(tb.moTa, fontMoTa, W - (NHO ? 8 : 32), dong, toiDaDong);
  for (int i = 0; i < soDongMoTa; i++) {
    chu(dong[i].c_str(), W / 2, yChan, fontMoTa, MAU_CHU_PHU, textdatum_t::baseline_center);
    yChan += dongMoTa;
  }

  if (coBien) {
    // Biển số kiểu biển Việt Nam: nền trắng, viền đen, chữ đậm
    int cao = NHO ? 22 : H >= 300 ? 42 : 36;
    int w = rongChu(tb.bienSo, fontSoVua) + (NHO ? 12 : 30);
    int vao = NHO ? 2 : 3;
    int y = yBienSo();
    if (trongBang(y, cao)) {
      bang.fillSmoothRoundRect(W / 2 - w / 2, Y(y), w, cao, NHO ? 4 : 8, 0xF2F2F2u);
      bang.drawRoundRect(W / 2 - w / 2 + vao, Y(y) + vao, w - vao * 2, cao - vao * 2, NHO ? 3 : 5,
                         0x1C1C1Eu);
    }
    chu(tb.bienSo, W / 2, y + cao - (NHO ? 5 : H >= 300 ? 10 : 8), fontSoVua, 0x1C1C1E,
        textdatum_t::baseline_center);
  }

  // Thanh đếm lùi thời gian hiển thị
  int dayThanh = NHO ? 2 : 3;
  if (tb.thoiGian > 0 && trongBang(H - dayThanh, dayThanh)) {
    uint32_t daQua = millis() - tb.batDau;
    int dai = daQua >= tb.thoiGian ? 0 : (int)((uint64_t)W * (tb.thoiGian - daQua) / tb.thoiGian);
    bang.fillRect(0, Y(H - dayThanh), W, dayThanh, tron(mau, MAU_NEN_DUOI, 50));
    bang.fillRect(0, Y(H - dayThanh), dai, dayThanh, mau);
  }
}

// ===== Điều phối vẽ =====
void caiNenTheoMan() {
  if (tb.bat) {
    datNen(mauTheoLoai(tb.loai), W / 2, boCucThongBao().iconY, W * 3 / 4, 90);
  } else if (manNen == NEN_THANH_TOAN) {
    datNen(MAU_THUONG_HIEU, W / 2, H / 2, W * 3 / 4, 70);
  } else if (manNen == NEN_KHOI_DONG) {
    datNen(MAU_THUONG_HIEU, W / 2, NHO ? 34 : H * 36 / 100, W * 7 / 10, 80);
  } else {
    datNen(MAU_THUONG_HIEU, W - 20, -10, W * 3 / 4, 55);
  }
}

void veVung(int yTu, int yDen) {
  if (yTu < 0) yTu = 0;
  if (yDen > H) yDen = H;
  for (int y0 = (yTu / CAO_BANG) * CAO_BANG; y0 < yDen; y0 += CAO_BANG) {
    yBang = y0;
    veNen();
    if (tb.bat) {
      veThongBao();
    } else if (manNen == NEN_THANH_TOAN) {
      veThanhToan();
    } else if (manNen == NEN_KHOI_DONG) {
      veKhoiDong();
    } else {
      veTongQuan();
    }
    // Chỉ gửi đúng các hàng cần vẽ: dải 64 hàng mà gửi cả thì hiệu ứng nhỏ cũng quét lại cả màn
    lcd.setClipRect(0, yTu, W, yDen - yTu);
    bang.pushSprite(0, y0);
    lcd.clearClipRect();
  }
}

void veLaiHet() {
  caiNenTheoMan();
  veVung(0, H);
}

// RES nối thẳng 3.3V: chip màn bị reset (nhiễu GND, sụt nguồn) thì trắng màn mãi - định kỳ gửi lại lệnh
// cấu hình để tự hồi phục
const uint32_t CHU_KY_LAM_MOI_MS = 30000;
// V2.6: đọc trạng thái không làm chớp màn và chỉ mất vài chục µs -> đọc được thì kiểm tra dày hơn, màn trắng
// giữa chừng (sụt nguồn khi loa/WiFi kéo dòng) tự hồi trong ~3s thay vì 30s
const uint32_t CHU_KY_KIEM_TRA_MS = 3000;
uint32_t lanLamMoi = 0;

// V2.6: lõi Arduino (spiAttachMOSI) chỉ nối GPIO6 vào SPI theo chiều XUẤT. Chế độ 3 dây (SPI_SIO) đọc dữ
// liệu về qua tín hiệu FSPID_IN, mà tín hiệu này chưa nối chân nào -> V2.5 đọc RDDPM ra rác (0xA3). Nối thêm
// chiều vào cho GPIO6 và bật bộ đệm vào của chân. Lúc đọc, SPI tự nhả chân (output enable do SPI điều khiển).
// Gọi lại sau mỗi lcd.init() vì init có thể chạy lại pinMode(OUTPUT) làm tắt bộ đệm vào.
void noiChanDocSDA() {
  pinMatrixInAttach(TFT_MOSI, FSPID_IN_IDX, false);
  gpio_input_enable((gpio_num_t)TFT_MOSI);
}

void khoiTaoPanel() {
  lcd.init();
  noiChanDocSDA();
  // RES nối 3.3V: reset mềm rồi khởi tạo lại, phòng màn còn giữ trạng thái cũ khi ESP tự reset
  lcd.startWrite();
  lcd.writeCommand(0x01);  // SWRESET
  lcd.endWrite();
  delay(150);
  lcd.init();
  noiChanDocSDA();
  lcd.setRotation(TFT_XOAY);
}

void guiLenh(uint8_t lenh, const uint8_t *duLieu = nullptr, uint8_t soByte = 0) {
  lcd.startWrite();
  lcd.writeCommand(lenh);
  for (uint8_t i = 0; i < soByte; i++) lcd.writeData(duLieu[i]);
  lcd.endWrite();
}

// Gửi lại đủ bộ lệnh khởi tạo của LovyanGFX (Panel_ST7735S, Rcmd1 + Rcmd2) trừ SWRESET: màn đang tốt
// thì ghi lại đúng giá trị cũ nên không chớp, màn vừa bị reset thì có lại cả nguồn lẫn gamma (đúng màu)
void khoiTaoNhe() {
#if TFT_CHIP == 7735
  static const uint8_t FRMCTR[] = {0x01, 0x2C, 0x2D};
  static const uint8_t FRMCTR3[] = {0x01, 0x2C, 0x2D, 0x01, 0x2C, 0x2D};
  static const uint8_t INVCTR[] = {0x07};
  static const uint8_t PWCTR1[] = {0xA2, 0x02, 0x84};
  static const uint8_t PWCTR2[] = {0xC5};
  static const uint8_t PWCTR3[] = {0x0A, 0x00};
  static const uint8_t PWCTR4[] = {0x8A, 0x2A};
  static const uint8_t PWCTR5[] = {0x8A, 0xEE};
  static const uint8_t VMCTR1[] = {0x0E};
  static const uint8_t GMCTRP1[] = {0x02, 0x1c, 0x07, 0x12, 0x37, 0x32, 0x29, 0x2d,
                                    0x29, 0x25, 0x2B, 0x39, 0x00, 0x01, 0x03, 0x10};
  static const uint8_t GMCTRN1[] = {0x03, 0x1d, 0x07, 0x06, 0x2E, 0x2C, 0x29, 0x2D,
                                    0x2E, 0x2E, 0x37, 0x3F, 0x00, 0x00, 0x02, 0x10};
  static const uint8_t COLMOD[] = {0x05};
  guiLenh(0x11);  // SLPOUT - chip vừa reset cần ~120ms để mạch tăng áp ổn định mới nhận lệnh tiếp
  delay(120);
  guiLenh(0xB1, FRMCTR, 3);
  guiLenh(0xB2, FRMCTR, 3);
  guiLenh(0xB3, FRMCTR3, 6);
  guiLenh(0xB4, INVCTR, 1);
  guiLenh(0xC0, PWCTR1, 3);
  guiLenh(0xC1, PWCTR2, 1);
  guiLenh(0xC2, PWCTR3, 2);
  guiLenh(0xC3, PWCTR4, 2);
  guiLenh(0xC4, PWCTR5, 2);
  guiLenh(0xC5, VMCTR1, 1);
  guiLenh(0xE0, GMCTRP1, 16);
  guiLenh(0xE1, GMCTRN1, 16);
  guiLenh(0x3A, COLMOD, 1);
  lcd.setRotation(TFT_XOAY);
  lcd.invertDisplay(false);  // thư viện tự XOR với cfg.invert (TFT_DAO_MAU), giống lúc init
  guiLenh(0x13);  // NORON
  guiLenh(0x29);  // DISPON
#else
  khoiTaoPanel();
#endif
}

// Màn cần một lúc sau khi cấp nguồn mới nhận lệnh (bản test thấy có lần hơn 10s): lần khởi tạo đầu rơi
// mất thì trắng suốt màn khởi động. Nên trong 40s đầu, cứ 2s gửi lại bộ lệnh cấu hình (không SWRESET,
// không chớp) rồi vẽ lại. Trả true nếu vừa gửi.
const uint32_t GIAI_DOAN_KHOI_DONG_MS = 40000;
const uint32_t CHU_KY_KHOI_DONG_MS = 2000;

// V2.4: chỉ gửi lại lệnh cấu hình chưa đủ - có lần chip màn khởi động hỏng hẳn, phải SWRESET mới
// nhận lại. Dùng khi chưa đọc được trạng thái màn: reset đủ ở vài mốc cố định lúc khởi động (chớp trắng).
const uint32_t MOC_RESET_DU_MS[] = {1500, 4000, 8000, 14000, 22000, 32000};
const uint8_t SO_MOC_RESET_DU = sizeof(MOC_RESET_DU_MS) / sizeof(MOC_RESET_DU_MS[0]);
uint8_t mocResetDuKeTiep = 0;

void resetMemDu() {
#if TFT_CHIP == 7735
  guiLenh(0x01);  // SWRESET - chip cần 120ms trước khi nhận SLPOUT
  delay(150);
#endif
  khoiTaoNhe();
}

// V2.5: đọc thanh ghi trạng thái nguồn RDDPM (0x0A) qua dây SDA. Màn đang chạy đúng = 0x9C (booster bật,
// đã thoát ngủ, chế độ thường, màn bật). Chip vừa reset/khởi động hỏng = 0x08, chip không trả lời = 0x00/0xFF.
// Lệnh đọc 8 bit có thể có hoặc không có 1 bit giả tùy chip -> đọc 16 bit, thử cả 2 cách căn.
const uint8_t RDDPM_TOT = 0x9C;
bool docDuocTrangThai = false;  // đã từng đọc ra 0x9C -> đường đọc dùng được, tin vào kết quả
uint8_t trangThaiCuoi = 0;
uint16_t trangThaiThoCuoi = 0;  // 2 byte đọc thô, để in log chẩn đoán

bool manDangTot() {
  uint32_t r = lcd.getPanel()->readCommand(0x0A, 0, 2);
  uint8_t b0 = r & 0xFF;
  uint8_t b1 = (r >> 8) & 0xFF;
  uint8_t lech1 = (uint8_t)((b0 << 1) | (b1 >> 7));
  trangThaiThoCuoi = (uint16_t)((b0 << 8) | b1);
  // Ghi lại theo cách căn đã từng đúng, để log "man hong" in đúng giá trị
  trangThaiCuoi = (b0 != RDDPM_TOT && lech1 == RDDPM_TOT) ? lech1 : b0;
  bool tot = b0 == RDDPM_TOT || lech1 == RDDPM_TOT;
  if (tot) {
    if (!docDuocTrangThai) Serial.printf("[TFT] Doc duoc trang thai man (tho 0x%04X) -> chi reset khi man hong\n", trangThaiThoCuoi);
    docDuocTrangThai = true;
  }
  return tot;
}

// Kiểm tra màn, hỏng thì khởi tạo lại. Trả true nếu vừa gửi lệnh khởi tạo (cần vẽ lại).
// - Đã đọc được trạng thái: màn tốt thì không đụng tới (không chớp), hỏng thì reset đủ.
// - Chưa đọc được lần nào (chip chưa chạy, hoặc module không cho đọc qua SDA): làm như V2.4.
bool suaManNeuCan(bool lucKhoiDong) {
  if (manDangTot()) return false;
  if (docDuocTrangThai) {
    if (manDangTot()) return false;  // đọc lại 1 lần, phòng nhiễu đường dây
    Serial.printf("[TFT] Man hong (RDDPM=0x%02X, tho 0x%04X) -> reset mem\n", trangThaiCuoi, trangThaiThoCuoi);
    resetMemDu();
    return true;
  }
  if (!lucKhoiDong) return false;  // sau khởi động: để nhịp 30s cũ (khoiTaoNhe) lo như V2.3
  uint32_t bayGio = millis();
  bool denMoc = mocResetDuKeTiep < SO_MOC_RESET_DU && bayGio >= MOC_RESET_DU_MS[mocResetDuKeTiep];
  if (denMoc) {
    // Bỏ qua các mốc đã trễ (setup có đoạn chặn lâu) - chỉ reset 1 lần cho chúng
    while (mocResetDuKeTiep < SO_MOC_RESET_DU && bayGio >= MOC_RESET_DU_MS[mocResetDuKeTiep]) mocResetDuKeTiep++;
    resetMemDu();
  } else {
    khoiTaoNhe();
  }
  return true;
}

bool lamMoiLucKhoiDong() {
  uint32_t bayGio = millis();
  if (bayGio > GIAI_DOAN_KHOI_DONG_MS || tb.bat || bayGio - lanLamMoi < CHU_KY_KHOI_DONG_MS) return false;
  lanLamMoi = bayGio;
  return suaManNeuCan(true);
}

}  // namespace

void manHinhBatDau() {
  // V2.4: RES nối cứng 3.3V nên chip màn reset theo sườn lên của nguồn - chờ nguồn ổn hẳn rồi mới gửi lệnh
  while (millis() < 500) delay(10);
  khoiTaoPanel();
  lcd.fillScreen(MAU_NEN_DUOI);

  bang.setColorDepth(16);
  if (!bang.createSprite(W, CAO_BANG)) Serial.println("[TFT] Khong du RAM tao sprite");

  napFont(fontNho, duLieuFont[0], DL_FONT_NHO);
  napFont(fontThuong, duLieuFont[1], DL_FONT_THUONG);
  napFont(fontTieuDe, duLieuFont[2], DL_FONT_TIEU_DE);
  napFont(fontSoVua, duLieuFont[3], DL_FONT_SO_VUA);
  napFont(fontSoLon, duLieuFont[4], DL_FONT_SO_LON);

  tinhMauHang();
  tinhBoCuc();
  tq.cong[0] = tq.cong[1] = CONG_CHUA_RO;

  lanLamMoi = millis();
  bool tot = manDangTot();
  Serial.printf("[TFT] RDDPM sau khoi tao = 0x%02X, tho 0x%04X (%s)\n", trangThaiCuoi, trangThaiThoCuoi,
                tot ? "doc duoc, man tot" : "chua doc duoc / man chua chay");
}

void manHinhLamMoiDinhKy() {
  if (lamMoiLucKhoiDong()) {
    veLaiHet();
    return;
  }
  uint32_t bayGio = millis();
  if (bayGio - lanLamMoi < (docDuocTrangThai ? CHU_KY_KIEM_TRA_MS : CHU_KY_LAM_MOI_MS)) return;
  // V2.5: đọc được trạng thái thì kiểm tra ở mọi màn, hỏng mới reset (kể cả đang hiện thông báo)
  if (docDuocTrangThai) {
    lanLamMoi = bayGio;
    if (suaManNeuCan(false)) veLaiHet();
    return;
  }
  if (tb.bat || manNen != NEN_TONG_QUAN) return;
  lanLamMoi = bayGio;
  khoiTaoNhe();
  veLaiHet();
}

void manHinhKhoiDong(const char *buoc, uint8_t phanTram) {
  manNen = NEN_KHOI_DONG;
  strlcpy(khoiDongBuoc, buoc, sizeof(khoiDongBuoc));
  khoiDongPhanTram = phanTram > 100 ? 100 : phanTram;
  lamMoiLucKhoiDong();
  veLaiHet();
}

bool khacTongQuan(const ThongTinTongQuan &a, const ThongTinTongQuan &b) {
  return a.wifi != b.wifi || a.mqtt != b.mqtt || a.mayChu != b.mayChu || a.boDieuKhien != b.boDieuKhien ||
         a.coSoCho != b.coSoCho || a.tongCho != b.tongCho || a.choTrong != b.choTrong ||
         a.vangLaiBat != b.vangLaiBat || a.cong[0] != b.cong[0] || a.cong[1] != b.cong[1] ||
         strcmp(a.suKienGanNhat, b.suKienGanNhat) != 0;
}

void manHinhCapNhatTongQuan(const ThongTinTongQuan &moi) {
  bool doi = !daCoTongQuan || khacTongQuan(moi, tq);
  bool vuaXongKhoiDong = manNen == NEN_KHOI_DONG;
  tq = moi;
  daCoTongQuan = true;
  if (vuaXongKhoiDong) manNen = NEN_TONG_QUAN;
  if ((doi || vuaXongKhoiDong) && !tb.bat && manNen == NEN_TONG_QUAN) veLaiHet();
}

void manHinhHienThanhToan(const char *chuoiQr, long soTien, const char *bienSo, long soPhut) {
  tt.bat = false;
  for (uint8_t v = 1; v <= 20; v++) {
    // ECC mức thấp -> module to nhất cho cùng độ dài chuỗi; màn hiển thị phẳng, không bẩn/rách
    if (lgfx_qrcode_initText(&tt.qr, tt.duLieuQr, v, 0, chuoiQr) == 0) {
      tt.bat = true;
      break;
    }
  }
  if (!tt.bat) {
    Serial.println("[TFT] Chuoi QR qua dai, khong ve duoc");
    return;
  }
  tt.soTien = soTien;
  tt.soPhut = soPhut;
  strlcpy(tt.bienSo, bienSo, sizeof(tt.bienSo));
  tt.batDau = millis();
  manNen = NEN_THANH_TOAN;
  if (!tb.bat) veLaiHet();
}

void manHinhTatThanhToan() {
  if (!tt.bat) return;
  tt.bat = false;
  manNen = NEN_TONG_QUAN;
  if (!tb.bat) veLaiHet();
}

bool manHinhDangThanhToan() { return tt.bat; }

void manHinhThongBao(LoaiThongBao loai, BieuTuong bieuTuong, const char *nhanCong, const char *tieuDe,
                     const char *moTa, const char *bienSo, uint32_t thoiGianMs) {
  tb.bat = true;
  tb.loai = loai;
  tb.bieuTuong = bieuTuong;
  strlcpy(tb.nhan, nhanCong ? nhanCong : "", sizeof(tb.nhan));
  strlcpy(tb.tieuDe, tieuDe ? tieuDe : "", sizeof(tb.tieuDe));
  strlcpy(tb.moTa, moTa ? moTa : "", sizeof(tb.moTa));
  strlcpy(tb.bienSo, bienSo ? bienSo : "", sizeof(tb.bienSo));
  tb.batDau = millis();
  tb.thoiGian = thoiGianMs;
  veLaiHet();
}

void manHinhTatThongBao() {
  if (!tb.bat) return;
  tb.bat = false;
  // Lúc báo là lúc đèn đổi trạng thái và loa chạy - gửi lại cấu hình để màn có bị hỏng cũng sáng lại ngay
  khoiTaoNhe();
  lanLamMoi = millis();
  veLaiHet();
}

void manHinhChay() {
  uint32_t bayGio = millis();

  if (tt.bat && bayGio - tt.batDau > THANH_TOAN_TOI_DA_MS) manHinhTatThanhToan();

  if (tb.bat) {
    uint32_t daQua = bayGio - tb.batDau;
    if ((tb.thoiGian > 0 && daQua >= tb.thoiGian) || daQua >= THONG_BAO_TOI_DA_MS) {
      manHinhTatThongBao();
      return;
    }
    if (tb.loai == TB_DANG_XU_LY && bayGio - lanVeHieuUng >= 100) {
      lanVeHieuUng = bayGio;
      BoCucThongBao b = boCucThongBao();
      veVung(b.iconY - b.iconR - 12, b.iconY + b.iconR + 12);
    } else if (tb.thoiGian > 0 && bayGio - lanVeHieuUng >= 150) {
      lanVeHieuUng = bayGio;
      veVung(H - 4, H);
    }
    return;
  }

  if (manNen != NEN_TONG_QUAN) return;
  struct tm t;
  int giay = getLocalTime(&t, 0) ? t.tm_sec : (int)(bayGio / 1000 % 60);
  if (giay != giayDaVe) {
    giayDaVe = giay;
    veVung(bc.dongHoChan - 50, bc.ngayChan + 6);
  }
  if (bayGio - lanDoiChan >= 5000) {
    lanDoiChan = bayGio;
    chanHienSuKien = !chanHienSuKien;
    if (tq.suKienGanNhat[0]) veVung(bc.chanY, bc.chanY + bc.chanCao);
  }
}
