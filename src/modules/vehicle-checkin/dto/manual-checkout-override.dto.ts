import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { ParkingSessionResponseDto } from './create-parking-session.dto';
import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';
import { GateOverrideContextDto } from './gate-audit.dto';

export class ManualCheckoutOverrideDto extends GateOverrideContextDto {
  @ApiProperty({
    example: '51H-123.45',
    description:
      'Biển số nhân viên nhập tay sau khi tự xác nhận qua camera, dùng để tìm phiên gửi xe đang mở.',
  })
  @IsString()
  plate!: string;

  @ApiPropertyOptional({
    example: 'RFID_STD_102',
    description:
      'UID thẻ RFID nếu submit này đi kèm 1 lượt quẹt thẻ lúc ra (màn hình gộp checkin/' +
      'checkout) - có giá trị thì mới gắn exitImage đã cache + publish lệnh mở barrier cổng ' +
      'ra kèm cardUid + báo WebSocket gate:exit-attempt. Không có cardUid thì vẫn đi qua ' +
      'luồng thanh toán/đóng phiên thường; nếu closeNow=true backend vẫn gửi lệnh mở barrier.',
  })
  @IsOptional()
  @IsString()
  cardUid?: string;

  @ApiPropertyOptional({
    example: '5dc9657a-5dc9-4f8f-a477-f123f8d7b3f9',
    description:
      'ID anh scan tu nut emergency cong ra. Khi co gia tri, backend lay anh da cache tu luot ' +
      'emergency scan de luu vao exitImage luc xac nhan checkout.',
  })
  @IsOptional()
  @IsString()
  exitScanId?: string;
}

export class CheckoutChargeDto {
  @ApiProperty({ example: 3000 })
  baseFee!: number;

  @ApiProperty({ example: 15000 })
  overnightPenalty!: number;

  @ApiProperty({ example: true })
  isOvernight!: boolean;

  @ApiProperty({ example: 18000 })
  total!: number;
}

export class ManualCheckoutOverrideResponseDto extends ParkingSessionResponseDto {
  @ApiProperty({
    enum: CheckoutPaymentMethod,
    example: CheckoutPaymentMethod.WALLET_DEDUCTED,
    description:
      'ACTIVE_PACKAGE: đang có gói còn hiệu lực nên miễn phí. WALLET_DEDUCTED: đã trừ ví ' +
      'UniPark+ theo phí tính được. WALLET_DEBT: khách đã đăng ký nhưng ví không đủ - đã ghi ' +
      'nợ, xe vẫn được rời bãi. SEPAY_PENDING: khách vãng lai - đã sinh QR SePay (xem qrCode/ ' +
      'referenceCode), phiên CHƯA đóng cho đến khi webhook xác nhận đủ tiền.',
  })
  paymentMethod!: CheckoutPaymentMethod;

  @ApiProperty({
    type: CheckoutChargeDto,
    description:
      'Breakdown phi goc tu PricingService truoc khi ap dung goi/vi/QR.',
  })
  charge!: CheckoutChargeDto;

  @ApiPropertyOptional({
    description:
      'Data URL ảnh QR VietQR - chỉ có khi paymentMethod = SEPAY_PENDING.',
  })
  qrCode?: string;

  @ApiPropertyOptional({
    example: 'UP7K9QXZ2B',
    description:
      'Mã tham chiếu QR để đối soát với webhook SePay - chỉ có khi paymentMethod = SEPAY_PENDING.',
  })
  referenceCode?: string;
}
