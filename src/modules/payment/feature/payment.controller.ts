import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PaymentService } from './payment.service';
import { TopupDto, TopupResponseDto } from '../dto/topup.dto';
import { PurchasePackageDto } from '../dto/purchase-package.dto';
import { ListTransactionsQueryDto } from '../dto/list-transactions-query.dto';
import { SimulateTopupDto } from '../dto/simulate-topup.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import {
  PaginatedTransactionsResponseDto,
  TransactionResponseDto,
} from '../dto/transaction-response.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Payment')
@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping PaymentModule',
    description:
      '{ status: "ok", module: "payment" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.paymentService.ping();
  }

  @ApiBearerAuth('access-token')
  @Get('packages')
  @ApiOperation({
    summary: 'Danh sách gói dịch vụ đang mở bán',
    description:
      'Dùng cho bước mời mua gói tháng khi đăng ký trên mobile và màn Ví & Gói. SV/GV chỉ thấy gói ' +
      'dành cho vai trò của mình (hoặc gói chung); Admin đổi giá/ẩn gói thì lần tải sau có ngay.',
  })
  @ApiOkResponse({
    description: 'Danh sách gói đang hoạt động.',
    type: [ServicePackageResponseDto],
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  listPackages(@CurrentUser() user: RequestUser) {
    return this.paymentService.listActivePackages(user.role);
  }

  @ApiBearerAuth('access-token')
  @Post('topup')
  @ApiOperation({
    summary: 'Tạo yêu cầu nạp tiền',
    description:
      'Sinh reference_code duy nhất, tạo giao dịch TOPUP (PENDING), và trả về mã VietQR ' +
      '(EMVCo/NAPAS) để client hiển thị cho user quét chuyển khoản. Ví được tạo tự động nếu ' +
      'đây là lần đầu user thao tác với ví.',
  })
  @ApiResponse({
    status: 201,
    description: 'Tạo yêu cầu nạp tiền thành công.',
    type: TopupResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Số tiền không hợp lệ (ngoài khoảng cho phép).',
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  topup(@CurrentUser() user: RequestUser, @Body() dto: TopupDto) {
    return this.paymentService.createTopupRequest(user.userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Post('packages/:packageId/purchase')
  @ApiOperation({
    summary: 'Mua gói tháng bằng số dư ví',
    description:
      'Trừ tiền trực tiếp từ ví (khóa dòng bằng SELECT ... FOR UPDATE trong 1 DB transaction) ' +
      'theo đúng giá gói dịch vụ, ghi nhận giao dịch PACKAGE_PURCHASE.',
  })
  @ApiParam({
    name: 'packageId',
    example: 1,
    description: 'ID gói dịch vụ (bảng service_packages).',
  })
  @ApiResponse({
    status: 201,
    description: 'Mua gói thành công.',
    type: TransactionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy gói dịch vụ (hoặc gói đã ngừng bán).',
  })
  @ApiResponse({
    status: 422,
    description: 'Số dư ví không đủ để mua gói (InsufficientBalanceException).',
  })
  purchasePackage(
    @CurrentUser() user: RequestUser,
    @Param() params: PurchasePackageDto,
  ) {
    return this.paymentService.purchasePackage(
      user.userId,
      params.packageId,
      user.role,
    );
  }

  @ApiBearerAuth('access-token')
  @Post('parking-fees/:transactionId/pay')
  @ApiOperation({
    summary: 'Thanh toÃ¡n khoáº£n ná»£ phÃ­ gá»­i xe báº±ng vÃ­',
    description:
      'DÃ¹ng cho mobile sau khi user Ä‘Ã£ náº¡p vÃ­. Chá»‰ thanh toÃ¡n giao dá»‹ch PARKING_FEE ' +
      'PENDING thuá»™c vÃ­ cá»§a chÃ­nh user Ä‘ang Ä‘Äƒng nháº­p.',
  })
  @ApiParam({
    name: 'transactionId',
    example: 123,
    description: 'ID giao dá»‹ch PARKING_FEE Ä‘ang PENDING.',
  })
  @ApiOkResponse({
    description: 'Thanh toÃ¡n khoáº£n ná»£ thÃ nh cÃ´ng.',
    type: TransactionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'ChÆ°a Ä‘Äƒng nháº­p / token khÃ´ng há»£p lá»‡.',
  })
  @ApiNotFoundResponse({
    description: 'KhÃ´ng tÃ¬m tháº¥y khoáº£n ná»£ phÃ­ gá»­i xe cá»§a user nÃ y.',
  })
  @ApiResponse({
    status: 422,
    description:
      'Giao dá»‹ch khÃ´ng pháº£i PARKING_FEE/PENDING hoáº·c sá»‘ dÆ° vÃ­ khÃ´ng Ä‘á»§.',
  })
  payParkingFeeDebt(
    @CurrentUser() user: RequestUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    return this.paymentService.payParkingFeeDebt(user.userId, transactionId);
  }

  @ApiBearerAuth('access-token')
  @Post('parking-fees/:transactionId/qr')
  @ApiOperation({
    summary: 'Sinh mã QR SePay để thanh toán nợ phí gửi xe',
    description:
      'Sinh mã VietQR động gắn với reference_code của giao dịch nợ phí gửi xe. ' +
      'User có thể quét mã trực tiếp trên app ngân hàng để thanh toán.',
  })
  @ApiParam({
    name: 'transactionId',
    example: 18,
    description: 'ID giao dịch PARKING_FEE đang PENDING.',
  })
  @ApiOkResponse({
    description: 'Sinh mã VietQR SePay thành công.',
    type: TopupResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy khoản nợ phí gửi xe của user này.',
  })
  generateParkingFeeDebtQr(
    @CurrentUser() user: RequestUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    return this.paymentService.generateParkingFeeDebtQr(
      user.userId,
      transactionId,
    );
  }

  @ApiBearerAuth('access-token')
  @Get('wallet')
  @ApiOperation({
    summary: 'Xem số dư ví hiện tại',
    description:
      'Tự tạo ví với số dư 0 nếu user chưa từng có ví (chưa từng nạp/trừ tiền).',
  })
  @ApiOkResponse({ description: 'Số dư ví.', type: WalletResponseDto })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  getWallet(@CurrentUser() user: RequestUser) {
    return this.paymentService.getWallet(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Get('transactions')
  @ApiOperation({
    summary: 'Lịch sử giao dịch',
    description:
      'Phân trang, sắp xếp theo thời gian tạo giảm dần (mới nhất trước).',
  })
  @ApiOkResponse({
    description: 'Danh sách giao dịch có phân trang.',
    type: PaginatedTransactionsResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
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

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get('admin/transactions')
  @ApiOperation({
    summary: 'Lịch sử tất cả giao dịch (Dành cho Admin/Guard)',
    description: 'Phân trang, sắp xếp theo thời gian tạo giảm dần.',
  })
  @ApiOkResponse({
    description: 'Danh sách toàn bộ giao dịch có phân trang.',
    type: PaginatedTransactionsResponseDto,
  })
  getAllTransactions(@Query() query: ListTransactionsQueryDto) {
    return this.paymentService.getAllTransactions(query.page, query.limit);
  }

  // Dev-only: giả lập webhook SePay để test nạp tiền mà không cần chuyển khoản ngân hàng
  // thật. PaymentService tự chặn bằng 403 nếu NODE_ENV=production.
  @ApiBearerAuth('access-token')
  @Post('dev/simulate-topup')
  @ApiOperation({
    summary: '[Dev-only] Giả lập webhook nạp tiền, không qua SePay thật',
    description:
      'Tái sử dụng đúng PaymentService.handleSepayWebhook (không phải logic giả lập riêng) ' +
      'để test luồng nạp tiền mà không cần chuyển khoản ngân hàng thật. Chỉ hoạt động khi ' +
      'NODE_ENV khác "production". Xem sepay-setup-guide.md.',
  })
  @ApiOkResponse({ description: 'Nạp tiền giả lập thành công.' })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiForbiddenResponse({ description: 'Bị chặn vì NODE_ENV=production.' })
  @ApiNotFoundResponse({
    description:
      'Không tìm thấy giao dịch PENDING khớp referenceCode cho user này.',
  })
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
