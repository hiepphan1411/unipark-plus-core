import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';

export interface VietQrParams {
  bankBin: string; // Mã BIN ngân hàng theo chuẩn NAPAS (vd: 970422 = MB Bank)
  accountNumber: string;
  accountName: string;
  amount: number;
  addInfo: string; // Nội dung chuyển khoản (reference_code)
}

const EMVCO_PAYLOAD_FORMAT_INDICATOR = '01';
const NAPAS_GUID = 'A000000727';
const SERVICE_CODE_TRANSFER_TO_ACCOUNT = 'QRIBFTTA';
const MERCHANT_CATEGORY_CODE_UNCLASSIFIED = '0000';
const CURRENCY_CODE_VND = '704';
const COUNTRY_CODE_VN = 'VN';
const DEFAULT_MERCHANT_CITY = 'Ho Chi Minh';

// U+0300-U+036F: dải ký tự dấu tổ hợp (combining diacritical marks) sinh ra sau khi
// normalize('NFD') một chuỗi tiếng Việt có dấu — dùng để loại bỏ dấu trước khi đưa vào QR.
const COMBINING_DIACRITICS_PATTERN = /[̀-ͯ]/g;

/**
 * Sinh mã VietQR (chuẩn EMVCo QR Code for Payment Systems, mở rộng bởi NAPAS/VietQR
 * cho chuyển khoản nhanh 24/7). Tự dựng chuỗi TLV theo đúng đặc tả — không gọi API
 * tạo QR của SePay để giảm phụ thuộc dịch vụ ngoài cho một thao tác không bắt buộc.
 *
 * Tham khảo cấu trúc field: https://vietqr.net (VietQR - NAPAS), EMVCo QR Code Specification.
 */
@Injectable()
export class QrCodeService {
  async generateVietQr(
    params: VietQrParams,
  ): Promise<{ qrDataUrl: string; emvPayload: string }> {
    const emvPayload = this.buildEmvPayload(params);
    const qrDataUrl = await QRCode.toDataURL(emvPayload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
    });
    return { qrDataUrl, emvPayload };
  }

  private buildEmvPayload(params: VietQrParams): string {
    const bankBin = params.bankBin.trim();
    const accountNumber = params.accountNumber.trim();

    const consumerAccountInfo =
      this.tlv('00', bankBin) + this.tlv('01', accountNumber);

    const merchantAccountInfo =
      this.tlv('00', NAPAS_GUID) +
      this.tlv('01', consumerAccountInfo) +
      this.tlv('02', SERVICE_CODE_TRANSFER_TO_ACCOUNT);

    const additionalData = this.tlv(
      '08',
      this.truncate(this.stripDiacritics(params.addInfo), 25),
    );

    const fieldsWithoutCrc =
      this.tlv('00', EMVCO_PAYLOAD_FORMAT_INDICATOR) +
      this.tlv('01', '12') + // 12 = Dynamic QR (chứa số tiền cố định cho 1 lần giao dịch)
      this.tlv('38', merchantAccountInfo) +
      this.tlv('52', MERCHANT_CATEGORY_CODE_UNCLASSIFIED) +
      this.tlv('53', CURRENCY_CODE_VND) +
      this.tlv('54', String(Math.round(params.amount))) +
      this.tlv('58', COUNTRY_CODE_VN) +
      this.tlv(
        '59',
        this.truncate(this.stripDiacritics(params.accountName), 25),
      ) +
      this.tlv(
        '60',
        this.truncate(this.stripDiacritics(DEFAULT_MERCHANT_CITY), 15),
      ) +
      this.tlv('62', additionalData) +
      '6304'; // ID 63, length 04 — placeholder cho CRC sắp tính

    const crc = this.crc16Ccitt(fieldsWithoutCrc);
    return fieldsWithoutCrc + crc;
  }

  private tlv(id: string, value: string): string {
    const length = value.length.toString().padStart(2, '0');
    return `${id}${length}${value}`;
  }

  private truncate(value: string, maxLength: number): string {
    return value.slice(0, maxLength);
  }

  private stripDiacritics(value: string): string {
    return value
      .normalize('NFD')
      .replace(COMBINING_DIACRITICS_PATTERN, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  // CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) — thuật toán CRC bắt buộc theo đặc tả EMVCo.
  private crc16Ccitt(payload: string): string {
    let crc = 0xffff;
    for (let i = 0; i < payload.length; i++) {
      crc ^= payload.charCodeAt(i) << 8;
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc & 0x8000) !== 0 ? (crc << 1) ^ 0x1021 : crc << 1;
        crc &= 0xffff;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
}
