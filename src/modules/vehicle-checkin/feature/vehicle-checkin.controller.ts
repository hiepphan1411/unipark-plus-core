import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { VehicleCheckinService } from './vehicle-checkin.service';
import {
  CreateParkingSessionDto,
  ParkingSessionResponseDto,
} from '../dto/create-parking-session.dto';
import {
  RegisterMyVehicleDto,
  VehicleResponseDto,
} from '../dto/my-vehicle.dto';
import {
  CardCheckinDto,
  CardCheckinResponseDto,
} from '../dto/card-checkin.dto';
import { ManualCheckinOverrideDto } from '../dto/manual-checkin-override.dto';
import {
  ManualCheckoutOverrideDto,
  ManualCheckoutOverrideResponseDto,
} from '../dto/manual-checkout-override.dto';
import {
  AssignRfidCardDto,
  RfidCardAssignResponseDto,
} from '../dto/assign-rfid-card.dto';
import { RfidCardLookupResponseDto } from '../dto/rfid-card-lookup.dto';
import { GateResponseDto } from '../dto/gate-response.dto';
import { PlateRecognitionResponseDto } from '../dto/plate-recognition.dto';
import { GateConfigResponseDto } from '../dto/gate-config-response.dto';
import { ParkingSlotStatusDto } from '../dto/parking-slot.dto';
import { ParkingSlotService } from './parking-slot.service';
import { PhoneTapService } from './phone-tap.service';
import {
  PhoneTapArmResponseDto,
  PhoneTapStatusDto,
} from '../dto/phone-tap.dto';
import { VehicleOwnerLookupResponseDto } from '../dto/vehicle-owner-lookup.dto';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import { toGateOperator } from '../util/gate-audit.mapper';

@ApiTags('Vehicle & Checkin')
@Controller('vehicle-checkin')
export class VehicleCheckinController {
  constructor(
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly parkingSlotService: ParkingSlotService,
    private readonly phoneTapService: PhoneTapService,
  ) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping VehicleCheckinModule',
    description:
      '{ status: "ok", module: "vehicle-checkin" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.vehicleCheckinService.ping();
  }

  // #region Xe của tôi (app)
  @ApiBearerAuth('access-token')
  @Get('vehicles')
  @ApiOperation({
    summary: 'Danh sách xe của tôi',
    description:
      'Trả về các phương tiện đã khai báo của người đang đăng nhập, xe mặc định xếp đầu.',
  })
  @ApiOkResponse({ description: 'Danh sách xe.', type: [VehicleResponseDto] })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  listMyVehicles(@CurrentUser() user: RequestUser) {
    return this.vehicleCheckinService.listMyVehicles(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Post('vehicles')
  @ApiOperation({
    summary: 'Khai báo phương tiện của tôi',
    description:
      'Gắn biển số vào tài khoản đang đăng nhập. Xe đầu tiên tự động là xe mặc định. Nếu ' +
      'biển số đã có sẵn trong hệ thống nhưng chưa có chủ (do cổng tự tạo khi camera bắt ' +
      'được biển lạ) thì bản ghi đó được gắn chủ, giữ nguyên lịch sử ra vào.',
  })
  @ApiResponse({
    status: 201,
    description: 'Khai báo thành công.',
    type: VehicleResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Biển số đã thuộc về tài khoản khác.',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  registerMyVehicle(
    @CurrentUser() user: RequestUser,
    @Body() dto: RegisterMyVehicleDto,
  ) {
    return this.vehicleCheckinService.registerMyVehicle(user.userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Post('vehicles/recognize-plate')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary: 'Nhận diện biển số từ ảnh (đăng ký xe qua AI)',
    description:
      'Khách hàng chụp/chọn ảnh biển số xe của mình; server gọi AI service, tự động thử lại ' +
      'tối đa PLATE_RECOGNITION_MAX_RETRIES lần nếu độ tin cậy chưa đạt ngưỡng. Chỉ trả biển ' +
      'số gợi ý để khách hàng xem/sửa và xác nhận - CHƯA lưu vehicle, bước lưu dùng lại ' +
      'POST /vehicle-checkin/vehicles.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        image: {
          type: 'string',
          format: 'binary',
          description: 'Ảnh biển số xe.',
        },
      },
      required: ['image'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Nhận diện thành công.',
    type: PlateRecognitionResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Thiếu ảnh (field "image").' })
  @ApiResponse({
    status: 422,
    description: 'Không nhận diện đủ tin cậy sau khi đã thử lại.',
  })
  @ApiResponse({ status: 503, description: 'Không gọi được AI service.' })
  recognizeVehiclePlate(@UploadedFile() image: Express.Multer.File) {
    return this.vehicleCheckinService.recognizeVehiclePlate(image);
  }

  @ApiBearerAuth('access-token')
  @Patch('vehicles/:vehicleId/default')
  @ApiOperation({
    summary: 'Đặt xe mặc định',
    description: 'Chỉ 1 xe được là mặc định - các xe còn lại tự động bị bỏ cờ.',
  })
  @ApiParam({ name: 'vehicleId', example: 12 })
  @ApiOkResponse({
    description: 'Đã đặt xe mặc định.',
    type: VehicleResponseDto,
  })
  @ApiNotFoundResponse({ description: 'Xe không thuộc về tài khoản này.' })
  setDefaultVehicle(
    @CurrentUser() user: RequestUser,
    @Param('vehicleId', ParseIntPipe) vehicleId: number,
  ) {
    return this.vehicleCheckinService.setDefaultVehicle(user.userId, vehicleId);
  }

  @ApiBearerAuth('access-token')
  @Delete('vehicles/:vehicleId')
  @ApiOperation({
    summary: 'Gỡ xe khỏi tài khoản',
    description:
      'Xoá mềm (is_delete=true) để các phiên gửi xe đã ghi nhận vẫn tham chiếu được tới xe. ' +
      'Nếu xe bị gỡ là xe mặc định thì xe khai báo gần nhất được nâng lên làm mặc định.',
  })
  @ApiParam({ name: 'vehicleId', example: 12 })
  @ApiOkResponse({ description: 'Đã gỡ xe.' })
  @ApiNotFoundResponse({ description: 'Xe không thuộc về tài khoản này.' })
  async removeMyVehicle(
    @CurrentUser() user: RequestUser,
    @Param('vehicleId', ParseIntPipe) vehicleId: number,
  ) {
    await this.vehicleCheckinService.removeMyVehicle(user.userId, vehicleId);
    return { status: 'ok' };
  }
  // #endregion

  // #region Phiên của tôi (app)
  @ApiBearerAuth('access-token')
  @Get('sessions/current')
  @ApiOperation({
    summary: 'Lấy phiên đỗ xe hiện tại của tôi',
    description:
      'Trả về phiên gửi xe đang active (chưa check-out) của tài khoản đăng nhập.',
  })
  @ApiOkResponse({
    description: 'Phiên gửi xe hiện tại.',
    type: ParkingSessionResponseDto,
  })
  @ApiNotFoundResponse({ description: 'Không có xe nào đang gửi.' })
  async getMyCurrentSession(@CurrentUser() user: RequestUser) {
    const session = await this.vehicleCheckinService.getMyCurrentSession(
      user.userId,
    );
    if (!session) {
      throw new NotFoundException('Không có phiên gửi xe nào đang diễn ra');
    }
    return session;
  }

  @ApiBearerAuth('access-token')
  @Get('sessions/my-history')
  @ApiOperation({
    summary: 'Lịch sử đỗ xe của tôi',
    description: 'Danh sách các lần gửi xe đã check-out, có phân trang.',
  })
  @ApiOkResponse({ description: 'Danh sách lịch sử gửi xe.' })
  getMySessionHistory(
    @CurrentUser() user: RequestUser,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
  ) {
    return this.vehicleCheckinService.getMySessionHistory(
      user.userId,
      parseInt(page, 10),
      parseInt(limit, 10),
    );
  }
  // #endregion

  // #region Check-in khách vãng lai (biển số)
  // Từng để @Public cho bản thử nghiệm: ai cũng tạo được phiên giả cho thẻ người khác
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Post('sessions')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary:
      'Check-in khách vãng lai (nhận diện biển số bằng AI, không cần thẻ/tài khoản)',
    description:
      'Luồng check-in cho khách KHÔNG có tài khoản/thẻ RFID (xe vãng lai) - gọi bởi thiết bị ' +
      'camera cổng vào khi phát hiện xe chưa quẹt thẻ. Nhận ảnh xe, gọi AI service nhận diện ' +
      'biển số; nếu độ tin cậy >= 0.8 thì tạo (hoặc tái sử dụng) Vehicle và tạo ParkingSession ' +
      'với userId=null, trạng thái CHECKED_IN. Cũng dùng được như phương án dự phòng khi luồng ' +
      'quẹt thẻ RFID + đối chiếu biển số thất bại.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        image: {
          type: 'string',
          format: 'binary',
          description: 'Ảnh chụp xe từ camera cổng vào.',
        },
        userId: {
          type: 'integer',
          example: 1,
          description: 'ID chủ xe (tùy chọn).',
        },
      },
      required: ['image'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Tạo phiên check-in thành công.',
    type: ParkingSessionResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Thiếu ảnh xe (field "image").' })
  @ApiResponse({
    status: 422,
    description: 'Không nhận diện được biển số với độ tin cậy đủ cao (>= 0.8).',
  })
  createSession(
    @Body() dto: CreateParkingSessionDto,
    @UploadedFile() image: Express.Multer.File,
  ) {
    return this.vehicleCheckinService.createParkingSession(dto, image);
  }
  // #endregion

  // #region Check-in bằng thẻ
  // Từng để @Public cho bản thử nghiệm: ai cũng tạo được phiên giả cho thẻ người khác
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Post('checkin')
  @UseInterceptors(FileInterceptor('image'))
  @ApiOperation({
    summary: 'Check-in bằng thẻ RFID + ảnh xe (đối chiếu biển số đã đăng ký)',
    description:
      'Gọi bởi thiết bị cổng vào khi quẹt thẻ RFID (ảnh hiện upload thủ công cho đến khi nối ' +
      'được CAM). Tra cứu chủ thẻ và các xe đã đăng ký, gọi AI service nhận diện biển số, đối ' +
      'chiếu với các xe đã đăng ký; nếu khớp thì tạo ParkingSession và publish MQTT lệnh mở barrier.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        cardUid: {
          type: 'string',
          example: 'A1B2C3D4',
          description: 'UID thẻ RFID quẹt tại cổng vào.',
        },
        image: {
          type: 'string',
          format: 'binary',
          description:
            'Ảnh chụp xe từ camera cổng vào (upload thủ công tạm thời).',
        },
      },
      required: ['cardUid', 'image'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Biển số khớp - đã tạo phiên check-in và gửi lệnh mở barrier.',
    type: CardCheckinResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Thiếu ảnh xe (field "image").' })
  @ApiResponse({
    status: 403,
    description: 'Biển số không khớp phương tiện đã đăng ký.',
  })
  @ApiResponse({
    status: 404,
    description: 'Thẻ RFID không tồn tại hoặc đã bị vô hiệu hoá.',
  })
  @ApiResponse({
    status: 422,
    description:
      'Chủ thẻ chưa đăng ký phương tiện nào, hoặc không nhận diện được biển số với độ tin cậy đủ cao.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Tài khoản chủ thẻ đang có xe khác chưa ra khỏi bãi - phải check-out xe đó trước.',
  })
  checkinByCard(
    @Body() dto: CardCheckinDto,
    @UploadedFile() image: Express.Multer.File,
  ) {
    return this.vehicleCheckinService.checkinByCard(dto, image);
  }
  // #endregion

  // #region Check-in / check-out tay (bảo vệ)
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Post('checkin/manual-override')
  @ApiOperation({
    summary:
      'Check-in thủ công / nút "Khẩn cấp" (bảo vệ xác nhận biển số bằng mắt)',
    description:
      'Dùng khi khách quẹt thẻ quá 3 lần mà AI không nhận diện được biển số (màn "Giám sát ' +
      'cổng" tự cảnh báo khi đủ 3 lần) hoặc khi bảo vệ đã bấm nút khẩn cấp vật lý tại cổng. ' +
      'Bảo vệ quan sát camera, tự xác nhận biển số rồi gọi endpoint này: tạo phiên check-in ' +
      'với biển số nhập tay, ảnh lấy từ ảnh cuối camera đã chụp được, và LUÔN publish MQTT mở ' +
      'barrier (khác nút vật lý, gọi endpoint này qua web không có mạch nào tự mở barrier). ' +
      'Không gửi cardUid thì chỉ cần biển số: xe đã đăng ký gắn phiên cho chủ xe, chưa đăng ký ' +
      'ghi nhận là khách vãng lai. Từng bước được phát lên WebSocket /ws/gate-monitor ' +
      '(gate:flow-event). Bắt buộc `reason` (OTHER thì kèm `note`); trước khi mở phiên ghi một ' +
      'dòng vào nhật ký can thiệp cổng (bảo vệ, lý do, IP, nối chuỗi băm) - ghi hỏng thì 503, ' +
      'chưa mở phiên.',
  })
  @ApiResponse({
    status: 201,
    description: 'Đã ghi nhận phiên check-in với biển số nhập tay.',
    type: CardCheckinResponseDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Biển số nhập tay không khớp phương tiện đã đăng ký.',
  })
  @ApiResponse({
    status: 404,
    description: 'Thẻ RFID không tồn tại hoặc đã bị vô hiệu hoá.',
  })
  @ApiResponse({
    status: 422,
    description: 'Chủ thẻ chưa đăng ký phương tiện nào.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Tài khoản chủ thẻ đang có xe khác chưa ra khỏi bãi - phải check-out xe đó trước.',
  })
  manualCheckinOverride(
    @Body() dto: ManualCheckinOverrideDto,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ) {
    return this.vehicleCheckinService.manualCheckinOverride(
      dto,
      toGateOperator(user, ip, forwardedFor),
    );
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Post('checkout/manual-override')
  @ApiOperation({
    summary:
      'Check-out thủ công (nhân viên xác nhận biển số bằng mắt) - tính phí và trừ ví',
    description:
      'Tính phí gửi xe theo bảng giá (config/pricing-rules): khách đã đăng ký còn gói hiệu lực ' +
      'thì miễn phí; hết gói/không có gói thì trừ thẳng vào ví UniPark+ (422 nếu không đủ số ' +
      'dư, phiên KHÔNG bị đóng); khách vãng lai (chưa có tài khoản) thì chỉ ghi nhận số tiền ' +
      'cần thu tiền mặt tại cổng, không trừ ví. Đóng phiên xong thì publish MQTT mở barrier ' +
      'cổng ra và phát tiến trình từng bước lên /ws/gate-monitor (gate:flow-event). ' +
      'Bắt buộc `reason`. Xe đã đăng ký mà không có thẻ/điện thoại của chủ thì bắt buộc ' +
      '`identityProof`; chủ xe đang khoá thẻ thì chỉ ADMIN làm được (kèm `note`). Có `cardUid` ' +
      'thì biển số phải là xe đang gửi của chủ thẻ đó. Ghi nhật ký can thiệp trước khi đóng ' +
      'phiên, rồi báo cho chủ xe nếu xe ra không bằng thẻ/điện thoại của họ.',
  })
  @ApiResponse({
    status: 201,
    description:
      'Đã đóng phiên gửi xe (chuyển CHECKED_OUT) và xác định xong cách thanh toán.',
    type: ManualCheckoutOverrideResponseDto,
  })
  @ApiResponse({
    status: 404,
    description:
      'Không tìm thấy xe theo biển số, hoặc xe không có phiên gửi đang mở.',
  })
  @ApiResponse({
    status: 422,
    description:
      'Số dư ví không đủ để trừ phí gửi xe - phiên vẫn giữ nguyên CHECKED_IN.',
  })
  manualCheckoutOverride(
    @Body() dto: ManualCheckoutOverrideDto,
    @CurrentUser() user: RequestUser,
    @Ip() ip: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
  ) {
    return this.vehicleCheckinService.manualCheckoutOverride(
      dto,
      toGateOperator(user, ip, forwardedFor),
    );
  }
  // #endregion

  // #region Cổng
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Get('gates')
  @ApiOperation({
    summary: 'Danh sách gate (cổng vật lý) kèm cặp camera vào/ra',
    description:
      'Dùng cho màn hình gộp checkin/checkout: mỗi gate gồm tối đa 1 camera vào + 1 camera ra ' +
      '(bảng gates), cột trái/phải của màn hình hiển thị đúng camera của gate đang chọn.',
  })
  @ApiOkResponse({
    description: 'Danh sách gate còn hoạt động.',
    type: [GateResponseDto],
  })
  listGates() {
    return this.vehicleCheckinService.listGates();
  }
  // #endregion

  // #region Chạm điện thoại
  @ApiBearerAuth('access-token')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('phone-tap/arm')
  @ApiOperation({
    summary: 'Bắt đầu chạm điện thoại vào đầu đọc RFID (Android)',
    description:
      'Gọi khi khách bấm "Bắt đầu chạm". Sinh một mã lượt chạm ngẫu nhiên gắn với tài khoản, ' +
      'dùng một lần, hết hạn sau ttlSeconds giây; mã cũ đang chờ của tài khoản bị huỷ. App đưa ' +
      'mã cho thẻ giả lập (HCE, AID trong response); đầu đọc RFID của làn nhận mã và gửi lên ' +
      'cùng topic MQTT của thẻ, Backend chạy đúng luồng quẹt thẻ (camera, AI, mở barrier).',
  })
  @ApiResponse({ status: 201, type: PhoneTapArmResponseDto })
  @ApiResponse({ status: 429, description: 'Bấm quá nhiều lần trong 1 phút.' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  armPhoneTap(@CurrentUser() user: RequestUser) {
    return this.phoneTapService.arm(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Get('phone-tap/:token')
  @ApiOperation({
    summary: 'Trạng thái và kết quả của một lượt chạm điện thoại',
    description:
      'App hỏi định kỳ sau khi bật quét: WAITING (chưa chạm, notice GATE_BUSY nếu vừa chạm lúc ' +
      'làn bận), PROCESSING (đầu đọc đã nhận, đang chụp camera + AI), DONE (kèm kết quả). Chỉ ' +
      'chủ mã xem được.',
  })
  @ApiParam({ name: 'token', example: '3f9a1c07b2d4e8169a0b7c55d1e2f034' })
  @ApiOkResponse({ type: PhoneTapStatusDto })
  @ApiNotFoundResponse({
    description: 'Mã không tồn tại, đã hết hạn hoặc không thuộc tài khoản này.',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  getPhoneTapStatus(
    @CurrentUser() user: RequestUser,
    @Param('token') token: string,
  ) {
    return this.phoneTapService.getStatus(user.userId, token);
  }

  @ApiBearerAuth('access-token')
  @Delete('phone-tap/:token')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Huỷ lượt chạm đang chờ',
    description:
      'Gọi khi khách rời màn chạm hoặc bấm Huỷ: mã còn đang chờ bị xoá nên không dùng được ' +
      'nữa. Mã đầu đọc đã nhận thì giữ nguyên để app vẫn xem được kết quả.',
  })
  @ApiParam({ name: 'token', example: '3f9a1c07b2d4e8169a0b7c55d1e2f034' })
  @ApiResponse({
    status: 204,
    description: 'Đã huỷ (hoặc không còn gì để huỷ).',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập.' })
  async cancelPhoneTap(
    @CurrentUser() user: RequestUser,
    @Param('token') token: string,
  ): Promise<void> {
    await this.phoneTapService.cancel(user.userId, token);
  }
  // #endregion

  // #region Thẻ RFID
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Get('rfid-cards/:cardUid')
  @ApiOperation({
    summary: 'Tra cứu trạng thái 1 thẻ RFID theo UID',
    description:
      'Dùng cho cả màn gán thẻ (kiểm tra thẻ có tự do không trước khi tìm tài khoản) và màn ' +
      'hủy thẻ (xem ai đang giữ trước khi hủy).',
  })
  @ApiParam({ name: 'cardUid', example: 'A1B2C3D4' })
  @ApiOkResponse({ type: RfidCardLookupResponseDto })
  lookupRfidCard(@Param('cardUid') cardUid: string) {
    return this.vehicleCheckinService.lookupRfidCard(cardUid);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Post('rfid-cards/assign')
  @ApiOperation({
    summary: 'Gán thẻ RFID vật lý cho tài khoản',
    description:
      'Bảo vệ nhập tay UID thẻ và chọn tài khoản từ kết quả tìm kiếm (GET /auth/search-accounts) ' +
      'để gán thủ công (chưa có mạch quét RFID riêng cho chức năng này). Tạo mới hoặc cập nhật ' +
      'rfid_cards; trả 409 kèm currentOwner nếu thẻ đang thuộc tài khoản khác còn hiệu lực - ' +
      'CHẶN HẲN, không có tuỳ chọn gán đè, phải hủy thẻ đó trước (DELETE rfid-cards/:cardUid).',
  })
  @ApiOkResponse({
    description: 'Gán thẻ thành công.',
    type: RfidCardAssignResponseDto,
  })
  @ApiResponse({
    status: 409,
    description:
      'Thẻ đang thuộc tài khoản khác còn hiệu lực - cần hủy thẻ đó trước.',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy tài khoản hoặc tài khoản đã bị xoá.',
  })
  assignRfidCard(@Body() dto: AssignRfidCardDto) {
    return this.vehicleCheckinService.assignRfidCard(dto);
  }

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Delete('rfid-cards/:cardUid')
  @ApiOperation({
    summary: 'Hủy thẻ RFID (gỡ liên kết chủ sở hữu)',
    description:
      'Dùng khi thẻ bị mất được nhặt trả lại phòng quản lý, hoặc cần vô hiệu hoá. Xoá hẳn ' +
      'bản ghi - UID có thể được gán lại cho bất kỳ ai sau đó.',
  })
  @ApiParam({ name: 'cardUid', example: 'A1B2C3D4' })
  @ApiOkResponse({ description: 'Đã hủy thẻ.' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy thẻ với UID này.' })
  async revokeRfidCard(@Param('cardUid') cardUid: string) {
    await this.vehicleCheckinService.revokeRfidCard(cardUid);
    return { status: 'ok' };
  }
  // #endregion

  // #region Tra chủ xe theo biển số
  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @Get('vehicles/by-plate/:plate')
  @ApiOperation({
    summary: 'Tra cứu chủ xe theo biển số',
    description:
      'Dùng cho màn "Giám sát cổng": mỗi khi bảo vệ gõ/sửa ô biển số, tra ngay chủ xe đã đăng ' +
      'ký đúng biển số đó (nếu có) để đối chiếu trước khi bấm khẩn cấp.',
  })
  @ApiParam({ name: 'plate', example: '51H-123.45' })
  @ApiOkResponse({ type: VehicleOwnerLookupResponseDto })
  lookupOwnerByPlate(@Param('plate') plate: string) {
    return this.vehicleCheckinService.lookupOwnerByPlate(plate);
  }
  // #endregion

  // #region Cấu hình cổng, chỗ trống
  @Public()
  @Get('gate-config')
  @ApiOperation({
    summary: 'Cấu hình ngưỡng/timeout cho ESP32 cổng vào',
    description:
      'ESP32 điều khiển chính gọi endpoint này lúc boot để lấy ngưỡng cảm biến HC-SR04 và các ' +
      'timeout liên quan đến barrier thay vì hardcode trong firmware.',
  })
  @ApiOkResponse({ type: GateConfigResponseDto })
  getGateConfig(): GateConfigResponseDto {
    return this.vehicleCheckinService.getGateConfig();
  }

  @Public()
  @Get('slots')
  @ApiOperation({
    summary: 'Số chỗ trống hiện tại của bãi (nguồn chuẩn cho LED 4 số ở cổng)',
    description:
      'Tổng chỗ lấy từ cấu hình hệ thống parking.totalSlots, xe trong bãi đếm từ các phiên đang ' +
      'gửi + phiên chờ thanh toán SePay. ESP32 gọi lúc boot; sau đó nhận cập nhật qua MQTT ' +
      'retained "unipark/parking/slots" mỗi khi xe vào/ra (và phát lại mỗi 30s). Không có tác ' +
      'dụng phụ.',
  })
  @ApiOkResponse({ type: ParkingSlotStatusDto })
  getSlots(): Promise<ParkingSlotStatusDto> {
    return this.parkingSlotService.getStatus();
  }
  // #endregion

  // #region Danh sách phiên (web)
  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get('parking-sessions/active')
  @ApiOperation({ summary: 'Lấy danh sách các xe đang đỗ trong bãi' })
  getActiveSessions() {
    return this.vehicleCheckinService.getActiveSessions();
  }

  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get('parking-sessions/history')
  @ApiOperation({ summary: 'Lấy lịch sử xe ra vào bãi' })
  getSessionHistory() {
    return this.vehicleCheckinService.getSessionHistory();
  }

  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get('guest/active')
  @ApiOperation({ summary: 'Lấy danh sách khách vãng lai đang đỗ' })
  getActiveGuests() {
    return this.vehicleCheckinService.getActiveGuests();
  }
  // #endregion

  // #region Camera, danh sách thẻ
  @Roles(UserRole.ADMIN)
  @Get('camera-config')
  @ApiOperation({ summary: 'Quản lý cấu hình camera' })
  getCameraConfig() {
    return [
      {
        id: 1,
        cameraId: 'CAM-IN-01',
        ipAddress: '192.168.1.101',
        role: 'entry',
        status: 'online',
        angleThreshold: null,
      },
      {
        id: 2,
        cameraId: 'CAM-OUT-01',
        ipAddress: '192.168.1.102',
        role: 'exit',
        status: 'online',
        angleThreshold: null,
      },
      {
        id: 3,
        cameraId: 'CAM-SURV-01',
        ipAddress: '192.168.1.103',
        role: 'surveillance',
        status: 'offline',
        angleThreshold: 15,
      },
    ];
  }

  @Roles(UserRole.ADMIN)
  @Get('rfid-cards')
  @ApiOperation({ summary: 'Quản lý thẻ RFID' })
  getRfidCards() {
    return [
      {
        id: 1,
        rfidUid: 'E2000019',
        ownerType: 'student',
        ownerName: 'Nguyễn Văn A',
        status: 'active',
        issuedAt: '2026-01-10',
        lastUsed: '2026-09-14 07:30',
      },
      {
        id: 2,
        rfidUid: 'E2000020',
        ownerType: 'guest',
        ownerName: null,
        status: 'available',
        issuedAt: '2026-02-15',
        lastUsed: null,
      },
      {
        id: 3,
        rfidUid: 'E2000021',
        ownerType: 'lecturer',
        ownerName: 'Lê Văn C',
        status: 'locked',
        issuedAt: '2025-11-20',
        lastUsed: '2026-08-30 17:00',
      },
    ];
  }
  // #endregion
}
