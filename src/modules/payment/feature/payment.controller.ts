import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PaymentService } from './payment.service';
import { TopupDto, TopupResponseDto } from '../dto/topup.dto';
import { PurchasePackageDto } from '../dto/purchase-package.dto';
import { ListTransactionsQueryDto } from '../dto/list-transactions-query.dto';
import { SimulateTopupDto } from '../dto/simulate-topup.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import { ActivePackageResponseDto } from '../dto/active-package-response.dto';
import { UpdateAutoRenewDto } from '../dto/update-auto-renew.dto';
import {
  CancelPackageDto,
  PackageCancellationQuoteDto,
  PackageCancellationResultDto,
} from '../dto/package-cancellation.dto';
import {
  PaginatedTransactionsResponseDto,
  TransactionResponseDto,
} from '../dto/transaction-response.dto';
import {
  PackageRefundEligibilityResponseDto,
  PackageRefundRequestResponseDto,
  RequestPackageRefundDto,
} from '../dto/package-refund.dto';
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
  @Get('packages/me')
  @ApiOperation({
    summary: 'Gói tháng đang dùng của tôi',
    description:
      'Gói còn hiệu lực có hạn xa nhất (được miễn phí gửi xe tới expiresAt) kèm số ngày còn lại. ' +
      'Trả data = null khi user không còn gói nào - dùng cho thẻ "Gói đang dùng" ở màn Ví và ' +
      'nhắc gia hạn ở trang chủ mobile.',
  })
  @ApiOkResponse({
    description: 'Gói đang dùng, hoặc null nếu không có.',
    type: ActivePackageResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  getMyActivePackage(@CurrentUser() user: RequestUser) {
    return this.paymentService.getActivePackage(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Patch('packages/me/auto-renew')
  @ApiOperation({
    summary: 'Bật/tắt tự gia hạn gói tháng',
    description:
      'Áp dụng cho mọi gói còn hạn của user. Bật thì khi gói hết hạn, hệ thống tự trừ ví mua lại ' +
      'đúng gói đó (ví không đủ thì gửi thông báo, không ghi nợ). Gói mua sau này giữ nguyên lựa chọn.',
  })
  @ApiOkResponse({
    description: 'Gói đang dùng sau khi cập nhật.',
    type: ActivePackageResponseDto,
  })
  @ApiNotFoundResponse({ description: 'Không có gói nào đang hiệu lực.' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  setAutoRenew(
    @CurrentUser() user: RequestUser,
    @Body() dto: UpdateAutoRenewDto,
  ) {
    return this.paymentService.setAutoRenew(user.userId, dto.autoRenew);
  }

  @ApiBearerAuth('access-token')
  @Get('packages/me/cancellation')
  @ApiOperation({
    summary: 'Xem trước số tiền hoàn khi hủy gói tháng',
    description:
      'Liệt kê các lần mua sẽ bị hủy (gói đang dùng và gói mua nối tiếp) cùng số tiền hoàn từng ' +
      'lần theo chính sách: hoàn 100% nếu gói chưa bắt đầu, hoặc hủy trong 24 giờ kể từ lúc mua ' +
      'và chưa gửi xe lượt nào; còn lại hoàn theo số ngày tròn chưa dùng trừ 20% phí hủy (làm tròn ' +
      'xuống đến đồng); còn dưới 1 ngày thì không hoàn. Tính trên số tiền thực trả lúc mua. Chỉ ' +
      'đọc, không thay đổi dữ liệu.',
  })
  @ApiOkResponse({
    description: 'Bảng tính hoàn tiền - gửi lại totalRefund khi xác nhận hủy.',
    type: PackageCancellationQuoteDto,
  })
  @ApiNotFoundResponse({
    description: 'Không có gói nào đang hiệu lực để hủy.',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  getPackageCancellationQuote(@CurrentUser() user: RequestUser) {
    return this.paymentService.getPackageCancellationQuote(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Post('packages/me/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Hủy gói tháng và hoàn tiền về ví',
    description:
      'Hủy mọi gói đang dùng và gói mua nối tiếp, hoàn tiền về ví trong một DB transaction có ' +
      'khoá dòng ví: tính lại số hoàn, so với expectedRefund người dùng đã xem (lệch thì 409, ' +
      'không đổi gì), cộng ví, ghi giao dịch REFUND, tắt tự gia hạn. Gói hết hiệu lực ngay - các ' +
      'lượt gửi xe sau đó tính phí theo lượt. Tác dụng phụ: phát wallet:update qua WebSocket và ' +
      'gửi thông báo PACKAGE_CANCELLED (in-app + push).',
  })
  @ApiOkResponse({
    description: 'Đã hủy và hoàn tiền.',
    type: PackageCancellationResultDto,
  })
  @ApiNotFoundResponse({
    description: 'Không có gói nào đang hiệu lực để hủy.',
  })
  @ApiConflictResponse({
    description:
      'Số tiền hoàn đã thay đổi so với lúc xem (vd vừa qua mốc 24 giờ, vừa gửi xe).',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Gói còn dưới 1 ngày nên không có tiền để hoàn - không cho hủy.',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  cancelPackage(
    @CurrentUser() user: RequestUser,
    @Body() dto: CancelPackageDto,
  ) {
    return this.paymentService.cancelActivePackages(
      user.userId,
      dto.expectedRefund,
    );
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
    summary: 'Thanh toán khoản nợ phí gửi xe bằng ví',
    description:
      'Dùng cho mobile sau khi user đã nạp ví. Chỉ thanh toán giao dịch PARKING_FEE ' +
      'PENDING thuộc ví của chính user đang đăng nhập.',
  })
  @ApiParam({
    name: 'transactionId',
    example: 123,
    description: 'ID giao dịch PARKING_FEE đang PENDING.',
  })
  @ApiOkResponse({
    description: 'Thanh toán khoản nợ thành công.',
    type: TransactionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy khoản nợ phí gửi xe của user này.',
  })
  @ApiResponse({
    status: 422,
    description:
      'Giao dịch không phải PARKING_FEE/PENDING hoặc số dư ví không đủ.',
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

  // ============================================================
  // Hoàn tiền gói dịch vụ
  // ============================================================

  @ApiBearerAuth('access-token')
  @Get('packages/:userPackageId/refund-eligibility')
  @ApiOperation({
    summary: 'Kiểm tra điều kiện hoàn tiền một gói đã mua',
    description:
      'Gói phải là gói MỚI NHẤT đã mua, chưa bị hoàn, còn trong khung ' +
      'giờ cho phép (PACKAGE_REFUND_WINDOW_HOURS), và nếu đã dùng thì phải bật ' +
      'PACKAGE_REFUND_ALLOW_IF_USED mới cho hoàn. Gọi trước khi hiện nút "Yêu cầu hoàn tiền".',
  })
  @ApiParam({
    name: 'userPackageId',
    example: 10,
    description: 'ID bản ghi user_packages.',
  })
  @ApiOkResponse({
    description: 'Kết quả kiểm tra điều kiện.',
    type: PackageRefundEligibilityResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy gói này của user đang đăng nhập.',
  })
  checkPackageRefundEligibility(
    @CurrentUser() user: RequestUser,
    @Param('userPackageId', ParseIntPipe) userPackageId: number,
  ) {
    return this.paymentService.checkPackageRefundEligibility(
      user.userId,
      userPackageId,
    );
  }

  @ApiBearerAuth('access-token')
  @Post('packages/:userPackageId/refund-request')
  @ApiOperation({
    summary: 'Gửi yêu cầu hoàn tiền gói đã mua',
    description:
      'Chỉ hoàn vào ví UniPark+ của chính người mua, xử lý ngay trong một transaction: ' +
      'cộng ví, ghi giao dịch REFUND và vô hiệu gói. Không tạo QR hoặc chuyển tiền ngân hàng.',
  })
  @ApiParam({
    name: 'userPackageId',
    example: 10,
    description: 'ID bản ghi user_packages.',
  })
  @ApiResponse({
    status: 201,
    description: 'Tạo/xử lý yêu cầu hoàn tiền thành công.',
    type: PackageRefundRequestResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy gói của người dùng hoặc ví tương ứng.',
  })
  @ApiResponse({ status: 400, description: 'refundMethod phải là WALLET.' })
  @ApiResponse({
    status: 422,
    description:
      'Gói không đủ điều kiện hoàn tiền (hết hạn/đã dùng/không phải gói mới nhất...).',
  })
  requestPackageRefund(
    @CurrentUser() user: RequestUser,
    @Param('userPackageId', ParseIntPipe) userPackageId: number,
    @Body() dto: RequestPackageRefundDto,
  ) {
    return this.paymentService.requestPackageRefund(
      user.userId,
      userPackageId,
      dto,
    );
  }

  @ApiBearerAuth('access-token')
  @Get('refund-requests/mine')
  @ApiOperation({
    summary: 'Lịch sử yêu cầu hoàn tiền gói của tôi',
    description: 'Lịch sử các lần hoàn vào ví thành công (COMPLETED).',
  })
  @ApiOkResponse({
    description: 'Danh sách yêu cầu hoàn tiền.',
    type: [PackageRefundRequestResponseDto],
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  listMyRefundRequests(@CurrentUser() user: RequestUser) {
    return this.paymentService.listMyRefundRequests(user.userId);
  }
}
