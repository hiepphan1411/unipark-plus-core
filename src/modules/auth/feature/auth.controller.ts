import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { User } from '../data-access/user.entity';
import { RegisterDto } from '../dto/register.dto';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { LogoutDto } from '../dto/logout.dto';
import { UpdateRoleDto } from '../dto/update-role.dto';
import { UpdateUserStatusDto } from '../dto/update-user-status.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { VerifyEmailDto } from '../dto/verify-email.dto';
import { ResendVerificationOtpDto } from '../dto/resend-verification-otp.dto';
import { VerifyDeviceOtpDto } from '../dto/verify-device-otp.dto';
import { TrustedDeviceResponseDto } from '../dto/trusted-device-response.dto';
import {
  AccountLookupDto,
  AccountLookupResponseDto,
} from '../dto/account-lookup.dto';
import {
  CompletePasswordResetDto,
  OtpSentResponseDto,
  RequestPasswordResetOtpDto,
} from '../dto/password-reset-flow.dto';
import { SearchAccountsQueryDto } from '../dto/search-accounts-query.dto';
import { AccountSearchResultDto } from '../dto/account-search-result.dto';
import {
  AuthSessionResponseDto,
  CompleteRegistrationDto,
  StartRegistrationDto,
  StartRegistrationResponseDto,
  VerifyRegistrationOtpDto,
  VerifyRegistrationOtpResponseDto,
} from '../dto/registration-flow.dto';
import { toUserResponseDto } from '../util/auth.mapper';
import {
  LoginStatus,
  UserRole,
  parseDurationToMs,
} from '../util/auth.constants';
import { refreshTokenExtractor } from './jwt-refresh.strategy';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Get('ping')
  @ApiOperation({
    summary: 'Ping AuthModule',
    description:
      '{ status: "ok", module: "auth" } - xác nhận routing hoạt động.',
  })
  @ApiOkResponse({ description: 'Module đang hoạt động.' })
  ping(): { status: string; module: string } {
    return this.authService.ping();
  }

  @Public()
  @Post('register')
  @ApiOperation({
    summary: 'Đăng ký tài khoản',
    description:
      'Tạo tài khoản với vai trò STUDENT, emailVerified=false, và gửi OTP xác thực email. ' +
      'Tài khoản chưa đăng nhập được cho tới khi xác thực email qua POST /auth/verify-email.',
  })
  @ApiResponse({
    status: 201,
    description: 'Tạo tài khoản thành công.',
    type: UserResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Dữ liệu không hợp lệ (vd: mật khẩu < 8 ký tự).',
  })
  @ApiResponse({ status: 409, description: 'Email đã được đăng ký.' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('verify-email')
  @ApiOperation({
    summary: 'Xác thực email bằng OTP',
    description:
      'Đối chiếu OTP đã gửi lúc đăng ký; đúng thì đánh dấu emailVerified=true.',
  })
  @ApiOkResponse({ description: 'Xác thực thành công.' })
  @ApiUnauthorizedResponse({
    description:
      'OTP sai/hết hạn, đã bị khóa do nhập sai quá nhiều lần, hoặc email không tồn tại.',
  })
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    await this.authService.verifyEmail(dto);
    return { message: 'Xác thực email thành công.' };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: FIFTEEN_MINUTES_MS } })
  @Post('resend-verification-otp')
  @ApiOperation({
    summary: 'Gửi lại OTP xác thực email',
    description:
      'Vô hiệu OTP xác thực email cũ (nếu có) và gửi mã mới. Luôn trả về cùng 1 thông báo ' +
      'thành công dù email có tồn tại/đã xác thực hay không. Giới hạn 3 lần / 15 phút / IP.',
  })
  @ApiOkResponse({
    description:
      'Yêu cầu đã được ghi nhận (không tiết lộ email có tồn tại hay không).',
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 3 lần / 15 phút.',
  })
  async resendVerificationOtp(@Body() dto: ResendVerificationOtpDto) {
    await this.authService.resendVerificationOtp(dto.email);
    return {
      message: 'Nếu email tồn tại và chưa xác thực, OTP mới đã được gửi.',
    };
  }

  @Public()
  @UseGuards(AuthGuard('local'))
  @Post('login')
  @ApiOperation({
    summary: 'Đăng nhập',
    description:
      'Xác thực email/password. Nếu emailVerified=false → 403. Nếu deviceFingerprint đã là ' +
      'thiết bị tin cậy → cấp token ngay (status=SUCCESS). Nếu là thiết bị mới → không cấp ' +
      'token, trả status=NEW_DEVICE_OTP_REQUIRED kèm loginSessionId để hoàn tất qua ' +
      'POST /auth/login/verify-device-otp.',
  })
  @ApiResponse({
    status: 201,
    description:
      'Đăng nhập thành công (thiết bị quen) hoặc yêu cầu OTP (thiết bị mới).',
    schema: {
      oneOf: [
        {
          example: {
            status: 'SUCCESS',
            user: { id: 1, email: 'student@iuh.edu.vn', role: 'student' },
            accessToken: 'eyJhbGciOiJIUzI1NiIs...',
            refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
          },
        },
        {
          example: {
            status: 'NEW_DEVICE_OTP_REQUIRED',
            loginSessionId: 'c3b1a2f0-1234-4a5b-8c6d-abcdef123456',
          },
        },
      ],
    },
  })
  @ApiUnauthorizedResponse({ description: 'Sai email hoặc mật khẩu.' })
  @ApiForbiddenResponse({
    description: 'Email chưa được xác thực (EMAIL_NOT_VERIFIED).',
  })
  async login(
    @Body() dto: LoginDto,
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      user,
      dto.deviceFingerprint,
      dto.deviceName,
    );

    if (result.status === LoginStatus.NEW_DEVICE_OTP_REQUIRED) {
      return {
        status: result.status,
        loginSessionId: result.loginSessionId,
      };
    }

    this.setAuthCookies(res, result.tokens!);
    return {
      status: result.status,
      user: toUserResponseDto(user),
      accessToken: result.tokens!.accessToken,
      refreshToken: result.tokens!.refreshToken,
    };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('login/verify-device-otp')
  @ApiOperation({
    summary: 'Xác thực OTP thiết bị mới, hoàn tất đăng nhập',
    description:
      'Đối chiếu OTP với loginSessionId từ bước login. Đúng thì lưu thiết bị vào danh sách ' +
      'tin cậy, cấp token, và gửi email cảnh báo đăng nhập từ thiết bị mới. Giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiResponse({
    status: 201,
    description: 'Xác thực thành công, trả về token.',
    schema: {
      example: {
        status: 'SUCCESS',
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
      },
    },
  })
  @ApiUnauthorizedResponse({
    description:
      'loginSessionId không tồn tại/hết hạn, hoặc OTP sai/hết hạn/bị khóa.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  async verifyLoginDeviceOtp(
    @Body() dto: VerifyDeviceOtpDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.verifyDeviceLoginOtp(
      dto.loginSessionId,
      dto.otp,
    );
    this.setAuthCookies(res, tokens);
    return {
      status: LoginStatus.SUCCESS,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('forgot-password')
  @ApiOperation({
    summary: 'Gửi OTP quên mật khẩu',
    description:
      'Luôn trả về cùng 1 thông báo thành công dù email có tồn tại trong hệ thống hay không, ' +
      'để không lộ thông tin email nào đã đăng ký. Giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiOkResponse({ description: 'Yêu cầu đã được ghi nhận.' })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto.email);
    return { message: 'Nếu email tồn tại trong hệ thống, OTP đã được gửi.' };
  }

  @Public()
  @Post('reset-password')
  @ApiOperation({
    summary: 'Đặt lại mật khẩu bằng OTP',
    description:
      'Đối chiếu OTP quên mật khẩu, cập nhật mật khẩu mới, và thu hồi TOÀN BỘ phiên đăng ' +
      'nhập cũ trên mọi thiết bị (bump tokenVersion) vì mật khẩu cũ có thể đã bị lộ.',
  })
  @ApiOkResponse({ description: 'Đặt lại mật khẩu thành công.' })
  @ApiUnauthorizedResponse({
    description: 'Email không tồn tại, hoặc OTP sai/hết hạn/bị khóa.',
  })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto);
    return { message: 'Đặt lại mật khẩu thành công.' };
  }

  // ============================================================
  // Luồng quên mật khẩu của mobile (3 bước, có màn chọn tài khoản)
  // ============================================================

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('account-lookup')
  @ApiOperation({
    summary: 'Tìm tài khoản theo email (bước 1 của quên mật khẩu)',
    description:
      'Trả về danh sách tài khoản gắn với email để người dùng chọn, kèm accountRef tạm ' +
      '(15 phút) dùng cho 2 bước sau. Email trả về đã được che bớt và không có userId thật ' +
      'trong response. Khác với POST /auth/forgot-password, endpoint này cho biết email có ' +
      'tài khoản hay không (yêu cầu của màn chọn tài khoản) nên bị giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiOkResponse({
    description: 'Danh sách tài khoản (rỗng nếu email chưa đăng ký).',
    type: AccountLookupResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  lookupAccounts(@Body() dto: AccountLookupDto) {
    return this.authService.lookupAccounts(dto.email);
  }

  // ============================================================
  // Bảo vệ gán thẻ RFID thủ công (chưa có mạch quét RFID riêng cho chức năng này)
  // ============================================================

  @Roles(UserRole.SECURITY, UserRole.ADMIN)
  @ApiBearerAuth('access-token')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('search-accounts')
  @ApiOperation({
    summary: 'Tìm tài khoản theo họ tên/email/SĐT (tìm tương đối, 1 từ khoá)',
    description:
      'Dùng cho màn bảo vệ gán thẻ RFID thủ công. Chỉ trả tài khoản còn hiệu lực (is_delete=false).',
  })
  @ApiOkResponse({ type: AccountSearchResultDto, isArray: true })
  @ApiForbiddenResponse({
    description: 'Người gọi không có vai trò SECURITY/ADMIN.',
  })
  searchAccounts(@Query() query: SearchAccountsQueryDto) {
    return this.authService.searchAccounts(query.q);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('password-reset/send-otp')
  @ApiOperation({
    summary: 'Gửi OTP cho tài khoản đã chọn (bước 2 của quên mật khẩu)',
    description:
      'Gửi mã OTP đặt lại mật khẩu tới email của tài khoản ứng với accountRef. ' +
      'Giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiOkResponse({ description: 'Đã gửi OTP.', type: OtpSentResponseDto })
  @ApiUnauthorizedResponse({
    description: 'accountRef không tồn tại hoặc đã hết hạn.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  requestPasswordResetOtp(@Body() dto: RequestPasswordResetOtpDto) {
    return this.authService.requestPasswordResetOtp(dto.accountRef);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('password-reset/complete')
  @ApiOperation({
    summary: 'Đổi mật khẩu bằng OTP và đăng nhập luôn (bước 3)',
    description:
      'Xác thực OTP, đặt mật khẩu mới, thu hồi toàn bộ phiên cũ, ghi nhận thiết bị hiện tại ' +
      'là tin cậy rồi cấp token mới - client vào thẳng app mà không phải đăng nhập lại.',
  })
  @ApiResponse({
    status: 201,
    description: 'Đổi mật khẩu thành công, trả về phiên đăng nhập mới.',
    type: AuthSessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'accountRef hết hạn, hoặc OTP sai/hết hạn/bị khóa.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  async completePasswordReset(
    @Body() dto: CompletePasswordResetDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.completePasswordReset(dto);
    this.setAuthCookies(res, result);
    return result;
  }

  // ============================================================
  // Luồng đăng ký nhiều bước của mobile
  // ============================================================

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('registration/start')
  @ApiOperation({
    summary: 'Bắt đầu đăng ký: lưu thông tin cá nhân và gửi OTP (bước 1)',
    description:
      'Tạo hồ sơ ở trạng thái chưa xác thực email (chưa có mật khẩu dùng được) và gửi OTP ' +
      'tạo tài khoản. Nếu email đã có hồ sơ CHƯA xác thực thì thông tin cũ bị ghi đè và OTP ' +
      'mới được gửi; chỉ email đã xác thực mới báo 409. Giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiResponse({
    status: 201,
    description: 'Đã gửi OTP tới email đăng ký.',
    type: StartRegistrationResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Email đã được đăng ký và xác thực.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Vượt quá giới hạn 5 lần / 15 phút.',
  })
  startRegistration(@Body() dto: StartRegistrationDto) {
    return this.authService.startRegistration(dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: FIFTEEN_MINUTES_MS } })
  @Post('registration/verify-otp')
  @ApiOperation({
    summary: 'Xác thực OTP đăng ký (bước 2)',
    description:
      'OTP đúng thì đánh dấu emailVerified=true và trả về registrationToken (15 phút) để ' +
      'đặt mật khẩu ở bước kế tiếp. Giới hạn 5 lần / 15 phút / IP.',
  })
  @ApiResponse({
    status: 201,
    description: 'Xác thực thành công.',
    type: VerifyRegistrationOtpResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'OTP sai/hết hạn/bị khóa.' })
  @ApiResponse({ status: 409, description: 'Tài khoản đã hoàn tất đăng ký.' })
  verifyRegistrationOtp(@Body() dto: VerifyRegistrationOtpDto) {
    return this.authService.verifyRegistrationOtp(dto);
  }

  @Public()
  @Post('registration/complete')
  @ApiOperation({
    summary: 'Đặt mật khẩu, hoàn tất đăng ký và đăng nhập luôn (bước 3)',
    description:
      'Đặt mật khẩu thật cho hồ sơ, ghi nhận thiết bị hiện tại là tin cậy và cấp token - ' +
      'client đi thẳng vào các bước khai báo xe / mua gói mà không phải đăng nhập lại.',
  })
  @ApiResponse({
    status: 201,
    description: 'Đăng ký thành công, trả về phiên đăng nhập.',
    type: AuthSessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'registrationToken không tồn tại hoặc đã hết hạn.',
  })
  async completeRegistration(
    @Body() dto: CompleteRegistrationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.completeRegistration(dto);
    this.setAuthCookies(res, result);
    return result;
  }

  @ApiBearerAuth('access-token')
  @Post('change-password')
  @ApiOperation({
    summary: 'Đổi mật khẩu khi đã đăng nhập',
    description:
      'Xác thực lại currentPassword, cập nhật mật khẩu mới, thu hồi các phiên khác (bump ' +
      'tokenVersion) rồi cấp token mới ngay cho phiên hiện tại.',
  })
  @ApiResponse({
    status: 201,
    description:
      'Đổi mật khẩu thành công, trả về token mới cho phiên hiện tại.',
    schema: {
      example: {
        message: 'Đổi mật khẩu thành công.',
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        refreshToken: 'eyJhbGciOiJIUzI1NiIs...',
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'currentPassword không đúng, hoặc chưa đăng nhập.',
  })
  async changePassword(
    @CurrentUser() user: RequestUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.changePassword(user.userId, dto);
    this.setAuthCookies(res, tokens);
    return {
      message: 'Đổi mật khẩu thành công.',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  @ApiBearerAuth('access-token')
  @Get('trusted-devices')
  @ApiOperation({
    summary: 'Danh sách thiết bị tin cậy của tôi',
    description:
      'Trả về mọi thiết bị đã được ghi nhận tin cậy cho user đang đăng nhập.',
  })
  @ApiOkResponse({
    description: 'Danh sách thiết bị.',
    type: [TrustedDeviceResponseDto],
  })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  listTrustedDevices(@CurrentUser() user: RequestUser) {
    return this.authService.listTrustedDevices(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Delete('trusted-devices/:deviceId')
  @ApiOperation({
    summary: 'Thu hồi 1 thiết bị tin cậy',
    description:
      'Xóa thiết bị khỏi danh sách tin cậy - lần đăng nhập kế tiếp từ thiết bị đó sẽ lại cần OTP.',
  })
  @ApiParam({
    name: 'deviceId',
    example: 1,
    description: 'ID thiết bị tin cậy.',
  })
  @ApiOkResponse({ description: 'Thu hồi thành công.' })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy thiết bị (hoặc không thuộc về user này).',
  })
  async revokeTrustedDevice(
    @CurrentUser() user: RequestUser,
    @Param('deviceId', ParseIntPipe) deviceId: number,
  ) {
    await this.authService.revokeTrustedDevice(user.userId, deviceId);
    return { status: 'ok' };
  }

  @Public()
  @UseGuards(AuthGuard('jwt-refresh'))
  @Post('refresh')
  @ApiOperation({
    summary: 'Xoay vòng refresh token',
    description:
      'Nhận refresh token qua cookie httpOnly hoặc body, phát hành cặp access/refresh token ' +
      'mới, đưa token cũ vào denylist. Dùng lại token cũ sau khi đã xoay vòng sẽ bị từ chối ' +
      'và thu hồi toàn bộ phiên (chống replay).',
  })
  @ApiOkResponse({ description: 'Cặp token mới.' })
  @ApiUnauthorizedResponse({
    description: 'Refresh token không hợp lệ, hết hạn, hoặc đã bị dùng lại.',
  })
  async refresh(
    @Body() _dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawToken = refreshTokenExtractor(req) as string;
    const { accessToken, refreshToken } =
      await this.tokenService.rotateRefreshToken(rawToken);
    this.setAuthCookies(res, { accessToken, refreshToken });
    return { accessToken, refreshToken };
  }

  @ApiBearerAuth('access-token')
  @Post('logout')
  @ApiOperation({
    summary: 'Đăng xuất phiên hiện tại',
    description:
      'Đưa refresh token hiện tại vào denylist và xóa cookie. Gửi kèm `fcmToken` thì hủy luôn đăng ký ' +
      'nhận push của thiết bị này (tương đương DELETE /notifications/fcm-token).',
  })
  @ApiOkResponse({ description: 'Đăng xuất thành công.' })
  async logout(
    @CurrentUser() user: RequestUser,
    @Body() dto: LogoutDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(
      user.userId,
      refreshTokenExtractor(req),
      dto.fcmToken,
    );
    this.clearAuthCookies(res);
    return { status: 'ok' };
  }

  @ApiBearerAuth('access-token')
  @Post('logout-all')
  @ApiOperation({
    summary: 'Đăng xuất toàn bộ phiên',
    description:
      'Bump tokenVersion - mọi access/refresh token đã phát hành trước đó (mọi thiết bị) đều bị vô hiệu ngay.',
  })
  @ApiOkResponse({ description: 'Đăng xuất toàn bộ phiên thành công.' })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  async logoutAll(
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.tokenService.invalidateAllSessions(user.userId);
    this.clearAuthCookies(res);
    return { status: 'ok' };
  }

  @ApiBearerAuth('access-token')
  @Get('me')
  @ApiOperation({
    summary: 'Thông tin cá nhân',
    description: 'Trả về hồ sơ của user đang đăng nhập (theo access token).',
  })
  @ApiOkResponse({ description: 'Hồ sơ người dùng.', type: UserResponseDto })
  @ApiUnauthorizedResponse({
    description: 'Chưa đăng nhập / token không hợp lệ.',
  })
  @ApiNotFoundResponse({ description: 'User trong token không còn tồn tại.' })
  me(@CurrentUser() user: RequestUser) {
    return this.authService.getMe(user.userId);
  }

  @ApiBearerAuth('access-token')
  @Roles(UserRole.ADMIN)
  @Patch('users/:id/role')
  @ApiOperation({
    summary: 'Đổi vai trò user (Admin)',
    description:
      'Chỉ ADMIN được gọi. Bump tokenVersion của user bị đổi vai trò - mọi phiên cũ của họ bị vô hiệu ngay.',
  })
  @ApiParam({ name: 'id', example: 1, description: 'ID user cần đổi vai trò.' })
  @ApiOkResponse({
    description: 'Cập nhật vai trò thành công.',
    type: UserResponseDto,
  })
  @ApiForbiddenResponse({ description: 'Người gọi không có vai trò ADMIN.' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy user.' })
  updateRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.authService.updateUserRole(id, dto.role);
  }

  private setAuthCookies(
    res: Response,
    tokens: { accessToken: string; refreshToken: string },
  ): void {
    const accessCookieName = this.configService.get<string>(
      'ACCESS_TOKEN_COOKIE_NAME',
    )!;
    const refreshCookieName = this.configService.get<string>(
      'REFRESH_TOKEN_COOKIE_NAME',
    )!;

    res.cookie(accessCookieName, tokens.accessToken, {
      ...this.authCookieBaseOptions(),
      path: '/',
      maxAge: parseDurationToMs(
        this.configService.get<string>('JWT_ACCESS_EXPIRES_IN')!,
      ),
    });

    res.cookie(refreshCookieName, tokens.refreshToken, {
      ...this.authCookieBaseOptions(),
      path: '/auth/refresh',
      maxAge: parseDurationToMs(
        this.configService.get<string>('JWT_REFRESH_EXPIRES_IN')!,
      ),
    });
  }

  @ApiBearerAuth('access-token')
  @Get('users')
  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @ApiOperation({
    summary: 'Lấy danh sách người dùng',
  })
  getUsers() {
    return this.authService.getAllUsers();
  }

  @ApiBearerAuth('access-token')
  @Patch('users/:id/status')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Khóa/mở khóa tài khoản (Admin)',
    description:
      'status = locked: thu hồi mọi phiên đăng nhập ngay, login bị từ chối với mã ACCOUNT_LOCKED. ' +
      'status = active: mở khóa. Màn quản trị dùng /admin/users/:id/lock|unlock (cùng logic, có ghi nhật ký).',
  })
  @ApiOkResponse({ type: UserResponseDto })
  updateUserStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.authService.updateUserStatus(id, dto.status);
  }

  private clearAuthCookies(res: Response): void {
    const accessCookieName = this.configService.get<string>(
      'ACCESS_TOKEN_COOKIE_NAME',
    )!;
    const refreshCookieName = this.configService.get<string>(
      'REFRESH_TOKEN_COOKIE_NAME',
    )!;

    // Phải xoá với cùng sameSite/secure lúc set, nếu không trình duyệt bỏ qua Set-Cookie cross-site
    res.clearCookie(accessCookieName, {
      ...this.authCookieBaseOptions(),
      path: '/',
    });
    res.clearCookie(refreshCookieName, {
      ...this.authCookieBaseOptions(),
      path: '/auth/refresh',
    });
  }

  /**
   * Production: web (Vercel) và API (DuckDNS) khác site, cookie sameSite=lax sẽ không được gửi
   * kèm request XHR -> refresh token hỏng sau 15 phút. sameSite=none bắt buộc đi kèm secure.
   */
  private authCookieBaseOptions(): {
    httpOnly: true;
    secure: boolean;
    sameSite: 'lax' | 'none';
  } {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
    };
  }
}
