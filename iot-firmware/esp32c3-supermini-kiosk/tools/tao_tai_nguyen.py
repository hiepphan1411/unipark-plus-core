"""
Sinh tài nguyên cho sketch Super Mini (chạy lại khi muốn đổi câu đọc / font / logo):

  python tao_tai_nguyen.py --fonts <thư mục chứa BeVietnamPro-*.ttf> [--engine google|edge]

Cần: pip install pillow numpy gTTS edge-tts imageio-ffmpeg (tải giọng đọc cần Internet).
Giọng: google = Google Translate TTS (giọng nữ, mặc định); edge = Microsoft Edge neural
(--voice vi-VN-NamMinhNeural) - dịch vụ edge hay từ chối kết nối nên để tuỳ chọn.
Muốn đổi câu: sửa CAU_DOC, xoá mp3 cũ trong --cache rồi chạy lại.
Font Be Vietnam Pro (SIL OFL): https://github.com/google/fonts/tree/main/ofl/bevietnampro

Sinh ra trong ../supermini_kiosk/:
  - tn_font.h   : font VLW (khử răng cưa, có dấu tiếng Việt) cho LovyanGFX loadFont
  - tn_logo.h   : logo UniPark+ dạng ARGB8888 (pushAlphaImage) - cùng hình với LogoMark của web
  - tn_giong.h  : các câu thông báo, IMA ADPCM 4 bit 16 kHz mono (chỉ am_thanh.cpp include)
  - tn_giong_ma.h : enum mã câu CAU_... cho các file khác
"""
import argparse
import asyncio
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

THU_MUC_SKETCH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "supermini_kiosk")

# ============================================================
# Font
# ============================================================
CHU_VIET = (
    "àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ"
)
KY_TU_VAN_BAN = (
    [chr(c) for c in range(0x20, 0x7F)]
    + list(CHU_VIET)
    + list(CHU_VIET.upper())
    + list("•·–—°₫…→←")
)
KY_TU_SO = list(" 0123456789:/.,-+%đ₫")

# (tên mảng, file ttf, cỡ px, bộ ký tự)
DANH_SACH_FONT = [
    ("FONT_NHO", "BeVietnamPro-SemiBold.ttf", 13, KY_TU_VAN_BAN),
    ("FONT_THUONG", "BeVietnamPro-SemiBold.ttf", 16, KY_TU_VAN_BAN),
    ("FONT_TIEU_DE", "BeVietnamPro-Bold.ttf", 23, KY_TU_VAN_BAN),
    ("FONT_SO_VUA", "BeVietnamPro-ExtraBold.ttf", 30, KY_TU_SO + list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")),
    ("FONT_SO_LON", "BeVietnamPro-ExtraBold.ttf", 58, KY_TU_SO),
    # Bộ cho màn nhỏ 128x128 (man_hinh.cpp chọn theo TFT_CAO); mảng không dùng tới bị linker bỏ
    ("FONT_NHO_128", "BeVietnamPro-SemiBold.ttf", 11, KY_TU_VAN_BAN),
    ("FONT_THUONG_128", "BeVietnamPro-SemiBold.ttf", 12, KY_TU_VAN_BAN),
    ("FONT_TIEU_DE_128", "BeVietnamPro-Bold.ttf", 15, KY_TU_VAN_BAN),
    ("FONT_SO_VUA_128", "BeVietnamPro-ExtraBold.ttf", 18, KY_TU_SO + list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")),
    ("FONT_SO_LON_128", "BeVietnamPro-ExtraBold.ttf", 36, KY_TU_SO),
]


def tao_vlw(duong_dan_ttf, co_chu, ky_tu):
    """Định dạng VLW (Processing smooth font) mà LovyanGFX/TFT_eSPI đọc: big-endian int32."""
    font = ImageFont.truetype(duong_dan_ttf, co_chu)
    ky_tu = sorted(set(ky_tu), key=ord)  # LovyanGFX tìm glyph bằng lower_bound -> phải tăng dần
    dau = []
    anh = []
    for ch in ky_tu:
        x0, y0, x1, y1 = font.getbbox(ch, anchor="ls")
        rong, cao = x1 - x0, y1 - y0
        buoc = int(round(font.getlength(ch)))
        if rong <= 0 or cao <= 0:  # dấu cách: bitmap 1x1 trong suốt cho chắc
            x0, y0, rong, cao = 0, -1, 1, 1
            bitmap = bytes([0])
        else:
            img = Image.new("L", (rong, cao), 0)
            ImageDraw.Draw(img).text((-x0, -y0), ch, font=font, fill=255, anchor="ls")
            bitmap = img.tobytes()
        dau.append((ord(ch), cao, rong, buoc, -y0, x0))
        anh.append(bitmap)

    def be32(v):
        return int(v & 0xFFFFFFFF).to_bytes(4, "big")

    ascent = -font.getbbox("d", anchor="ls")[1]
    descent = font.getbbox("p", anchor="ls")[3]
    out = bytearray()
    for v in (len(ky_tu), 11, co_chu, 0, ascent, descent):
        out += be32(v)
    for ma, cao, rong, buoc, dy, dx in dau:
        for v in (ma, cao, rong, buoc, dy, dx, 0):
            out += be32(v)
    for b in anh:
        out += b
    return bytes(out)


# ============================================================
# Logo - hình học lấy từ LogoMark (unipark-plus-web/src/shared/ui/Logo.tsx), viewBox 120
# ============================================================
def bezier(p0, p1, p2, p3, n=24):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2, p3 = (np.array(p, dtype=float) for p in (p0, p1, p2, p3))
    return list(map(tuple, (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t**2 * p2 + t**3 * p3))


def hinh_chu_u():
    # M 44 36 V 60 C 44 68.84 51.16 76 60 76 C 68.84 76 76 68.84 76 60 V 48 H 64 V 60
    # C 64 62.21 62.21 64 60 64 C 57.79 64 56 62.21 56 60 V 36 H 44 Z
    pts = [(44, 36), (44, 60)]
    pts += bezier((44, 60), (44, 68.84), (51.16, 76), (60, 76))
    pts += bezier((60, 76), (68.84, 76), (76, 68.84), (76, 60))
    pts += [(76, 48), (64, 48), (64, 60)]
    pts += bezier((64, 60), (64, 62.21), (62.21, 64), (60, 64))
    pts += bezier((60, 64), (57.79, 64), (56, 62.21), (56, 60))
    pts += [(56, 36)]
    return pts


def hinh_tab():
    # M 60 36 H 70 C 74.42 36 78 39.58 78 44 C 78 48.42 74.42 52 70 52 H 60 V 36 Z
    pts = [(60, 36), (70, 36)]
    pts += bezier((70, 36), (74.42, 36), (78, 39.58), (78, 44))
    pts += bezier((78, 44), (78, 48.42), (74.42, 52), (70, 52))
    pts += [(60, 52)]
    return pts


def ve_logo(kich_thuoc):
    """Vẽ ở độ phân giải gấp 8 rồi thu nhỏ -> viền mượt. Cắt sát vùng có hình, giữ tỉ lệ."""
    X = 8
    cung = 120 * X
    s = lambda pts: [(x * X, y * X) for x, y in pts]

    # Lục giác tô gradient chéo (#10B981 -> #047857, sáng hơn web để nổi trên nền tối)
    mask = Image.new("L", (cung, cung), 0)
    ImageDraw.Draw(mask).polygon(s([(60, 18), (92, 36), (92, 72), (60, 90), (28, 72), (28, 36)]), fill=255)
    yy, xx = np.mgrid[0:cung, 0:cung] / cung
    t = np.clip((xx + yy) / 2 * 1.3 - 0.15, 0, 1)[..., None]
    c0 = np.array([0x10, 0xB9, 0x81], float)
    c1 = np.array([0x04, 0x6C, 0x4E], float)
    rgb = (c0 * (1 - t) + c1 * t).astype(np.uint8)
    nen = Image.fromarray(np.dstack([rgb, np.array(mask)]), "RGBA")

    lop = Image.new("RGBA", (cung, cung), (0, 0, 0, 0))
    d = ImageDraw.Draw(lop)
    d.polygon(s(hinh_chu_u()), fill=(255, 255, 255, 255))
    d.polygon(s(hinh_tab()), fill=(0x7F, 0xF0, 0xC4, 255))
    d.ellipse([(76 * X, 18 * X), (96 * X, 38 * X)], fill=(0x7F, 0xF0, 0xC4, 255))
    w = int(2.5 * X)
    d.line([(86 * X, 23 * X), (86 * X, 33 * X)], fill=(0x04, 0x19, 0x14, 255), width=w)
    d.line([(81 * X, 28 * X), (91 * X, 28 * X)], fill=(0x04, 0x19, 0x14, 255), width=w)
    for x, y in ((86, 23), (86, 33), (81, 28), (91, 28)):
        r = w / 2
        d.ellipse([(x * X - r, y * X - r), (x * X + r, y * X + r)], fill=(0x04, 0x19, 0x14, 255))
    anh = Image.alpha_composite(nen, lop)

    # Cắt vùng x 26..98, y 16..92 (lục giác + dấu cộng), vuông 76x76
    anh = anh.crop((24 * X, 16 * X, 100 * X, 92 * X))
    return anh.resize((kich_thuoc, kich_thuoc), Image.LANCZOS)


def mang_argb(anh):
    a = np.array(anh.convert("RGBA"), dtype=np.uint32)
    # argb8888_t của LovyanGFX: byte thấp -> cao là B, G, R, A (uint32 0xAARRGGBB little-endian)
    v = (a[..., 3] << 24) | (a[..., 0] << 16) | (a[..., 1] << 8) | a[..., 2]
    return v.flatten()


# ============================================================
# Giọng đọc
# ============================================================
CAU_DOC = [
    ("XAC_THUC_OK", "Xác thực thành công."),
    ("MOI_VAO", "Mời xe vào."),
    ("MOI_RA", "Mời xe ra. Hẹn gặp lại quý khách."),
    ("VANG_LAI_VAO", "Xin chào quý khách. Vui lòng nhìn thẳng vào camera để nhận diện khuôn mặt."),
    ("VANG_LAI_RA", "Xin chào. Vui lòng giữ xe đứng yên trước camera, sau đó nhìn thẳng vào camera để xác minh khuôn mặt."),
    ("MOI_THANH_TOAN", "Vui lòng quét mã QR trên màn hình để thanh toán phí gửi xe."),
    ("THANH_TOAN_OK", "Thanh toán thành công. Cảm ơn quý khách."),
    ("MAT_THAT_BAI", "Nhận diện khuôn mặt thất bại. Vui lòng liên hệ bảo vệ để được hỗ trợ."),
    ("MAT_KHONG_KHOP", "Khuôn mặt không khớp với lúc gửi xe. Vui lòng liên hệ bảo vệ."),
    ("BIEN_KHONG_KHOP", "Biển số không khớp với xe đã đăng ký. Vui lòng liên hệ bảo vệ."),
    ("BIEN_KHONG_DOC_DUOC", "Không đọc được biển số. Vui lòng dừng xe ngay ngắn trước camera."),
    ("BIEN_DANG_TRONG_BAI", "Biển số này đang có xe trong bãi. Vui lòng liên hệ bảo vệ."),
    ("THE_KHONG_HOP_LE", "Thẻ không hợp lệ hoặc chưa được đăng ký."),
    ("DA_CO_XE_TRONG_BAI", "Tài khoản này đang có xe gửi trong bãi."),
    ("CHUA_DANG_KY_XE", "Tài khoản chưa đăng ký phương tiện."),
    ("KHONG_TIM_THAY_LUOT", "Không tìm thấy lượt gửi xe. Vui lòng liên hệ bảo vệ."),
    ("TAI_KHOAN_KHOA", "Tài khoản không còn hoạt động. Vui lòng liên hệ bảo vệ."),
    ("BAI_HET_CHO", "Bãi xe đã hết chỗ. Mong quý khách thông cảm."),
    ("CONG_DANG_BAN", "Cổng đang xử lý xe phía trước. Vui lòng chờ trong giây lát."),
    ("DT_CHUA_BAT", "Vui lòng mở ứng dụng UniPark và bấm bắt đầu chạm."),
    ("DT_SONG_YEU", "Chưa đọc được điện thoại. Vui lòng đặt điện thoại sát đầu đọc và giữ yên."),
    ("MA_CHAM_HET_HAN", "Mã chạm đã hết hạn. Vui lòng bấm bắt đầu chạm lại."),
    ("CAMERA_LOI", "Camera đang gặp sự cố. Vui lòng liên hệ bảo vệ."),
    ("HE_THONG_CHAM", "Hệ thống phản hồi chậm. Vui lòng thử lại."),
    ("LOI_HE_THONG", "Hệ thống gặp sự cố. Vui lòng liên hệ bảo vệ."),
    ("DA_HUY", "Lượt nhận diện đã được hủy."),
    ("KIEM_TRA_THU_CONG", "Đang kiểm tra thủ công, vui lòng chờ."),
    ("MAT_MAY_CHU", "Mất kết nối máy chủ. Hệ thống đang thử kết nối lại."),
    ("CO_MAY_CHU", "Đã kết nối lại máy chủ."),
    ("MAT_BO_DIEU_KHIEN", "Bộ điều khiển cổng mất kết nối. Vui lòng kiểm tra thiết bị."),
    ("CO_BO_DIEU_KHIEN", "Bộ điều khiển cổng đã hoạt động trở lại."),
    ("MAT_WIFI", "Mất kết nối mạng."),
    ("SAN_SANG", "Hệ thống UniPark đã sẵn sàng."),
]

TAN_SO = 16000

BUOC_ADPCM = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73,
    80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494,
    544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499,
    2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
    12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]
DOI_CHI_SO = [-1, -1, -1, -1, 2, 4, 6, 8]


def ma_hoa_adpcm(mau):
    """IMA ADPCM 1 luồng liên tục (không header khối), bắt đầu du_doan=0, chi_so=0 - khớp giaiMaAdpcm()."""
    du_doan, chi_so = 0, 0
    nibbles = []
    for x in mau:
        buoc = BUOC_ADPCM[chi_so]
        hieu = int(x) - du_doan
        ma = 0
        if hieu < 0:
            ma = 8
            hieu = -hieu
        delta = buoc >> 3
        if hieu >= buoc:
            ma |= 4
            hieu -= buoc
            delta += buoc
        buoc >>= 1
        if hieu >= buoc:
            ma |= 2
            hieu -= buoc
            delta += buoc
        buoc >>= 1
        if hieu >= buoc:
            ma |= 1
            delta += buoc
        du_doan = du_doan - delta if ma & 8 else du_doan + delta
        du_doan = max(-32768, min(32767, du_doan))
        chi_so = max(0, min(88, chi_so + DOI_CHI_SO[ma & 7]))
        nibbles.append(ma)
    if len(nibbles) % 2:
        nibbles.append(0)
    return bytes((nibbles[i] | (nibbles[i + 1] << 4)) for i in range(0, len(nibbles), 2))


async def tai_giong(engine, giong, thu_muc):
    for ten, cau in CAU_DOC:
        mp3 = os.path.join(thu_muc, ten + ".mp3")
        if os.path.exists(mp3) and os.path.getsize(mp3) > 0:
            continue
        if engine == "google":
            from gtts import gTTS

            gTTS(cau, lang="vi").save(mp3)
            print("  tải", ten)
            continue

        import edge_tts

        # Dịch vụ thỉnh thoảng trả rỗng (NoAudioReceived) - thử lại vài lần
        for lan in range(4):
            try:
                await edge_tts.Communicate(cau, giong).save(mp3)
                break
            except edge_tts.exceptions.NoAudioReceived:
                await asyncio.sleep(2 + lan * 2)
        else:
            raise RuntimeError(f"Không tải được câu {ten}")
        print("  tải", ten)


def doc_pcm(mp3):
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    raw = subprocess.run(
        [ffmpeg, "-v", "error", "-i", mp3, "-ac", "1", "-ar", str(TAN_SO),
         "-af", "highpass=f=120", "-f", "s16le", "-"],
        check=True, capture_output=True,
    ).stdout
    mau = np.frombuffer(raw, dtype=np.int16).astype(np.float64)
    # Cắt lặng đầu/cuối, chừa 60ms cho tự nhiên
    nguong = np.max(np.abs(mau)) * 0.02
    co_tieng = np.where(np.abs(mau) > nguong)[0]
    dau = max(0, co_tieng[0] - TAN_SO * 60 // 1000)
    cuoi = min(len(mau), co_tieng[-1] + TAN_SO * 60 // 1000)
    mau = mau[dau:cuoi]
    mau = mau / np.max(np.abs(mau)) * 30000  # chuẩn hoá đỉnh ~ -0.8 dBFS
    return np.clip(np.round(mau), -32768, 32767).astype(np.int16)


# ============================================================
def ghi_mang_c(f, ten, du_lieu, kieu="uint8_t", moi_dong=20, dinh_dang="0x%02X"):
    f.write(f"const {kieu} {ten}[] PROGMEM = {{\n")
    for i in range(0, len(du_lieu), moi_dong):
        f.write("  " + ",".join(dinh_dang % v for v in du_lieu[i:i + moi_dong]) + ",\n")
    f.write("};\n\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fonts", required=True)
    ap.add_argument("--engine", choices=["google", "edge"], default="google")
    ap.add_argument("--voice", default="vi-VN-NamMinhNeural")
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "giong_mp3"))
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)

    with open(os.path.join(THU_MUC_SKETCH, "tn_font.h"), "w", encoding="utf-8", newline="\n") as f:
        f.write("// Sinh tự động bởi tools/tao_tai_nguyen.py - KHÔNG sửa tay.\n")
        f.write("// Font Be Vietnam Pro (SIL Open Font License 1.1) - định dạng VLW cho LovyanGFX.\n")
        f.write("#pragma once\n#include <Arduino.h>\n\n")
        for ten, ttf, co, ky_tu in DANH_SACH_FONT:
            du_lieu = tao_vlw(os.path.join(a.fonts, ttf), co, ky_tu)
            ghi_mang_c(f, ten, du_lieu)
            print(f"font {ten}: {len(du_lieu)} byte")

    with open(os.path.join(THU_MUC_SKETCH, "tn_logo.h"), "w", encoding="utf-8", newline="\n") as f:
        f.write("// Sinh tự động bởi tools/tao_tai_nguyen.py - logo UniPark+ ARGB8888 (pushAlphaImage).\n")
        f.write("#pragma once\n#include <Arduino.h>\n\n")
        for ten, kt in (("LOGO_LON", 96), ("LOGO_NHO", 22), ("LOGO_LON_128", 52), ("LOGO_NHO_128", 14)):
            f.write(f"#define {ten}_KT {kt}\n")
            ghi_mang_c(f, ten, mang_argb(ve_logo(kt)), "uint32_t", 10, "0x%08X")
        print("logo xong")

    asyncio.run(tai_giong(a.engine, a.voice, a.cache))
    tong = 0
    nguon = "Google Translate TTS" if a.engine == "google" else a.voice + " (Microsoft Edge TTS)"
    with open(os.path.join(THU_MUC_SKETCH, "tn_giong.h"), "w", encoding="utf-8", newline="\n") as f:
        f.write(f"// Sinh tự động bởi tools/tao_tai_nguyen.py - giọng {nguon},\n")
        f.write(f"// IMA ADPCM 4 bit, {TAN_SO} Hz mono, 1 luồng liên tục bắt đầu (0, 0).\n")
        f.write("// Chỉ am_thanh.cpp include file này; file khác dùng tn_giong_ma.h.\n")
        f.write('#pragma once\n#include <Arduino.h>\n#include "tn_giong_ma.h"\n\n')
        f.write(f"#define GIONG_TAN_SO {TAN_SO}\n\n")
        for ten, cau in CAU_DOC:
            mau = doc_pcm(os.path.join(a.cache, ten + ".mp3"))
            adpcm = ma_hoa_adpcm(mau)
            tong += len(adpcm)
            f.write(f"// \"{cau}\" - {len(mau) / TAN_SO:.1f}s\n")
            ghi_mang_c(f, "GIONG_" + ten, adpcm)
        f.write("struct CauDoc {\n  const uint8_t *duLieu;\n  uint32_t soMau;\n};\n\n")
        f.write("const CauDoc DANH_SACH_CAU[SO_CAU] = {\n")
        for ten, _ in CAU_DOC:
            f.write(f"  {{GIONG_{ten}, sizeof(GIONG_{ten}) * 2}},\n")
        f.write("};\n")
    with open(os.path.join(THU_MUC_SKETCH, "tn_giong_ma.h"), "w", encoding="utf-8", newline="\n") as f:
        f.write("// Sinh tự động bởi tools/tao_tai_nguyen.py - mã các câu thông báo (dữ liệu ở tn_giong.h).\n")
        f.write("#pragma once\n#include <stdint.h>\n\nenum MaCau : uint8_t {\n")
        for ten, cau in CAU_DOC:
            f.write(f"  CAU_{ten},  // {cau}\n")
        f.write("  SO_CAU,\n  CAU_KHONG = 0xFF\n};\n")
    print(f"giọng đọc: {len(CAU_DOC)} câu, {tong / 1024:.0f} KB")


if __name__ == "__main__":
    sys.exit(main())
