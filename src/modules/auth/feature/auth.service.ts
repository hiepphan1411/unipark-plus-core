import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { UserRepository } from '../data-access/user.repository';
import { TrustedDeviceRepository } from '../data-access/trusted-device.repository';
import { LoginSessionRepository } from '../data-access/login-session.repository';
import { AuthFlowSessionRepository } from '../data-access/auth-flow-session.repository';
import { TokenService, TokenPair } from './token.service';
import { OtpService } from './otp.service';
import { EmailService } from './email.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';
import { RegisterDto } from '../dto/register.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { VerifyEmailDto } from '../dto/verify-email.dto';
import { TrustedDeviceResponseDto } from '../dto/trusted-device-response.dto';
import { AccountLookupResponseDto } from '../dto/account-lookup.dto';
import { AccountSearchResultDto } from '../dto/account-search-result.dto';
import {
  CompletePasswordResetDto,
  OtpSentResponseDto,
} from '../dto/password-reset-flow.dto';
import {
  AuthSessionResponseDto,
  CompleteRegistrationDto,
  StartRegistrationDto,
  StartRegistrationResponseDto,
  VerifyRegistrationOtpDto,
  VerifyRegistrationOtpResponseDto,
} from '../dto/registration-flow.dto';
import {
  maskEmail,
  toAccountSearchResultDto,
  toTrustedDeviceResponseDto,
  toUserResponseDto,
} from '../util/auth.mapper';
import {
  AUTH_MODULE_NAME,
  AuthErrorMessage,
  isMailboxLogin,
  LoginStatus,
  OtpPurpose,
  UserRole,
  UserStatus,
} from '../util/auth.constants';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';

export interface LoginResult {
  status: LoginStatus;
  tokens?: TokenPair;
  loginSessionId?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly trustedDeviceRepository: TrustedDeviceRepository,
    private readonly loginSessionRepository: LoginSessionRepository,
    private readonly authFlowSessionRepository: AuthFlowSessionRepository,
    private readonly tokenService: TokenService,
    private readonly otpService: OtpService,
    private readonly emailService: EmailService,
    private readonly notificationService: NotificationService,
    private readonly configService: ConfigService,
    private readonly settingsService: SystemSettingsService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: AUTH_MODULE_NAME };
  }

  async register(dto: RegisterDto): Promise<UserResponseDto> {
    const existing = await this.userRepository.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException(AuthErrorMessage.EMAIL_ALREADY_REGISTERED);
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    const pwdHash = await bcrypt.hash(dto.password, saltRounds);

    const user = new User();
    user.email = dto.email;
    user.pwdHash = pwdHash;
    user.role = UserRole.STUDENT;
    user.fullName = dto.fullName ?? null;
    user.phoneNumber = dto.phoneNumber ?? null;
    user.emailVerified = false;
    user.reputationPoint = await this.settingsService.getNumber(
      'reputation.initialPoints',
    );

    const saved = await this.userRepository.save(user);

    const otp = await this.otpService.generate(
      saved.id,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await this.emailService.sendEmailVerificationOtp(saved.email, otp);

    return toUserResponseDto(saved);
  }

  async getAllUsers(): Promise<UserResponseDto[]> {
    const users = await this.userRepository.findAll();
    return users.map(toUserResponseDto);
  }

  // Khóa = đổi status + thu hồi mọi phiên (bump tokenVersion) để token đang dùng hết hiệu lực ngay
  async updateUserStatus(
    id: number,
    status: UserStatus,
  ): Promise<UserResponseDto> {
    const user = await this.userRepository.findById(id);
    if (!user || user.isDelete) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    user.status = status;
    await this.userRepository.save(user);
    if (status === UserStatus.LOCKED) {
      await this.tokenService.invalidateAllSessions(id);
    }
    const fresh = await this.userRepository.findById(id);
    return toUserResponseDto(fresh ?? user);
  }

  async validateUserCredentials(
    email: string,
    password: string,
  ): Promise<User | null> {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      return null;
    }
    const matches = await bcrypt.compare(password, user.pwdHash);
    return matches ? user : null;
  }

  /**
   * Gọi SAU khi LocalStrategy đã xác thực email/password thành công. Quyết định cấp token
   * ngay (thiết bị quen) hay yêu cầu OTP (thiết bị mới) - theo đúng thứ tự mục 4.2.
   */
  async login(
    user: User,
    deviceFingerprint: string,
    deviceName?: string,
  ): Promise<LoginResult> {
    if (user.isDelete || user.status === UserStatus.LOCKED) {
      throw new ForbiddenException(AuthErrorMessage.ACCOUNT_LOCKED);
    }
    if (!user.emailVerified) {
      throw new ForbiddenException(AuthErrorMessage.EMAIL_NOT_VERIFIED);
    }

    // Tài khoản master (admin) và tài khoản khởi tạo đăng nhập bằng tên (không phải hộp thư,
    // vd "user") không nhận được OTP qua email - cấp token luôn, không thì không vào được.
    if (user.role === UserRole.ADMIN || !isMailboxLogin(user.email)) {
      const tokens = await this.tokenService.issueTokenPair(user);
      return { status: LoginStatus.SUCCESS, tokens };
    }

    const trustedDevice =
      await this.trustedDeviceRepository.findByUserAndFingerprint(
        user.id,
        deviceFingerprint,
      );
    if (trustedDevice) {
      await this.trustedDeviceRepository.touchLastUsedAt(trustedDevice.id);
      const tokens = await this.tokenService.issueTokenPair(user);
      return { status: LoginStatus.SUCCESS, tokens };
    }

    const otp = await this.otpService.generate(
      user.id,
      OtpPurpose.NEW_DEVICE_LOGIN,
    );
    await this.emailService.sendNewDeviceLoginOtp(user.email, otp);

    const loginSessionId = await this.loginSessionRepository.create(
      { userId: user.id, deviceFingerprint, deviceName: deviceName ?? null },
      this.otpService.expiresSeconds(),
    );
    return { status: LoginStatus.NEW_DEVICE_OTP_REQUIRED, loginSessionId };
  }

  async verifyDeviceLoginOtp(
    loginSessionId: string,
    otp: string,
  ): Promise<TokenPair> {
    const session = await this.loginSessionRepository.get(loginSessionId);
    if (!session) {
      throw new UnauthorizedException(AuthErrorMessage.INVALID_LOGIN_SESSION);
    }

    await this.otpService.verify(
      session.userId,
      OtpPurpose.NEW_DEVICE_LOGIN,
      otp,
    );

    const user = await this.userRepository.findById(session.userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }

    await this.trustedDeviceRepository.create({
      userId: user.id,
      deviceFingerprint: session.deviceFingerprint,
      deviceName: session.deviceName,
      lastUsedAt: new Date(),
    });
    await this.loginSessionRepository.delete(loginSessionId);

    const tokens = await this.tokenService.issueTokenPair(user);
    await this.emailService.sendNewDeviceLoginAlert(user.email, {
      deviceName: session.deviceName,
      loginAt: new Date(),
    });

    return tokens;
  }

  /**
   * Đăng xuất phiên hiện tại. Hủy FCM token của thiết bị TRƯỚC khi thu hồi refresh token:
   * làm ngược lại thì token còn sót trong user_fcm_tokens và máy vừa đăng xuất vẫn nhận push của
   * chủ cũ. Client không gửi kèm fcmToken (ví dụ Swagger, curl) thì bỏ qua bước này.
   */
  async logout(
    userId: number,
    rawRefreshToken: string | null,
    fcmToken?: string,
  ): Promise<void> {
    if (fcmToken) {
      await this.notificationService.removeToken(userId, fcmToken);
    }
    if (rawRefreshToken) {
      await this.tokenService.revokeRefreshToken(rawRefreshToken);
    }
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<void> {
    const user = await this.userRepository.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException(AuthErrorMessage.INVALID_OTP);
    }
    if (user.emailVerified) {
      return; // idempotent: đã xác thực rồi thì coi như thành công, không báo lỗi
    }

    await this.otpService.verify(
      user.id,
      OtpPurpose.EMAIL_VERIFICATION,
      dto.otp,
    );
    user.emailVerified = true;
    await this.userRepository.save(user);
  }

  async resendVerificationOtp(email: string): Promise<void> {
    const user = await this.userRepository.findByEmail(email);
    if (!user || user.emailVerified) {
      return; // im lặng thành công: không lộ email tồn tại, không spam user đã xác thực
    }
    const otp = await this.otpService.generate(
      user.id,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await this.emailService.sendEmailVerificationOtp(user.email, otp);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      return; // luôn im lặng thành công - không được lộ email nào tồn tại trong hệ thống
    }
    const otp = await this.otpService.generate(
      user.id,
      OtpPurpose.PASSWORD_RESET,
    );
    await this.emailService.sendPasswordResetOtp(user.email, otp);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const user = await this.userRepository.findByEmail(dto.email);
    if (!user) {
      // Cùng loại lỗi với OTP sai để không lộ email có tồn tại hay không qua response.
      throw new UnauthorizedException(AuthErrorMessage.INVALID_OTP);
    }

    await this.otpService.verify(user.id, OtpPurpose.PASSWORD_RESET, dto.otp);

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    user.pwdHash = await bcrypt.hash(dto.newPassword, saltRounds);
    await this.userRepository.save(user);

    // Tái sử dụng cơ chế thu hồi token đã có (bump tokenVersion + resync cache Redis) -
    // không viết logic thu hồi token mới.
    await this.tokenService.invalidateAllSessions(user.id);
    await this.emailService.sendPasswordChangedConfirmation(user.email);
  }

  // ============================================================
  // Luồng quên mật khẩu trên mobile
  // tìm tài khoản -> chọn tài khoản -> nhận OTP -> đổi mật khẩu -> đăng nhập luôn
  // ============================================================

  /**
   * Tìm tài khoản theo email và trả về danh sách thẻ chọn tài khoản.
   *
   * Khác với POST /auth/forgot-password (luôn im lặng thành công), endpoint này CÓ tiết lộ
   * email đó có tài khoản hay không - đó là cái giá bắt buộc của màn "chọn tài khoản" theo
   * đặc tả. Bù lại: email trả về đã được che, client chỉ nhận accountRef ngẫu nhiên thay cho
   * userId, và controller giới hạn 5 lần / 15 phút / IP để không thể quét hàng loạt.
   */
  async lookupAccounts(email: string): Promise<AccountLookupResponseDto> {
    const user = await this.userRepository.findByEmailInsensitive(email.trim());
    if (!user || user.isDelete) {
      return { accounts: [] };
    }

    const accountRef = await this.authFlowSessionRepository.createAccountRef(
      user.id,
    );
    return {
      accounts: [
        {
          accountRef,
          fullName: user.fullName,
          maskedEmail: maskEmail(user.email),
          role: user.role,
          createdAt: user.createdAt,
        },
      ],
    };
  }

  /**
   * Tìm tương đối tài khoản theo họ tên/email/SĐT trên 1 từ khoá - dùng cho màn bảo vệ
   * gán thẻ RFID thủ công (auth.controller.ts GET /auth/search-accounts).
   */
  async searchAccounts(term: string): Promise<AccountSearchResultDto[]> {
    const users = await this.userRepository.searchActiveAccounts(term.trim());
    return users.map(toAccountSearchResultDto);
  }

  /** Gửi OTP đặt lại mật khẩu cho tài khoản vừa được chọn. */
  async requestPasswordResetOtp(
    accountRef: string,
  ): Promise<OtpSentResponseDto> {
    const user = await this.requireUserByAccountRef(accountRef);

    const otp = await this.otpService.generate(
      user.id,
      OtpPurpose.PASSWORD_RESET,
    );
    await this.emailService.sendPasswordResetOtp(user.email, otp);

    return {
      maskedEmail: maskEmail(user.email),
      expiresInMinutes: this.otpExpiresMinutes(),
    };
  }

  /**
   * Xác thực OTP, đặt mật khẩu mới rồi cấp token luôn để người dùng vào thẳng app.
   * Thiết bị hiện tại được ghi nhận tin cậy vì vừa chứng minh quyền sở hữu email qua OTP -
   * nếu không sẽ bị hỏi OTP lần hai ngay lập tức ở bước đăng nhập.
   */
  async completePasswordReset(
    dto: CompletePasswordResetDto,
  ): Promise<AuthSessionResponseDto> {
    const user = await this.requireUserByAccountRef(dto.accountRef);

    await this.otpService.verify(user.id, OtpPurpose.PASSWORD_RESET, dto.otp);

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    user.pwdHash = await bcrypt.hash(dto.newPassword, saltRounds);
    // Nhận được OTP trong hộp thư tức là email có thật và thuộc về người này.
    user.emailVerified = true;
    await this.userRepository.save(user);

    // Mật khẩu cũ có thể đã bị lộ - thu hồi toàn bộ phiên cũ trước khi cấp phiên mới.
    await this.tokenService.invalidateAllSessions(user.id);
    await this.rememberTrustedDevice(
      user.id,
      dto.deviceFingerprint,
      dto.deviceName,
    );
    await this.authFlowSessionRepository.deleteAccountRef(dto.accountRef);
    await this.emailService.sendPasswordChangedConfirmation(user.email);

    const refreshed = (await this.userRepository.findById(user.id))!;
    const tokens = await this.tokenService.issueTokenPair(refreshed);
    return {
      status: LoginStatus.SUCCESS,
      user: toUserResponseDto(refreshed),
      ...tokens,
    };
  }

  // ============================================================
  // Luồng đăng ký nhiều bước trên mobile
  // thông tin cá nhân -> OTP email -> đặt mật khẩu (-> khai xe, mua gói ở client)
  // ============================================================

  /**
   * Bước 1: lưu hồ sơ ở trạng thái chưa xác thực và gửi OTP tạo tài khoản.
   *
   * Hồ sơ được ghi ngay vào bảng users (chưa có mật khẩu dùng được) thay vì giữ tạm trong
   * Redis, để dùng lại nguyên cơ chế OTP hiện có (otp_codes gắn theo userId) - không phải
   * viết nhánh sinh/xác thực OTP thứ hai.
   */
  async startRegistration(
    dto: StartRegistrationDto,
  ): Promise<StartRegistrationResponseDto> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.userRepository.findByEmailInsensitive(email);

    if (existing && existing.emailVerified) {
      throw new ConflictException(AuthErrorMessage.EMAIL_ALREADY_REGISTERED);
    }

    // Hồ sơ cũ chưa xác thực email thì cho khai lại từ đầu (bỏ dở giữa chừng, gõ nhầm...)
    // thay vì báo "email đã tồn tại" - người dùng không có cách nào tự gỡ được tình huống đó.
    const user = existing ?? new User();
    if (!existing) {
      user.email = email;
      user.role = UserRole.STUDENT;
      user.pwdHash = await this.hashUnusablePassword();
      user.reputationPoint = await this.settingsService.getNumber(
        'reputation.initialPoints',
      );
    }
    user.fullName = dto.fullName.trim();
    user.gender = dto.gender;
    user.dateOfBirth = dto.dateOfBirth;
    user.phoneNumber = dto.phoneNumber ?? user.phoneNumber ?? null;
    user.emailVerified = false;

    const saved = await this.userRepository.save(user);

    const otp = await this.otpService.generate(
      saved.id,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await this.emailService.sendEmailVerificationOtp(saved.email, otp);

    return {
      maskedEmail: maskEmail(saved.email),
      expiresInMinutes: this.otpExpiresMinutes(),
    };
  }

  /** Bước 2: xác thực OTP và cấp vé tạm để đặt mật khẩu. */
  async verifyRegistrationOtp(
    dto: VerifyRegistrationOtpDto,
  ): Promise<VerifyRegistrationOtpResponseDto> {
    const user = await this.userRepository.findByEmailInsensitive(
      dto.email.trim(),
    );
    if (!user) {
      // Cùng loại lỗi với OTP sai để không lộ email nào đang trong quá trình đăng ký.
      throw new UnauthorizedException(AuthErrorMessage.INVALID_OTP);
    }
    if (user.emailVerified) {
      throw new ConflictException(
        AuthErrorMessage.REGISTRATION_ALREADY_COMPLETED,
      );
    }

    await this.otpService.verify(
      user.id,
      OtpPurpose.EMAIL_VERIFICATION,
      dto.otp,
    );
    user.emailVerified = true;
    await this.userRepository.save(user);

    const registrationToken =
      await this.authFlowSessionRepository.createRegistrationToken(user.id);
    return { registrationToken };
  }

  /** Bước 3: đặt mật khẩu, hoàn tất đăng ký và cấp token luôn. */
  async completeRegistration(
    dto: CompleteRegistrationDto,
  ): Promise<AuthSessionResponseDto> {
    const userId = await this.authFlowSessionRepository.getRegistrationToken(
      dto.registrationToken,
    );
    if (!userId) {
      throw new UnauthorizedException(
        AuthErrorMessage.REGISTRATION_SESSION_EXPIRED,
      );
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    user.pwdHash = await bcrypt.hash(dto.password, saltRounds);
    user.emailVerified = true;
    const saved = await this.userRepository.save(user);

    await this.rememberTrustedDevice(
      saved.id,
      dto.deviceFingerprint,
      dto.deviceName,
    );
    await this.authFlowSessionRepository.deleteRegistrationToken(
      dto.registrationToken,
    );

    const tokens = await this.tokenService.issueTokenPair(saved);
    return {
      status: LoginStatus.SUCCESS,
      user: toUserResponseDto(saved),
      ...tokens,
    };
  }

  /** Đổi accountRef tạm thành user thật, ném lỗi nếu vé đã hết hạn. */
  private async requireUserByAccountRef(accountRef: string): Promise<User> {
    const userId =
      await this.authFlowSessionRepository.getAccountRef(accountRef);
    if (!userId) {
      throw new UnauthorizedException(AuthErrorMessage.ACCOUNT_REF_EXPIRED);
    }
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    return user;
  }

  /** Ghi nhận thiết bị vào danh sách tin cậy (hoặc chỉ cập nhật lần dùng cuối nếu đã có). */
  private async rememberTrustedDevice(
    userId: number,
    deviceFingerprint: string,
    deviceName?: string,
  ): Promise<void> {
    const existing =
      await this.trustedDeviceRepository.findByUserAndFingerprint(
        userId,
        deviceFingerprint,
      );
    if (existing) {
      await this.trustedDeviceRepository.touchLastUsedAt(existing.id);
      return;
    }
    await this.trustedDeviceRepository.create({
      userId,
      deviceFingerprint,
      deviceName: deviceName ?? null,
      lastUsedAt: new Date(),
    });
  }

  /**
   * Mật khẩu ngẫu nhiên không ai biết, dùng tạm cho hồ sơ vừa tạo ở bước 1 - cột pwd_hash
   * là NOT NULL nhưng tài khoản chưa được phép đăng nhập cho tới khi đặt mật khẩu thật.
   */
  private hashUnusablePassword(): Promise<string> {
    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    return bcrypt.hash(randomBytes(32).toString('hex'), saltRounds);
  }

  private otpExpiresMinutes(): number {
    return Math.round(this.otpService.expiresSeconds() / 60);
  }

  async changePassword(
    userId: number,
    dto: ChangePasswordDto,
  ): Promise<TokenPair> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }

    const matches = await bcrypt.compare(dto.currentPassword, user.pwdHash);
    if (!matches) {
      throw new UnauthorizedException(
        AuthErrorMessage.CURRENT_PASSWORD_INCORRECT,
      );
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    user.pwdHash = await bcrypt.hash(dto.newPassword, saltRounds);
    await this.userRepository.save(user);

    // Vô hiệu mọi phiên (kể cả phiên hiện tại) qua cơ chế tokenVersion đã có, rồi cấp token mới
    // ngay cho phiên hiện tại - kết quả: chỉ phiên vừa đổi mật khẩu còn sống.
    await this.tokenService.invalidateAllSessions(userId);
    const refreshed = await this.userRepository.findById(userId);
    await this.emailService.sendPasswordChangedConfirmation(user.email);

    return this.tokenService.issueTokenPair(refreshed!);
  }

  async listTrustedDevices(
    userId: number,
  ): Promise<TrustedDeviceResponseDto[]> {
    const devices = await this.trustedDeviceRepository.findAllByUserId(userId);
    return devices.map(toTrustedDeviceResponseDto);
  }

  async revokeTrustedDevice(userId: number, deviceId: number): Promise<void> {
    const deleted = await this.trustedDeviceRepository.deleteForUser(
      deviceId,
      userId,
    );
    if (!deleted) {
      throw new NotFoundException(AuthErrorMessage.DEVICE_NOT_FOUND);
    }
  }

  async getMe(userId: number): Promise<UserResponseDto> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    return toUserResponseDto(user);
  }

  async updateUserRole(
    userId: number,
    role: UserRole,
  ): Promise<UserResponseDto> {
    const updated = await this.userRepository.updateRoleAndBumpVersion(
      userId,
      role,
    );
    if (!updated) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    await this.tokenService.syncTokenVersionCache(
      updated.id,
      updated.tokenVersion,
    );
    return toUserResponseDto(updated);
  }
}
