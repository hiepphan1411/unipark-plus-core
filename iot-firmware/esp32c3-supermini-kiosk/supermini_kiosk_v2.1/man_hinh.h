#pragma once
// Màn TFT (LovyanGFX). Nền tối xanh UniPark+, chữ Be Vietnam Pro có dấu (tn_font.h).
// Vẽ theo từng dải ngang vào 1 sprite rồi đẩy ra màn -> không nháy, tốn ít RAM.
#include <Arduino.h>

// ===== Màn đang dùng - đổi cho khớp module =====
// 1.44" 128x128 (chip ST7735S, 8 chân GND VCC SCL SDA RES DC CS BLK) - ĐANG CHỌN:
//   - Mép màn có 1-3 hàng/cột điểm nhiễu: thử TFT_LECH_X/Y = 2,3 hoặc 0,0 hoặc 1,2
//   - Màu đỏ và xanh dương bị đổi chỗ (logo thành màu cam): đổi TFT_DOI_DO_XANH thành true
//   - Màu bị âm bản (nền trắng): đổi TFT_DAO_MAU thành true
// Màn ST7789 (2.0" 240x320 / 1.69" 240x280 / 1.54" 240x240): TFT_CHIP 7789, kích thước tương
//   ứng, lệch 0,0 (240x280 thì lệch Y = 20), TFT_DAO_MAU true.
#define TFT_CHIP 7735
#define TFT_RONG 128
#define TFT_CAO 128
#define TFT_LECH_X 2
#define TFT_LECH_Y 1
#define TFT_DAO_MAU false
#define TFT_DOI_DO_XANH false
// Hướng màn: 0 = như cũ, 2 = xoay 180 độ (lắp màn dọc ngược trong mô hình).
//   Xoay xong mà một mép có dải điểm nhiễu: chỉnh cfg.memory_height (162 -> 160) hoặc
//   cfg.memory_width (132 -> 130) trong man_hinh.cpp; hai số này chỉ ảnh hưởng khi xoay.
#define TFT_XOAY 2

enum TrangThaiCongHienThi : uint8_t { CONG_CHUA_RO, CONG_RANH, CONG_CHO, CONG_MO };

struct ThongTinTongQuan {
  bool wifi;
  bool mqtt;
  bool mayChu;          // còn nhận nhịp 30s của backend
  int8_t boDieuKhien;   // -1 chưa rõ (devkit bản cũ), 0 mất kết nối, 1 đang chạy
  bool coSoCho;
  int tongCho;
  int choTrong;
  bool vangLaiBat;
  TrangThaiCongHienThi cong[2];  // 0 = vào, 1 = ra
  char suKienGanNhat[64];        // "14:32 · 59A-123.45 đã vào bãi" - rỗng nếu chưa có
};

enum LoaiThongBao : uint8_t { TB_THANH_CONG, TB_LOI, TB_CANH_BAO, TB_THONG_TIN, TB_DANG_XU_LY };

enum BieuTuong : uint8_t {
  BT_DAU_TICH,
  BT_DAU_X,
  BT_CHAM_THAN,
  BT_VAO,
  BT_RA,
  BT_KHUON_MAT,
  BT_THE,
  BT_DIEN_THOAI,
  BT_BIEN_SO,
  BT_MAT_MANG,
  BT_BAO_VE
};

void manHinhBatDau();
// Màn chờ khởi động: logo + tiến trình (0-100)
void manHinhKhoiDong(const char *buoc, uint8_t phanTram);

// Màn nền: tổng quan (bình thường) hoặc QR thanh toán (khách vãng lai ở cổng ra)
void manHinhCapNhatTongQuan(const ThongTinTongQuan &tt);
void manHinhHienThanhToan(const char *chuoiQr, long soTien, const char *bienSo, long soPhut);
void manHinhTatThanhToan();
bool manHinhDangThanhToan();

// Thông báo đè lên màn nền trong thoiGianMs (0 = tới khi có thông báo khác / tối đa 40s)
void manHinhThongBao(LoaiThongBao loai, BieuTuong bieuTuong, const char *nhanCong,
                     const char *tieuDe, const char *moTa, const char *bienSo,
                     uint32_t thoiGianMs);
void manHinhTatThongBao();

// Gọi liên tục trong loop(): đồng hồ, hiệu ứng xoay, thanh đếm lùi, hết hạn thông báo
void manHinhChay();
// Gọi trong loop(): gửi lại cấu hình màn mỗi 30s lúc đang ở trang tổng quan, màn bị reset thì tự hồi phục
void manHinhLamMoiDinhKy();
