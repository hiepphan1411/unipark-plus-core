import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import { TopupDto, TopupResponseDto } from '../dto/topup.dto';
import { DevSimulateTransferDto } from '../dto/dev-simulate-transfer.dto';
import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { PaymentService } from './payment.service';

// ============================================================
// Trang "Test nạp tiền" của web (chỉ ADMIN, chặn production): tạo yêu cầu nạp + QR cho 1 tài
// khoản bất kỳ, giả lập SePay báo có. Realtime đi qua /ws/wallet (lệnh wallet:watch).
// ============================================================
@ApiTags('Dev / Test nạp tiền')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('dev/wallet-flow')
export class DevWalletFlowController {
  constructor(
    private readonly paymentService: PaymentService,
    private readonly configService: ConfigService,
  ) {}

  @Post('users/:userId/topup')
  @ApiOperation({
    summary: 'Tạo yêu cầu nạp tiền cho 1 tài khoản test',
    description:
      'Giống POST /payment/topup nhưng cho userId bất kỳ: tạo giao dịch TOPUP PENDING + mã ' +
      'VietQR thật (quét bằng app ngân hàng là SePay báo về như luồng thật).',
  })
  @ApiOkResponse({ type: TopupResponseDto })
  @ApiForbiddenResponse({
    description: 'Không phải ADMIN hoặc đang ở production.',
  })
  createTopup(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: TopupDto,
  ) {
    this.assertDev();
    return this.paymentService.createTopupRequest(userId, dto);
  }

  @Post('topups/:referenceCode/simulate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Giả lập SePay báo có cho 1 yêu cầu nạp',
    description:
      'Chạy qua đúng handleSepayWebhook. transferAmount khác số tiền yêu cầu = test lệch tiền ' +
      '(giao dịch giữ PENDING); gửi lại cùng sepayTransactionId = test chống trùng webhook.',
  })
  simulate(
    @Param('referenceCode') referenceCode: string,
    @Body() dto: DevSimulateTransferDto,
  ) {
    this.assertDev();
    return this.paymentService.devSimulateTransfer(referenceCode, dto);
  }

  @Get('topups/:referenceCode')
  @ApiOperation({
    summary: 'Trạng thái 1 yêu cầu nạp (dự phòng khi mất realtime)',
  })
  @ApiOkResponse({ type: TransactionResponseDto })
  getTopup(@Param('referenceCode') referenceCode: string) {
    this.assertDev();
    return this.paymentService.devGetTopup(referenceCode);
  }

  private assertDev(): void {
    if (this.configService.get<string>('NODE_ENV') === 'production') {
      throw new ForbiddenException('Chỉ dùng được ở môi trường dev');
    }
  }
}
