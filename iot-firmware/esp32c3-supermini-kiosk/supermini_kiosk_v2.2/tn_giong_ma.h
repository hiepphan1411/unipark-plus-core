// Sinh tự động bởi tools/tao_tai_nguyen.py - mã các câu thông báo (dữ liệu ở tn_giong.h).
#pragma once
#include <stdint.h>

enum MaCau : uint8_t {
  CAU_XAC_THUC_OK,  // Xác thực thành công.
  CAU_MOI_VAO,  // Mời xe vào.
  CAU_MOI_RA,  // Mời xe ra. Hẹn gặp lại quý khách.
  CAU_VANG_LAI_VAO,  // Xin chào quý khách. Vui lòng nhìn thẳng vào camera để nhận diện khuôn mặt.
  CAU_VANG_LAI_RA,  // Xin chào. Vui lòng giữ xe đứng yên trước camera, sau đó nhìn thẳng vào camera để xác minh khuôn mặt.
  CAU_MOI_THANH_TOAN,  // Vui lòng quét mã QR trên màn hình để thanh toán phí gửi xe.
  CAU_THANH_TOAN_OK,  // Thanh toán thành công. Cảm ơn quý khách.
  CAU_MAT_THAT_BAI,  // Nhận diện khuôn mặt thất bại. Vui lòng liên hệ bảo vệ để được hỗ trợ.
  CAU_MAT_KHONG_KHOP,  // Khuôn mặt không khớp với lúc gửi xe. Vui lòng liên hệ bảo vệ.
  CAU_BIEN_KHONG_KHOP,  // Biển số không khớp với xe đã đăng ký. Vui lòng liên hệ bảo vệ.
  CAU_BIEN_KHONG_DOC_DUOC,  // Không đọc được biển số. Vui lòng dừng xe ngay ngắn trước camera.
  CAU_BIEN_DANG_TRONG_BAI,  // Biển số này đang có xe trong bãi. Vui lòng liên hệ bảo vệ.
  CAU_THE_KHONG_HOP_LE,  // Thẻ không hợp lệ hoặc chưa được đăng ký.
  CAU_DA_CO_XE_TRONG_BAI,  // Tài khoản này đang có xe gửi trong bãi.
  CAU_CHUA_DANG_KY_XE,  // Tài khoản chưa đăng ký phương tiện.
  CAU_KHONG_TIM_THAY_LUOT,  // Không tìm thấy lượt gửi xe. Vui lòng liên hệ bảo vệ.
  CAU_TAI_KHOAN_KHOA,  // Tài khoản không còn hoạt động. Vui lòng liên hệ bảo vệ.
  CAU_BAI_HET_CHO,  // Bãi xe đã hết chỗ. Mong quý khách thông cảm.
  CAU_CONG_DANG_BAN,  // Cổng đang xử lý xe phía trước. Vui lòng chờ trong giây lát.
  CAU_DT_CHUA_BAT,  // Vui lòng mở ứng dụng UniPark và bấm bắt đầu chạm.
  CAU_DT_SONG_YEU,  // Chưa đọc được điện thoại. Vui lòng đặt điện thoại sát đầu đọc và giữ yên.
  CAU_MA_CHAM_HET_HAN,  // Mã chạm đã hết hạn. Vui lòng bấm bắt đầu chạm lại.
  CAU_CAMERA_LOI,  // Camera đang gặp sự cố. Vui lòng liên hệ bảo vệ.
  CAU_HE_THONG_CHAM,  // Hệ thống phản hồi chậm. Vui lòng thử lại.
  CAU_LOI_HE_THONG,  // Hệ thống gặp sự cố. Vui lòng liên hệ bảo vệ.
  CAU_DA_HUY,  // Lượt nhận diện đã được hủy.
  CAU_KIEM_TRA_THU_CONG,  // Đang kiểm tra thủ công, vui lòng chờ.
  CAU_MAT_MAY_CHU,  // Mất kết nối máy chủ. Hệ thống đang thử kết nối lại.
  CAU_CO_MAY_CHU,  // Đã kết nối lại máy chủ.
  CAU_MAT_BO_DIEU_KHIEN,  // Bộ điều khiển cổng mất kết nối. Vui lòng kiểm tra thiết bị.
  CAU_CO_BO_DIEU_KHIEN,  // Bộ điều khiển cổng đã hoạt động trở lại.
  CAU_MAT_WIFI,  // Mất kết nối mạng.
  CAU_SAN_SANG,  // Hệ thống UniPark đã sẵn sàng.
  SO_CAU,
  CAU_KHONG = 0xFF
};
