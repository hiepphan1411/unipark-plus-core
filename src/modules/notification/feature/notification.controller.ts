import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { NotificationService } from './notification.service';
import { BroadcastNotificationDto } from '../dto/broadcast-notification.dto';
import { SendNotificationDto } from '../dto/send-notification.dto';
import { ListNotificationsQueryDto } from '../dto/list-notifications-query.dto';
import { NotificationListResponseDto } from '../dto/notification-list-response.dto';
import { RegisterFcmTokenDto } from '../dto/register-fcm-token.dto';
import { RemoveFcmTokenDto } from '../dto/remove-fcm-token.dto';
import { NotificationType } from '../util/notification.constants';
import { UserRole } from '../../auth/util/auth.constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';

/** Schema Swagger cho các endpoint chỉ trả trạng thái, không có dữ liệu nghiệp vụ kèm theo. */
const STATUS_OK_SCHEMA = {
  type: 'object',
  properties: { status: { type: 'string', example: 'ok' } },
} as const;

const MARK_READ_SCHEMA = {
  type: 'object',
  properties: {
    updatedCount: { type: 'number', example: 1 },
    unreadCount: { type: 'number', example: 2 },
  },
} as const;

@ApiTags('Notification')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping NotificationModule',
    description:
      'Xác nhận routing của module hoạt động: { status: "ok", module: "notification" }.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.notificationService.ping();
  }

  @ApiBearerAuth('access-token')
  @Post('fcm-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đăng ký FCM token của thiết bị',
    description:
      'Client gọi ngay sau khi đăng nhập và nhận được registration token từ Firebase SDK. ' +
      'Gọi lại với cùng token chỉ cập nhật lastUsedAt (không tạo dòng trùng); token đang thuộc ' +
      'tài khoản khác trên cùng thiết bị sẽ được chuyển sang tài khoản đang đăng nhập, nên máy ' +
      'đó không còn nhận push của tài khoản cũ.',
  })
  @ApiOkResponse({ description: 'Đã đăng ký token.', schema: STATUS_OK_SCHEMA })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  async registerFcmToken(
    @CurrentUser() user: RequestUser,
    @Body() dto: RegisterFcmTokenDto,
  ): Promise<{ status: string }> {
    await this.notificationService.registerToken(user.userId, dto);
    return { status: 'ok' };
  }

  @ApiBearerAuth('access-token')
  @Delete('fcm-token')
  @ApiOperation({
    summary: 'Hủy đăng ký FCM token',
    description:
      'Xóa token khỏi danh sách thiết bị nhận push - dùng khi đăng xuất hoặc người dùng tắt ' +
      'thông báo cho riêng thiết bị này. Chỉ xóa được token thuộc chính tài khoản đang đăng nhập. ' +
      'Luồng POST /auth/logout đã tự gọi bước này khi client gửi kèm fcmToken.',
  })
  @ApiOkResponse({
    description:
      'Đã xử lý. `removed=false` nghĩa là token không tồn tại hoặc không thuộc user.',
    schema: {
      type: 'object',
      properties: { removed: { type: 'boolean', example: true } },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  async removeFcmToken(
    @CurrentUser() user: RequestUser,
    @Body() dto: RemoveFcmTokenDto,
  ): Promise<{ removed: boolean }> {
    const removed = await this.notificationService.removeToken(
      user.userId,
      dto.fcmToken,
    );
    return { removed };
  }

  @ApiBearerAuth('access-token')
  @Get()
  @ApiOperation({
    summary: 'Danh sách thông báo in-app',
    description:
      'Thông báo của chính user đang đăng nhập, mới nhất trước, có phân trang. Trả kèm ' +
      'unreadCount để client hiển thị badge đỏ mà không cần gọi thêm endpoint.',
  })
  @ApiOkResponse({
    description: 'Danh sách thông báo kèm tổng số chưa đọc.',
    type: NotificationListResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  listMyNotifications(
    @CurrentUser() user: RequestUser,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<NotificationListResponseDto> {
    return this.notificationService.listForUser(user.userId, query);
  }

  @ApiBearerAuth('access-token')
  @Patch('read-all')
  @ApiOperation({
    summary: 'Đánh dấu tất cả thông báo đã đọc',
    description:
      'Nút "Đọc tất cả" trong app: mọi thông báo chưa đọc của user hiện tại chuyển thành đã đọc, ' +
      'unreadCount trả về luôn bằng 0.',
  })
  @ApiOkResponse({
    description: 'Số thông báo vừa được đánh dấu và badge mới.',
    schema: MARK_READ_SCHEMA,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  markAllAsRead(@CurrentUser() user: RequestUser) {
    return this.notificationService.markAllAsRead(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Patch(':id/read')
  @ApiOperation({
    summary: 'Đánh dấu 1 thông báo đã đọc',
    description:
      'Chỉ đánh dấu được thông báo thuộc chính user đang đăng nhập. Thông báo của user khác ' +
      'trả 404 (không dùng 403 để không hé lộ rằng id đó có tồn tại).',
  })
  @ApiParam({ name: 'id', description: 'ID thông báo (uuid).' })
  @ApiOkResponse({
    description: 'Đã đánh dấu, kèm badge mới.',
    schema: MARK_READ_SCHEMA,
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description:
      'Không tìm thấy thông báo, hoặc thông báo không thuộc user hiện tại.',
  })
  markAsRead(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationService.markAsRead(user.userId, id);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN)
  @Post('broadcast')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Gửi thông báo hệ thống (Admin)',
    description:
      'Gửi cho toàn bộ user thuộc targetRole, bỏ trống targetRole thì gửi cho mọi user đang ' +
      'hoạt động (bỏ qua tài khoản bị khóa hoặc đã xóa). Mỗi người nhận đều được lưu thông báo ' +
      'in-app, đẩy push FCM và phát WebSocket.',
  })
  @ApiOkResponse({
    description: 'Số người nhận thông báo.',
    schema: {
      type: 'object',
      properties: { recipientCount: { type: 'number', example: 128 } },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiForbiddenResponse({
    description: 'Chỉ Admin được gửi thông báo hệ thống.',
  })
  async broadcast(
    @Body() dto: BroadcastNotificationDto,
  ): Promise<{ recipientCount: number }> {
    const recipientCount = await this.notificationService.broadcast(dto);
    return { recipientCount };
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN)
  @Post('send')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Gửi thông báo cho danh sách user cụ thể (Admin)',
    description: 'Gửi thông báo tới các user được chỉ định.',
  })
  @ApiOkResponse({ description: 'Đã gửi thành công', schema: STATUS_OK_SCHEMA })
  async sendToUsers(@Body() dto: SendNotificationDto): Promise<{ status: string }> {
    await Promise.all(
      dto.userIds.map((userId) =>
        this.notificationService.send({
          userId,
          title: dto.title,
          body: dto.body,
          type: dto.type ?? NotificationType.SYSTEM_ANNOUNCEMENT,
        }),
      ),
    );
    return { status: 'ok' };
  }
}
