import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { RefundMethod, RefundRequestStatus } from '../util/payment.constants';

export class RequestPackageRefundDto {
  @ApiProperty({
    enum: RefundMethod,
    description: 'Chỉ hoàn vào ví UniPark+ của người mua.',
  })
  @IsEnum(RefundMethod)
  refundMethod!: RefundMethod;
}

export class PackageRefundEligibilityResponseDto {
  @ApiProperty() eligible!: boolean;
  @ApiPropertyOptional({
    description: 'Lý do không đủ điều kiện (chỉ có khi eligible=false).',
  })
  reason?: string;
  @ApiProperty({ description: 'Số tiền sẽ được hoàn vào ví.' })
  amount!: number;
  @ApiProperty({ description: 'Hạn chót còn được yêu cầu hoàn tiền.' })
  deadline!: Date;
}

export class PackageRefundRequestResponseDto {
  @ApiProperty() id!: number;
  @ApiProperty() userPackageId!: number;
  @ApiProperty() userId!: number;
  @ApiProperty() packageName!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ enum: RefundMethod }) refundMethod!: RefundMethod;
  @ApiProperty({ enum: RefundRequestStatus }) status!: RefundRequestStatus;
  @ApiProperty() requestedAt!: Date;
  @ApiProperty() processedAt!: Date;
}
