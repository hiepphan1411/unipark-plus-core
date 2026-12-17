import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { AdminDateRangeQueryDto } from './admin-common.dto';
import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../../payment/util/payment.constants';
import { CheckinStatus } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import { GateAuditLogDto } from '../../vehicle-checkin/dto/gate-audit.dto';

export class ListTransactionsQueryDto extends AdminDateRangeQueryDto {
  @ApiPropertyOptional({ enum: TransactionType })
  @IsOptional()
  @IsEnum(TransactionType)
  type?: TransactionType;

  @ApiPropertyOptional({ enum: TransactionStatus })
  @IsOptional()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;
}

export class TxUserDto {
  @ApiProperty() id!: number;
  @ApiProperty({ type: String, nullable: true }) fullName!: string | null;
  @ApiProperty() email!: string;
}

export class AdminTransactionDto {
  @ApiProperty() id!: number;
  @ApiProperty({ example: '50000.00' }) amount!: string;
  @ApiProperty({ enum: TransactionType }) type!: TransactionType;
  @ApiProperty({ enum: TransactionStatus }) status!: TransactionStatus;
  @ApiProperty({ type: String, nullable: true }) method!: string | null;
  @ApiProperty({ type: String, nullable: true }) referenceCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) sepayTransactionId!:
    string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: TxUserDto, nullable: true }) user!: TxUserDto | null;
}

export class AdminTransactionDetailDto extends AdminTransactionDto {
  @ApiProperty({ type: Number, nullable: true }) walletId!: number | null;
  @ApiProperty({ example: '150000.00', type: String, nullable: true })
  walletBalance!: string | null;
  @ApiProperty({ type: Object, nullable: true }) sepayRawPayload!: Record<
    string,
    unknown
  > | null;
}

export class TransactionSummaryDto {
  @ApiProperty({
    description: 'Tổng tiền giao dịch SUCCESS theo loại, trong bộ lọc hiện tại',
  })
  successAmountByType!: Record<string, number>;
  @ApiProperty() countByStatus!: Record<string, number>;
}

export class ListSessionsQueryDto extends AdminDateRangeQueryDto {
  @ApiPropertyOptional({ enum: CheckinStatus })
  @IsOptional()
  @IsEnum(CheckinStatus)
  status?: CheckinStatus;

  @ApiPropertyOptional({
    enum: ['member', 'guest'],
    description: 'member = có tài khoản, guest = vãng lai',
  })
  @IsOptional()
  @IsIn(['member', 'guest'])
  owner?: 'member' | 'guest';
}

export class AdminSessionDto {
  @ApiProperty() id!: string;
  @ApiProperty() entryPlate!: string;
  @ApiProperty({ type: String, nullable: true }) exitPlate!: string | null;
  @ApiProperty() entryTime!: Date;
  @ApiProperty({ type: Date, nullable: true }) exitTime!: Date | null;
  @ApiProperty({ enum: CheckinStatus }) status!: CheckinStatus;
  @ApiProperty({ type: String, nullable: true }) feeCharged!: string | null;
  @ApiProperty({ type: String, nullable: true }) cardUid!: string | null;
  @ApiProperty({ type: Number, nullable: true }) durationMinutes!:
    number | null;
  @ApiProperty() plateMismatch!: boolean;
  @ApiProperty() hasImages!: boolean;
  @ApiProperty({ type: TxUserDto, nullable: true }) user!: TxUserDto | null;
}

export class AdminSessionDetailDto extends AdminSessionDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Data URI hoặc URL',
  })
  entryImage!: string | null;
  @ApiProperty({ type: String, nullable: true }) exitImage!: string | null;
  @ApiProperty({ type: String, nullable: true }) packageName!: string | null;
  @ApiProperty({ type: String, nullable: true }) vehiclePlate!: string | null;
  @ApiProperty({ type: Date, nullable: true }) entryConfirmedAt!: Date | null;
  @ApiProperty({
    type: GateAuditLogDto,
    isArray: true,
    description:
      'Lượt vào/ra của phiên do bảo vệ nhập tay hoặc nút khẩn cấp: ai bấm, lý do, giấy tờ đã ' +
      'đối chiếu. Rỗng = phiên chạy hoàn toàn bằng thẻ/điện thoại + AI.',
  })
  gateOverrides!: GateAuditLogDto[];
}
