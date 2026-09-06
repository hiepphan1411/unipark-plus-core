import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UserRepository } from '../data-access/user.repository';
import { TrustedDeviceRepository } from '../data-access/trusted-device.repository';
import { LoginSessionRepository } from '../data-access/login-session.repository';
import { TokenService, TokenPair } from './token.service';
import { OtpService } from './otp.service';
import { EmailService } from './email.service';
import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';
import { RegisterDto } from '../dto/register.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { VerifyEmailDto } from '../dto/verify-email.dto';
import { TrustedDeviceResponseDto } from '../dto/trusted-device-response.dto';
import {
  toTrustedDeviceResponseDto,
  toUserResponseDto,
} from '../util/auth.mapper';
import {
  AUTH_MODULE_NAME,
  AuthErrorMessage,
  LoginStatus,
  OtpPurpose,
  UserRole,
} from '../util/auth.constants';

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
    private readonly tokenService: TokenService,
    private readonly otpService: OtpService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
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

    const saved = await this.userRepository.save(user);

    const otp = await this.otpService.generate(
      saved.id,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await this.emailService.sendEmailVerificationOtp(saved.email, otp);

    return toUserResponseDto(saved);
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
    if (!user.emailVerified) {
      throw new ForbiddenException(AuthErrorMessage.EMAIL_NOT_VERIFIED);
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
