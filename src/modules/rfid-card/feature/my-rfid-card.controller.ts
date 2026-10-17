import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MyRfidCardService } from './my-rfid-card.service';
import {
  MyRfidCardDto,
  MyRfidCardOverviewDto,
  MyRfidCardRequestDto,
  RegisterRfidCardDto,
  ReportLostRfidCardDto,
} from '../dto/my-rfid-card.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';

@ApiTags('RFID cards - Thẻ của tôi')
@ApiBearerAuth('access-token')
@Roles(UserRole.STUDENT, UserRole.LECTURER)
@Controller('rfid-cards/me')
export class MyRfidCardController {
  constructor(private readonly service: MyRfidCardService) {}

  @Get()
  @ApiOperation({
    summary: 'Tổng quan thẻ của tôi',
    description:
      'Thẻ đang có (chỉ 4 ký tự cuối UID), yêu cầu cấp thẻ đang xử lý + lịch sử gần đây, các đợt ' +
      'đăng ký đang/sắp mở kèm số suất còn lại, và có được đăng ký thẻ mới hay không.',
  })
  @ApiOkResponse({ type: MyRfidCardOverviewDto })
  overview(@CurrentUser() user: RequestUser): Promise<MyRfidCardOverviewDto> {
    return this.service.getOverview(user.userId);
  }

  @Post('cards/:cardId/lock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Khoá tạm thẻ',
    description:
      'Cổng vào/ra từ chối thẻ ngay lập tức cho tới khi mở khoá. Ghi lịch sử thẻ (LOCK) + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: MyRfidCardDto })
  @ApiNotFoundResponse({ description: 'Thẻ không thuộc tài khoản này.' })
  @ApiConflictResponse({ description: 'Thẻ đã khoá hoặc đã báo mất.' })
  lock(
    @CurrentUser() user: RequestUser,
    @Param('cardId', ParseUUIDPipe) cardId: string,
  ): Promise<MyRfidCardDto> {
    return this.service.lock(user.userId, cardId);
  }

  @Post('cards/:cardId/unlock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mở khoá thẻ',
    description:
      'Thẻ quẹt được ở cổng trở lại. Ghi lịch sử thẻ (UNLOCK) + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: MyRfidCardDto })
  @ApiNotFoundResponse({ description: 'Thẻ không thuộc tài khoản này.' })
  @ApiConflictResponse({ description: 'Thẻ không bị khoá hoặc đã báo mất.' })
  unlock(
    @CurrentUser() user: RequestUser,
    @Param('cardId', ParseUUIDPipe) cardId: string,
  ): Promise<MyRfidCardDto> {
    return this.service.unlock(user.userId, cardId);
  }

  @Post('cards/:cardId/report-lost')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Báo mất thẻ',
    description:
      'Vô hiệu thẻ vĩnh viễn (không mở lại được), sau đó được đăng ký thẻ thay thế ở đợt đang mở. ' +
      'Ghi lịch sử thẻ (REPORT_LOST) kèm ghi chú + nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: MyRfidCardDto })
  @ApiNotFoundResponse({ description: 'Thẻ không thuộc tài khoản này.' })
  @ApiConflictResponse({ description: 'Thẻ đã báo mất hoặc đã bị thu hồi.' })
  reportLost(
    @CurrentUser() user: RequestUser,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body() dto: ReportLostRfidCardDto,
  ): Promise<MyRfidCardDto> {
    return this.service.reportLost(user.userId, cardId, dto);
  }

  @Post('requests')
  @ApiOperation({
    summary: 'Đăng ký thẻ mới theo đợt',
    description:
      'Chỉ khi đợt đang mở và còn suất, tài khoản không còn thẻ hiệu lực và không có yêu cầu nào ' +
      'đang xử lý. Có thẻ đã báo mất thì yêu cầu là REPLACEMENT. Tạo yêu cầu PENDING + nhật ký hệ thống.',
  })
  @ApiCreatedResponse({ type: MyRfidCardRequestDto })
  @ApiBadRequestResponse({ description: 'Đợt chưa mở hoặc đã kết thúc.' })
  @ApiConflictResponse({
    description: 'Hết suất, còn thẻ hiệu lực, hoặc đã có yêu cầu đang xử lý.',
  })
  register(
    @CurrentUser() user: RequestUser,
    @Body() dto: RegisterRfidCardDto,
  ): Promise<MyRfidCardRequestDto> {
    return this.service.register(user.userId, dto);
  }

  @Delete('requests/:requestId')
  @ApiOperation({
    summary: 'Huỷ yêu cầu cấp thẻ',
    description:
      'Chỉ huỷ được khi còn chờ duyệt; suất được trả lại cho đợt. Ghi nhật ký hệ thống.',
  })
  @ApiOkResponse({ type: MyRfidCardRequestDto })
  @ApiNotFoundResponse({ description: 'Yêu cầu không thuộc tài khoản này.' })
  @ApiConflictResponse({ description: 'Yêu cầu đã được duyệt/xử lý.' })
  cancelRequest(
    @CurrentUser() user: RequestUser,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ): Promise<MyRfidCardRequestDto> {
    return this.service.cancelRequest(user.userId, requestId);
  }
}
