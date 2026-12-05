#pragma once
// Kiểu dữ liệu dùng trong supermini_kiosk.ino - để ở header vì Arduino tự sinh prototype hàm lên
// đầu file .ino, trước cả struct khai báo trong .ino.
#include "am_thanh.h"
#include "man_hinh.h"

// 1 lý do từ chối/sự kiện -> câu đọc + nội dung màn
struct LyDo {
  const char *ma;
  MaCau cau;
  LoaiThongBao loai;
  BieuTuong bieuTuong;
  const char *tieuDe;
  const char *moTa;
};
