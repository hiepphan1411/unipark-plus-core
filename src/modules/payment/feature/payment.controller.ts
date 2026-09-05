import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { TopupDto } from '../dto/topup.dto';
import { PurchasePackageDto } from '../dto/purchase-package.dto';
import { ListTransactionsQueryDto } from '../dto/list-transactions-query.dto';
import { SimulateTopupDto } from '../dto/simulate-topup.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.paymentService.ping();
  }

  @Post('topup')
  topup(@CurrentUser() user: RequestUser, @Body() dto: TopupDto) {
    return this.paymentService.createTopupRequest(user.userId, dto);
  }

  @Post('packages/:packageId/purchase')
  purchasePackage(
    @CurrentUser() user: RequestUser,
    @Param() params: PurchasePackageDto,
  ) {
    return this.paymentService.purchasePackage(user.userId, params.packageId);
  }

  @Get('wallet')
  getWallet(@CurrentUser() user: RequestUser) {
    return this.paymentService.getWallet(user.userId);
  }

  @Get('transactions')
  getTransactions(
    @CurrentUser() user: RequestUser,
    @Query() query: ListTransactionsQueryDto,
  ) {
    return this.paymentService.getTransactionHistory(
      user.userId,
      query.page,
      query.limit,
    );
  }

  // Dev-only: giả lập webhook SePay để test nạp tiền mà không cần chuyển khoản ngân hàng
  // thật. PaymentService tự chặn bằng 403 nếu NODE_ENV=production.
  @Post('dev/simulate-topup')
  simulateTopup(
    @CurrentUser() user: RequestUser,
    @Body() dto: SimulateTopupDto,
  ) {
    return this.paymentService.simulateTopupWebhook(
      user.userId,
      dto.referenceCode,
    );
  }
}
