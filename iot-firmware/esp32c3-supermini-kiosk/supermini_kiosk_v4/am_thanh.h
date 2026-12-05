#pragma once
// Loa qua MAX98357A (I2S). Câu đọc nằm sẵn trong flash (tn_giong.h, sinh bởi tools/tao_tai_nguyen.py)
// nên mất mạng vẫn đọc được "mất kết nối máy chủ". Phát trong 1 task riêng, loop() không bị chặn.
#include <Arduino.h>
#include "tn_giong_ma.h"

enum KieuChuong : uint8_t {
  CHUONG_KHONG,   // đọc luôn
  CHUONG_DING,    // "ding dong" trước câu thông báo
  CHUONG_BAO_LOI  // 2 tiếng trầm trước câu báo lỗi
};

void amThanhBatDau(int chanBclk, int chanLrc, int chanDin, uint8_t amLuongPhanTram);
// Phát tối đa 4 câu liên tiếp. Yêu cầu mới NGẮT yêu cầu đang phát (trạng thái mới nhất thắng).
void amThanhPhat(const MaCau *cacCau, uint8_t soCau, KieuChuong chuong = CHUONG_DING);
void amThanhPhat1(MaCau cau, KieuChuong chuong = CHUONG_DING);
// Tiếng "tít" ngắn khi vừa quẹt thẻ/chạm điện thoại - không đọc câu nào
void amThanhTit();
void amThanhDatAmLuong(uint8_t phanTram);

// Các hàm phát ở trên chỉ ghi nhận yêu cầu; gọi amThanhChay() cuối loop() để phát thật, sau khi màn vẽ xong.
// Chỉ gọi từ loop()/setup().
void amThanhChay();
bool amThanhDangPhat();
// Ngắt tiếng đang phát và chờ im (yêu cầu chưa phát vẫn giữ)
void amThanhDungVaCho(uint32_t toiDaMs);
