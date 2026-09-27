import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { ParkingSessionResponseDto } from './create-parking-session.dto';
import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';

export class ManualCheckoutOverrideDto {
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
      'ra + báo WebSocket gate:exit-attempt. Không có (khách vãng lai gõ tay) thì giữ nguyên ' +
      'hành vi cũ: không ảnh, không publish, không broadcast.',
  })
  @IsOptional()
  @IsString()
  cardUid?: string;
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

  @ApiPropertyOptional({
    description: 'Data URL ảnh QR VietQR - chỉ có khi paymentMethod = SEPAY_PENDING.',
  })
  qrCode?: string;

  @ApiPropertyOptional({
    example: 'UP7K9QXZ2B',
    description:
      'Mã tham chiếu QR để đối soát với webhook SePay - chỉ có khi paymentMethod = SEPAY_PENDING.',
  })
  referenceCode?: string;
}
