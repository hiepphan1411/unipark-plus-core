import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  GateAuditAction,
  GateOverrideReason,
  OverrideIdentityProof,
} from '../util/gate-audit.constants';

const trimOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Phần chung của check-in/check-out tay: vì sao phải can thiệp và đã xác minh chủ xe ra sao. */
export class GateOverrideContextDto {
  @ApiProperty({
    enum: GateOverrideReason,
    example: GateOverrideReason.LOST_CARD,
    description:
      'Lý do bảo vệ phải can thiệp. OTHER thì bắt buộc ghi `note`. Được ghi vào nhật ký can ' +
      'thiệp cổng (chuỗi băm, không sửa/xoá được) cùng tài khoản bảo vệ và IP.',
  })
  @IsEnum(GateOverrideReason)
  reason!: GateOverrideReason;

  @ApiPropertyOptional({
    example: 'Khách quên điện thoại, đã gọi xác nhận với chủ xe',
    maxLength: 300,
  })
  @IsOptional()
  @Transform(trimOrUndefined)
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({
    enum: OverrideIdentityProof,
    description:
      'Bắt buộc khi cho xe ĐÃ ĐĂNG KÝ ra mà không có thẻ/điện thoại (không gửi cardUid): ' +
      'giấy tờ bảo vệ đã đối chiếu với chủ xe. Không lưu số giấy tờ.',
  })
  @IsOptional()
  @IsEnum(OverrideIdentityProof)
  identityProof?: OverrideIdentityProof;
}

/** Người đang thao tác - controller lấy từ JWT, không nhận từ body. */
export interface GateOperator {
  userId: number;
  role: string;
  ipAddress: string | null;
}

export class GateAuditQueryDto {
  @ApiPropertyOptional({ enum: GateAuditAction })
  @IsOptional()
  @IsEnum(GateAuditAction)
  action?: GateAuditAction;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  operatorUserId?: number;

  @ApiPropertyOptional({ example: '59X1' })
  @IsOptional()
  @Transform(trimOrUndefined)
  @IsString()
  @MaxLength(20)
  plate?: string;

  @ApiPropertyOptional({ example: '2026-12-01T00:00:00.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @ApiPropertyOptional({ example: 200, default: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

export class GateAuditLogDto {
  @ApiProperty({ example: '42' })
  id!: string;

  @ApiProperty({ example: 42 })
  chainSeq!: number;

  @ApiProperty({ enum: GateAuditAction })
  action!: GateAuditAction;

  @ApiProperty({ example: 'Cho xe ra bằng tay' })
  actionLabel!: string;

  @ApiProperty({ enum: ['entry', 'exit'] })
  direction!: 'entry' | 'exit';

  @ApiPropertyOptional({ nullable: true })
  sessionId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '59X1-123.45' })
  plate!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cardUid!: string | null;

  @ApiPropertyOptional({ nullable: true })
  ownerUserId!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'null khi là nút vật lý ở chốt bảo vệ (không biết ai bấm).',
  })
  operatorUserId!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 'Nguyễn Văn A' })
  operatorName!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'security' })
  operatorRole!: string | null;

  @ApiPropertyOptional({ nullable: true, enum: GateOverrideReason })
  reason!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Khách mất hoặc quên thẻ' })
  reasonLabel!: string | null;

  @ApiPropertyOptional({ nullable: true, enum: OverrideIdentityProof })
  identityProof!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'CCCD' })
  identityProofLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiPropertyOptional({ nullable: true })
  ipAddress!: string | null;

  @ApiProperty()
  occurredAt!: string;

  @ApiProperty({
    description: 'SHA-256 của dòng, nối với prevHash của dòng sau.',
  })
  rowHash!: string;
}

export class GateAuditChainStatusDto {
  @ApiProperty({
    description: 'true = không dòng nào bị sửa, xoá hay chèn lén.',
  })
  ok!: boolean;

  @ApiProperty({ example: 120 })
  checked!: number;

  @ApiPropertyOptional({ nullable: true })
  headSeq!: number | null;

  @ApiPropertyOptional({ nullable: true })
  headHash!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Dòng đầu tiên lệch chuỗi (chỉ có khi ok=false).',
  })
  brokenAt?: { id: string; chainSeq: number; reason: string } | null;

  @ApiProperty()
  verifiedAt!: string;
}
