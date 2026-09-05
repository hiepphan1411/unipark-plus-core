import { IsIn, IsInt, IsNumber, IsOptional, IsString } from 'class-validator';

// Cấu trúc payload thật của webhook SePay — xem https://docs.sepay.vn (mục Webhooks).
// Lưu ý: trường `referenceCode` dưới đây là mã tham chiếu SMS của NGÂN HÀNG (vd "FT23xxxxxx"),
// KHÔNG phải reference_code nội bộ của UniPark+ — mã của UniPark+ nằm trong `content` và phải
// được trích xuất bằng regex (xem util/reference-code.util.ts).
export class SepayWebhookPayloadDto {
  @IsInt()
  id!: number;

  @IsString()
  gateway!: string;

  @IsString()
  transactionDate!: string;

  @IsString()
  accountNumber!: string;

  @IsOptional()
  @IsString()
  code!: string | null;

  @IsString()
  content!: string;

  @IsIn(['in', 'out'])
  transferType!: 'in' | 'out';

  @IsNumber()
  transferAmount!: number;

  @IsNumber()
  accumulated!: number;

  @IsOptional()
  @IsString()
  subAccount!: string | null;

  @IsOptional()
  @IsString()
  referenceCode!: string | null;

  @IsOptional()
  @IsString()
  description?: string;
}
