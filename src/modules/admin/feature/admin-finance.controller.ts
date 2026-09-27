import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminFinanceService } from './admin-finance.service';
import {
  AdminSessionDetailDto,
  AdminSessionDto,
  AdminTransactionDetailDto,
  AdminTransactionDto,
  ListSessionsQueryDto,
  ListTransactionsQueryDto,
  TransactionSummaryDto,
} from '../dto/admin-finance.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('Admin - Transactions & sessions')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminFinanceController {
  constructor(private readonly financeService: AdminFinanceService) {}

  @Get('transactions')
  @ApiOperation({
    summary: 'Toàn bộ giao dịch',
    description:
      'Lọc loại/trạng thái/phương thức/khoảng ngày (giờ VN), tìm theo mã tham chiếu, email, mã SePay. Kèm summary theo bộ lọc.',
  })
  @ApiOkResponse({ type: [AdminTransactionDto] })
  listTransactions(
    @Query() query: ListTransactionsQueryDto,
  ): Promise<
    Paginated<AdminTransactionDto> & { summary: TransactionSummaryDto }
  > {
    return this.financeService.listTransactions(query);
  }

  @Get('transactions/:id')
  @ApiOperation({
    summary: 'Chi tiết giao dịch',
    description: 'Kèm ví, số dư hiện tại và payload gốc SePay (nếu có).',
  })
  @ApiOkResponse({ type: AdminTransactionDetailDto })
  transactionDetail(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<AdminTransactionDetailDto> {
    return this.financeService.transactionDetail(id);
  }

  @Get('parking-sessions')
  @ApiOperation({
    summary: 'Lịch sử check-in/check-out',
    description:
      'Lọc khoảng ngày vào bãi, trạng thái, thành viên/vãng lai; tìm theo biển số (bỏ qua dấu), email, UID thẻ.',
  })
  @ApiOkResponse({ type: [AdminSessionDto] })
  listSessions(
    @Query() query: ListSessionsQueryDto,
  ): Promise<Paginated<AdminSessionDto>> {
    return this.financeService.listSessions(query);
  }

  @Get('parking-sessions/:id')
  @ApiOperation({
    summary: 'Chi tiết phiên gửi xe',
    description: 'Kèm ảnh chụp lúc vào/ra, gói áp dụng, xe đăng ký.',
  })
  @ApiOkResponse({ type: AdminSessionDetailDto })
  sessionDetail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminSessionDetailDto> {
    return this.financeService.sessionDetail(id);
  }
}
