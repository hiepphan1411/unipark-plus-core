import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  DevCheckinDto,
  DevCheckoutDto,
  DevSetWalletDto,
} from '../dto/dev-parking-flow.dto';
import { DevParkingFlowService } from './dev-parking-flow.service';

@ApiTags('Dev / Test luồng gửi xe')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('dev/parking-flow')
export class DevParkingFlowController {
  constructor(private readonly service: DevParkingFlowService) {}

  @Get('users/:userId')
  @ApiOperation({
    summary: 'Trạng thái 1 tài khoản test',
    description:
      'Hồ sơ, ví, gói đang dùng + lịch sử mua gói, xe đã đăng ký, phiên đang gửi, 10 lượt gần ' +
      'nhất và sổ uy tín. Chỉ ADMIN, bị chặn khi NODE_ENV=production.',
  })
  @ApiOkResponse({ description: 'Trạng thái tài khoản.' })
  @ApiForbiddenResponse({
    description: 'Không phải ADMIN hoặc đang ở production.',
  })
  getOverview(@Param('userId', ParseIntPipe) userId: number) {
    this.service.assertDevEnvironment();
    return this.service.getOverview(userId);
  }

  @Put('users/:userId/wallet')
  @ApiOperation({
    summary: 'Đặt thẳng số dư ví (dev)',
    description:
      'Dựng tình huống đủ/thiếu tiền để test. KHÔNG tạo giao dịch - chỉ ghi log warn phía server.',
  })
  @ApiOkResponse({ description: 'Ví sau khi cập nhật.' })
  setWallet(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: DevSetWalletDto,
  ) {
    this.service.assertDevEnvironment();
    return this.service.setWallet(userId, dto.balance);
  }

  @Post('checkin')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Chạy thử luồng check-in',
    description:
      'Ảnh -> AI nhận diện -> khớp xe của tài khoản -> kiểm tra không có phiên đang mở -> mở ' +
      'phiên (giờ vào tuỳ chọn) -> gửi thông báo. Mỗi bước phát realtime qua WebSocket ' +
      '/ws/dev-flow (sự kiện dev-flow:event, lọc theo runId). Luôn trả 200: ok=false kèm ' +
      'bước lỗi khi luồng dừng giữa chừng.',
  })
  checkin(
    @CurrentUser() admin: RequestUser,
    @Body() dto: DevCheckinDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    this.service.assertDevEnvironment();
    return this.service.checkin(admin.userId, { ...dto, image });
  }

  @Post('checkout')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Chạy thử luồng check-out với giờ ra giả lập',
    description:
      'Tìm phiên đang gửi -> AI nhận diện ảnh ra -> khớp biển lúc vào -> VehicleCheckinService.' +
      'closeSession (phí lượt + phạt qua đêm, gói, trừ ví/ghi nợ, trừ điểm uy tín, thông báo). ' +
      'Trừ tiền/điểm THẬT trên tài khoản test. Luôn trả 200: ok=false khi luồng dừng.',
  })
  checkout(
    @CurrentUser() admin: RequestUser,
    @Body() dto: DevCheckoutDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    this.service.assertDevEnvironment();
    return this.service.checkout(admin.userId, { ...dto, image });
  }
}
