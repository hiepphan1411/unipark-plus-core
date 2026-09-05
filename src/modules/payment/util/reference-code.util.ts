import { customAlphabet } from 'nanoid';

// Bỏ các ký tự dễ nhầm khi đọc/gõ tay: 0/O, 1/I
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const PREFIX = 'UP';

const generateSuffix = customAlphabet(ALPHABET, CODE_LENGTH);

export function generateReferenceCode(): string {
  return `${PREFIX}${generateSuffix()}`;
}

// Ngân hàng thường thêm tiền tố/hậu tố vào nội dung chuyển khoản gốc (vd: "NGUYEN VAN A chuyen tien UP7K9QXZ2B"),
// nên phải trích xuất bằng regex thay vì so khớp tuyệt đối.
const REFERENCE_CODE_PATTERN = new RegExp(
  `${PREFIX}[${ALPHABET}]{${CODE_LENGTH}}`,
);

export function extractReferenceCode(
  content: string | null | undefined,
): string | null {
  if (!content) {
    return null;
  }
  const match = REFERENCE_CODE_PATTERN.exec(content.toUpperCase());
  return match ? match[0] : null;
}
