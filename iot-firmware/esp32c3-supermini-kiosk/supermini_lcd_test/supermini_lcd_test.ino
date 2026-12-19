/*
 * UniPark+ Kiosk - BẢN TEST CHỈ MÀN HÌNH: TỰ DÒ NGUYÊN NHÂN MÀN TRẮNG
 *
 * Không WiFi, không MQTT, không loa, không đèn. Bật nguồn là tự chạy lần lượt 12 bước, mỗi bước
 * giữ ảnh tĩnh 6 giây rồi sang bước sau, hết bước 12 quay lại bước 1. KHÔNG cần Serial Monitor:
 * số thứ tự bước được vẽ to giữa màn.
 *
 * Mỗi bước gồm 2 nhịp:
 *   a) Chuẩn bị: vẽ bằng bit-bang (cách đã biết chạy tốt) nền ĐEN + số bước màu XÁM
 *   b) Thử:      vẽ lại bằng cách của bước đó: 4 sọc màu + số bước có MÀU + viền trắng
 * Nên khi nhìn màn:
 *   - Sọc màu + số có màu      -> bước đó OK
 *   - Chỉ có số XÁM trên nền đen -> màn không nhận được gì từ cách của bước đó
 *   - TRẮNG / nhiễu / lệch màu  -> màn nhận sai dữ liệu
 *
 *  Bước | Cách gửi                       | Tần số  | Ghi chú
 *  -----|--------------------------------|---------|----------------------------
 *    1  | Bit-bang, không thư viện       | ~1 MHz  | mốc so sánh (số VÀNG)
 *    2  | SPI phần cứng, thư viện Arduino| 1 MHz   | số XANH NGỌC
 *    3  | SPI phần cứng                  | 4 MHz   |
 *    4  | SPI phần cứng                  | 8 MHz   |
 *    5  | SPI phần cứng                  | 16 MHz  |
 *    6  | SPI phần cứng                  | 27 MHz  | tần số v2 đang dùng
 *    7  | SPI phần cứng                  | 8 MHz   | sức kéo chân yếu nhất (sườn xung mềm)
 *    8  | SPI phần cứng                  | 8 MHz   | SPI mode 3
 *    9  | LovyanGFX (thư viện của v2)    | 1 MHz   | số HỒNG
 *   10  | LovyanGFX                      | 8 MHz   |
 *   11  | LovyanGFX + spi_3wire          | 27 MHz  | Y HỆT bản v2
 *   12  | LovyanGFX                      | 8 MHz   | sức kéo chân yếu nhất
 *
 * Đọc kết quả:
 *   - Bước 1 cũng trắng                  -> dây/nguồn (tiếp xúc chập chờn), chưa xét code được
 *   - 1 OK, 2 trắng                      -> SPI phần cứng hỏng cả ở tần số thấp: không phải do
 *                                           tốc độ; nếu 8 OK thì do SPI mode
 *   - 2,3,4 OK, 5 hoặc 6 trắng           -> dây chịu không nổi tần số cao: hạ freq_write của v2
 *   - 4 trắng nhưng 7 OK                 -> nhiễu do sườn xung gắt trên dây cắm: giảm sức kéo chân
 *   - 2..6 OK, 9..12 trắng               -> lỗi ở LovyanGFX (phiên bản/cấu hình), dây không sao
 *   - 9,10 OK, chỉ 11 trắng              -> do 27 MHz hoặc spi_3wire của v2
 *
 * Serial Monitor (nếu xem được, cần Tools -> USB CDC On Boot: Enabled, chọn "New Line"):
 *   <số 1-12>  nhảy tới bước đó và DỪNG ở đó
 *   c          chạy tự động tiếp
 *   ?          in lại bảng bước
 *
 * Nối dây y hệt bản v2 (ST7735S 1.44" 128x128):
 *   SCL -> GPIO4, SDA -> GPIO6, DC -> GPIO9, CS -> GPIO2, RES -> 3.3V, BLK -> 3.3V
 */

#include <Arduino.h>
#include <SPI.h>
#include <LovyanGFX.hpp>
#include "driver/gpio.h"

// Phải khai báo ngay đầu file: Arduino IDE tự chèn khai báo các hàm lên trước phần code còn lại
typedef void (*HamTo)(int, int, int, int, uint16_t);

// ===== Chân - giống bản v2 =====
#define TFT_SCK 4
#define TFT_MOSI 6
#define TFT_CS 2
#define TFT_DC 9

// ===== Màn - giống man_hinh.h của v2 =====
#define TFT_RONG 128
#define TFT_CAO 128
#define TFT_LECH_X 2
#define TFT_LECH_Y 1
#define TFT_DAO_MAU false
#define TFT_DOI_DO_XANH false

const uint32_t GIU_MOI_BUOC_MS = 6000;

// Chân loa + đèn: kéo về mức thấp cho tắt hẳn, chỉ test màn.
// GPIO20/21 là chân UART0: chỉ đụng tới khi Serial chạy qua USB, nếu không sẽ cắt đường in Serial.
#if ARDUINO_USB_CDC_ON_BOOT
const int CHAN_TAT[] = {0, 1, 3, 5, 7, 10, 20, 21};
#else
const int CHAN_TAT[] = {0, 1, 3, 5, 7, 10};
#endif
const int CHAN_MAN[] = {TFT_SCK, TFT_MOSI, TFT_DC, TFT_CS};

// Màu RGB565
#define MAU_DEN 0x0000
#define MAU_TRANG 0xFFFF
#define MAU_XAM 0x4208
#define MAU_DO 0xF800
#define MAU_XANH_LA 0x07E0
#define MAU_XANH_DUONG 0x001F
#define MAU_VANG 0xFFE0
#define MAU_XANH_NGOC 0x07FF
#define MAU_HONG 0xF81F

// ===== Các bước =====
enum KieuTruyen : uint8_t { KT_BITBANG = 1, KT_SPI = 2, KT_LOVYAN = 3 };

struct Buoc {
  KieuTruyen kieu;
  float mhz;
  uint8_t mode;
  uint8_t keoChan;  // sức kéo chân 0..3, mặc định của chip là 2
  bool baDay;       // spi_3wire của LovyanGFX
  const char *moTa;
};

const Buoc CAC_BUOC[] = {
    {KT_BITBANG, 1, 0, 2, false, "Bit-bang, khong thu vien (moc so sanh)"},
    {KT_SPI, 1, 0, 2, false, "SPI phan cung 1 MHz"},
    {KT_SPI, 4, 0, 2, false, "SPI phan cung 4 MHz"},
    {KT_SPI, 8, 0, 2, false, "SPI phan cung 8 MHz"},
    {KT_SPI, 16, 0, 2, false, "SPI phan cung 16 MHz"},
    {KT_SPI, 27, 0, 2, false, "SPI phan cung 27 MHz (tan so cua v2)"},
    {KT_SPI, 8, 0, 0, false, "SPI phan cung 8 MHz, suc keo chan yeu nhat"},
    {KT_SPI, 8, 3, 2, false, "SPI phan cung 8 MHz, SPI mode 3"},
    {KT_LOVYAN, 1, 0, 2, false, "LovyanGFX 1 MHz"},
    {KT_LOVYAN, 8, 0, 2, false, "LovyanGFX 8 MHz"},
    {KT_LOVYAN, 27, 0, 2, true, "LovyanGFX 27 MHz + spi_3wire (y het v2)"},
    {KT_LOVYAN, 8, 0, 0, false, "LovyanGFX 8 MHz, suc keo chan yeu nhat"},
};
const int SO_BUOC = sizeof(CAC_BUOC) / sizeof(CAC_BUOC[0]);

// Cấu hình đang áp dụng
uint32_t tanSo = 1000000;
uint8_t cheDoSpi = 0;
uint8_t doManhChan = 2;

// ======================= LOVYANGFX (cấu hình giống v2, chỉnh được lúc chạy) =======================
class LGFX_Test : public lgfx::LGFX_Device {
  lgfx::Panel_ST7735S _panel;
  lgfx::Bus_SPI _bus;

 public:
  LGFX_Test() {
    {
      auto cfg = _bus.config();
      cfg.spi_host = SPI2_HOST;
      cfg.spi_mode = 0;
      cfg.freq_write = 8000000;
      cfg.freq_read = 8000000;
      cfg.spi_3wire = false;
      cfg.use_lock = true;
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
      cfg.memory_width = 132;
      cfg.memory_height = 162;
      cfg.panel_width = TFT_RONG;
      cfg.panel_height = TFT_CAO;
      cfg.offset_x = TFT_LECH_X;
      cfg.offset_y = TFT_LECH_Y;
      cfg.offset_rotation = 0;
      cfg.readable = false;
      cfg.invert = TFT_DAO_MAU;
      cfg.rgb_order = TFT_DOI_DO_XANH;
      cfg.dlen_16bit = false;
      cfg.bus_shared = false;
      _panel.config(cfg);
    }
    setPanel(&_panel);
  }

  // Chỉ gọi lúc bus đang nhả (releaseBus) - lần init() sau sẽ dùng cấu hình mới
  void datBus(uint32_t f, uint8_t mode, bool baDay) {
    auto cfg = _bus.config();
    cfg.freq_write = f;
    cfg.spi_mode = mode;
    cfg.spi_3wire = baDay;
    _bus.config(cfg);
  }
};

LGFX_Test lcd;
bool lovyanDangGiu = false;

// ======================= GỬI DỮ LIỆU: BIT-BANG HOẶC SPI PHẦN CỨNG =======================
KieuTruyen kieuGui = KT_BITBANG;

void bbByte(uint8_t b) {
  for (uint8_t m = 0x80; m; m >>= 1) {  // SPI mode 0, bit cao trước
    digitalWrite(TFT_MOSI, (b & m) ? HIGH : LOW);
    digitalWrite(TFT_SCK, HIGH);
    digitalWrite(TFT_SCK, LOW);
  }
}

void batDauGoi() {
  if (kieuGui == KT_SPI) SPI.beginTransaction(SPISettings(tanSo, MSBFIRST, cheDoSpi == 3 ? SPI_MODE3 : SPI_MODE0));
  digitalWrite(TFT_CS, LOW);
}

void ketThucGoi() {
  digitalWrite(TFT_CS, HIGH);
  if (kieuGui == KT_SPI) SPI.endTransaction();
}

void guiMotByte(uint8_t b) {
  if (kieuGui == KT_SPI) {
    SPI.write(b);  // chờ gửi xong mới trả về, nên đổi DC ngay sau là an toàn
  } else {
    bbByte(b);
  }
}

void ghiLenh(uint8_t lenh, const uint8_t *duLieu = nullptr, uint8_t soByte = 0) {
  batDauGoi();
  digitalWrite(TFT_DC, LOW);
  guiMotByte(lenh);
  digitalWrite(TFT_DC, HIGH);
  for (uint8_t i = 0; i < soByte; i++) guiMotByte(duLieu[i]);
  ketThucGoi();
}

void ghiMau(uint16_t mau, long soDiem) {
  if (kieuGui == KT_SPI) {
    static uint8_t buf[128];
    for (int i = 0; i < 128; i += 2) {
      buf[i] = mau >> 8;
      buf[i + 1] = mau & 0xFF;
    }
    while (soDiem > 0) {
      long n = soDiem > 64 ? 64 : soDiem;
      SPI.writeBytes(buf, n * 2);
      soDiem -= n;
    }
  } else {
    for (; soDiem > 0; soDiem--) {
      bbByte(mau >> 8);
      bbByte(mau & 0xFF);
    }
  }
}

// Bộ lệnh khởi tạo ST7735S (cùng giá trị LovyanGFX/v2 đang dùng)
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

void khoiTaoTay() {
  ghiLenh(0x01);  // SWRESET (RES nối cứng 3.3V nên chỉ reset mềm được)
  delay(150);
  ghiLenh(0x11);  // SLPOUT
  delay(500);
  ghiLenh(0xB1, FRMCTR, 3);
  ghiLenh(0xB2, FRMCTR, 3);
  ghiLenh(0xB3, FRMCTR3, 6);
  ghiLenh(0xB4, INVCTR, 1);
  ghiLenh(0xC0, PWCTR1, 3);
  ghiLenh(0xC1, PWCTR2, 1);
  ghiLenh(0xC2, PWCTR3, 2);
  ghiLenh(0xC3, PWCTR4, 2);
  ghiLenh(0xC4, PWCTR5, 2);
  ghiLenh(0xC5, VMCTR1, 1);
  ghiLenh(TFT_DAO_MAU ? 0x21 : 0x20);               // INVON / INVOFF
  uint8_t madctl = TFT_DOI_DO_XANH ? 0x00 : 0x08;  // xoay 0, thứ tự BGR như LovyanGFX
  ghiLenh(0x36, &madctl, 1);
  uint8_t colmod = 0x05;  // 16 bit/điểm
  ghiLenh(0x3A, &colmod, 1);
  ghiLenh(0xE0, GMCTRP1, 16);
  ghiLenh(0xE1, GMCTRN1, 16);
  ghiLenh(0x13);  // NORON
  delay(10);
  ghiLenh(0x29);  // DISPON
  delay(100);
}

void toHinhTay(int x, int y, int w, int h, uint16_t mau) {
  if (w <= 0 || h <= 0) return;
  uint8_t cot[] = {0, (uint8_t)(x + TFT_LECH_X), 0, (uint8_t)(x + w - 1 + TFT_LECH_X)};
  uint8_t hang[] = {0, (uint8_t)(y + TFT_LECH_Y), 0, (uint8_t)(y + h - 1 + TFT_LECH_Y)};
  ghiLenh(0x2A, cot, 4);   // CASET
  ghiLenh(0x2B, hang, 4);  // RASET
  batDauGoi();
  digitalWrite(TFT_DC, LOW);
  guiMotByte(0x2C);  // RAMWR
  digitalWrite(TFT_DC, HIGH);
  ghiMau(mau, (long)w * h);
  ketThucGoi();
}

void toHinhLovyan(int x, int y, int w, int h, uint16_t mau) { lcd.fillRect(x, y, w, h, mau); }

// ======================= ĐỔI KIỂU TRUYỀN =======================

void apDoManh() {
  for (int chan : CHAN_MAN) gpio_set_drive_capability((gpio_num_t)chan, (gpio_drive_cap_t)doManhChan);
}

// Trả chân về trạng thái sạch trước khi đổi kiểu truyền
void nhaBus() {
  if (lovyanDangGiu) {
    lcd.releaseBus();
    lovyanDangGiu = false;
  }
  SPI.end();
}

void chanDieuKhien() {
  pinMode(TFT_CS, OUTPUT);
  digitalWrite(TFT_CS, HIGH);
  pinMode(TFT_DC, OUTPUT);
  digitalWrite(TFT_DC, HIGH);
}

void batDauBitBang() {
  nhaBus();
  chanDieuKhien();
  pinMode(TFT_SCK, OUTPUT);
  pinMode(TFT_MOSI, OUTPUT);
  digitalWrite(TFT_SCK, LOW);
  digitalWrite(TFT_MOSI, LOW);
  apDoManh();
  kieuGui = KT_BITBANG;
}

void batDauSpi() {
  nhaBus();
  chanDieuKhien();
  SPI.begin(TFT_SCK, -1, TFT_MOSI, -1);
  apDoManh();
  kieuGui = KT_SPI;
}

void batDauLovyan(bool baDay) {
  nhaBus();
  lcd.datBus(tanSo, cheDoSpi, baDay);
  // Giống khoiTaoPanel() của v2: init, SWRESET, init lại
  lcd.init();
  lovyanDangGiu = true;
  apDoManh();
  lcd.startWrite();
  lcd.writeCommand(0x01);
  lcd.endWrite();
  delay(150);
  lcd.init();
  apDoManh();
  lcd.setRotation(0);
}

// ======================= VẼ =======================

// Chữ số 3x5 ô, mỗi hàng 3 bit
const uint8_t CHU_SO[10][5] = {
    {7, 5, 5, 5, 7}, {2, 6, 2, 2, 7}, {7, 1, 7, 4, 7}, {7, 1, 7, 1, 7}, {5, 5, 7, 1, 1},
    {7, 4, 7, 1, 7}, {7, 4, 7, 5, 7}, {7, 1, 1, 1, 1}, {7, 5, 7, 5, 7}, {7, 5, 7, 1, 7},
};

// Vẽ số to giữa nửa dưới màn (ô 6 điểm ảnh -> chữ cao 30)
void veSo(HamTo to, int so, uint16_t mau) {
  char chuoi[4];
  snprintf(chuoi, sizeof(chuoi), "%d", so);
  const int o = 6, rongChu = 3 * o, khe = o;
  int soChu = strlen(chuoi);
  int x0 = (TFT_RONG - (soChu * rongChu + (soChu - 1) * khe)) / 2;
  const int y0 = 68;
  for (int c = 0; c < soChu; c++) {
    const uint8_t *hinh = CHU_SO[chuoi[c] - '0'];
    int xc = x0 + c * (rongChu + khe);
    for (int hang = 0; hang < 5; hang++) {
      for (int cot = 0; cot < 3; cot++) {
        if (hinh[hang] & (4 >> cot)) to(xc + cot * o, y0 + hang * o, o, o, mau);
      }
    }
  }
}

void veAnhThu(HamTo to, int so, uint16_t mauSo) {
  to(0, 0, TFT_RONG, TFT_CAO, MAU_DEN);
  const int caoSoc = 56;
  const int rongSoc = TFT_RONG / 4;
  to(0 * rongSoc, 0, rongSoc, caoSoc, MAU_DO);
  to(1 * rongSoc, 0, rongSoc, caoSoc, MAU_XANH_LA);
  to(2 * rongSoc, 0, rongSoc, caoSoc, MAU_XANH_DUONG);
  to(3 * rongSoc, 0, TFT_RONG - 3 * rongSoc, caoSoc, MAU_TRANG);
  veSo(to, so, mauSo);
  // Viền trắng 1 điểm ảnh quanh mép
  to(0, 0, TFT_RONG, 1, MAU_TRANG);
  to(0, TFT_CAO - 1, TFT_RONG, 1, MAU_TRANG);
  to(0, 0, 1, TFT_CAO, MAU_TRANG);
  to(TFT_RONG - 1, 0, 1, TFT_CAO, MAU_TRANG);
}

// ======================= CHẠY BƯỚC =======================

void chayBuoc(int i) {
  const Buoc &b = CAC_BUOC[i];
  int so = i + 1;
  Serial.printf("\n[BUOC %d/%d] %s\n", so, SO_BUOC, b.moTa);

  // a) Chuẩn bị bằng bit-bang: nền đen + số xám
  if (b.kieu != KT_BITBANG) {
    doManhChan = 2;
    batDauBitBang();
    khoiTaoTay();
    toHinhTay(0, 0, TFT_RONG, TFT_CAO, MAU_DEN);
    veSo(toHinhTay, so, MAU_XAM);
    delay(500);
  }

  // b) Thử bằng cách của bước này
  tanSo = (uint32_t)(b.mhz * 1000000);
  cheDoSpi = b.mode;
  doManhChan = b.keoChan;
  uint32_t batDau = millis();
  uint16_t mauSo = MAU_VANG;
  if (b.kieu == KT_BITBANG) {
    batDauBitBang();
    khoiTaoTay();
    veAnhThu(toHinhTay, so, MAU_VANG);
  } else if (b.kieu == KT_SPI) {
    batDauSpi();
    khoiTaoTay();
    mauSo = MAU_XANH_NGOC;
    veAnhThu(toHinhTay, so, mauSo);
  } else {
    batDauLovyan(b.baDay);
    mauSo = MAU_HONG;
    veAnhThu(toHinhLovyan, so, mauSo);
  }
  Serial.printf("[BUOC %d] Ve xong (%lu ms). Nhin man: soc mau + so %s = OK | chi so XAM = khong nhan | TRANG/nhieu = nhan sai\n",
                so, (unsigned long)(millis() - batDau),
                mauSo == MAU_VANG ? "VANG" : (mauSo == MAU_XANH_NGOC ? "XANH NGOC" : "HONG"));
}

void inBang() {
  Serial.println();
  Serial.println("========== TU DO NGUYEN NHAN MAN TRANG ==========");
  for (int i = 0; i < SO_BUOC; i++) Serial.printf(" %2d  %s\n", i + 1, CAC_BUOC[i].moTa);
  Serial.println(" Go <so 1-12> = nhay toi buoc do va dung lai | c = chay tu dong tiep | ? = bang nay");
  Serial.println("=================================================");
}

// ======================= SETUP / LOOP =======================
int buocKeTiep = 0;
bool tuDong = true;
uint32_t lanChay = 0;
bool daChayLanDau = false;

void xuLyLenh(String s) {
  s.trim();
  if (!s.length()) return;
  char c = tolower(s[0]);
  if (c == 'c') {
    tuDong = true;
    lanChay = millis() - GIU_MOI_BUOC_MS;  // chạy bước kế tiếp ngay
    Serial.println("[TEST] Chay tu dong tiep");
  } else if (isdigit(c)) {
    int so = s.toInt();
    if (so < 1 || so > SO_BUOC) {
      Serial.printf("[TEST] Buoc phai tu 1 den %d\n", SO_BUOC);
      return;
    }
    tuDong = false;
    chayBuoc(so - 1);
    buocKeTiep = so % SO_BUOC;
    Serial.println("[TEST] Dang DUNG o buoc nay. Go c de chay tu dong tiep");
  } else {
    inBang();
  }
}

void setup() {
  for (int chan : CHAN_TAT) {
    pinMode(chan, OUTPUT);
    digitalWrite(chan, LOW);
  }
  Serial.begin(115200);
  delay(1500);  // chờ nguồn màn ổn định
  inBang();
}

void loop() {
  static String dem;
  static uint32_t lanNhan = 0;
  while (Serial.available()) {
    char c = Serial.read();
    lanNhan = millis();
    if (c == '\n' || c == '\r') {
      if (dem.length()) xuLyLenh(dem);
      dem = "";
    } else {
      dem += c;
    }
  }
  if (dem.length() && millis() - lanNhan > 400) {  // Serial Monitor để "No line ending"
    xuLyLenh(dem);
    dem = "";
  }

  if (tuDong && (!daChayLanDau || millis() - lanChay >= GIU_MOI_BUOC_MS)) {
    daChayLanDau = true;
    if (buocKeTiep == 0) inBang();
    chayBuoc(buocKeTiep);
    buocKeTiep = (buocKeTiep + 1) % SO_BUOC;
    lanChay = millis();
  }
}
