import { QrCodeService } from './qr-code.service';

describe('QrCodeService', () => {
  let service: QrCodeService;

  beforeEach(() => {
    service = new QrCodeService();
  });

  it('builds an EMVCo payload ending with a valid 4-hex-digit CRC and returns a PNG data URL', async () => {
    const { qrDataUrl, emvPayload } = await service.generateVietQr({
      bankBin: '970422',
      accountNumber: '0123456789',
      accountName: 'UNIPARK PLUS',
      amount: 50000,
      addInfo: 'UP7K9QXZ2B',
    });

    // Payload Format Indicator (ID 00) phải luôn là "01" theo đặc tả EMVCo.
    expect(emvPayload.startsWith('000201')).toBe(true);
    // Kết thúc bằng field CRC (ID 63, length 04) + 4 ký tự hex.
    expect(emvPayload).toMatch(/6304[0-9A-F]{4}$/);
    // Chứa đúng số tài khoản, BIN ngân hàng và nội dung chuyển khoản.
    expect(emvPayload).toContain('970422');
    expect(emvPayload).toContain('0123456789');
    expect(emvPayload).toContain('UP7K9QXZ2B');
    // Chứa đúng số tiền (không có phần thập phân với VND).
    expect(emvPayload).toContain('50000');

    expect(qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('strips Vietnamese diacritics from merchant name before encoding', async () => {
    const { emvPayload } = await service.generateVietQr({
      bankBin: '970422',
      accountNumber: '0123456789',
      accountName: 'Nguyễn Văn Đức',
      amount: 10000,
      addInfo: 'UPABCDEFGH',
    });

    expect(emvPayload).toContain('Nguyen Van Duc');
  });
});
