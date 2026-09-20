import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { OtpCodeRepository } from '../data-access/otp-code.repository';
import {
  AuthErrorMessage,
  DEFAULT_OTP_EXPIRES_MINUTES,
  DEFAULT_OTP_MAX_ATTEMPTS,
  OtpPurpose,
} from '../util/auth.constants';

// Tập trung toàn bộ logic sinh/băm/xác thực OTP cho cả 3 purpose (EMAIL_VERIFICATION,
// PASSWORD_RESET, NEW_DEVICE_LOGIN) - dùng chung 1 nơi duy nhất, không lặp lại ở AuthService.
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly otpCodeRepository: OtpCodeRepository,
    private readonly configService: ConfigService,
  ) {}

  async generate(userId: number, purpose: OtpPurpose): Promise<string> {
    // Vô hiệu OTP cũ cùng purpose trước khi sinh mã mới, tránh có nhiều OTP "sống" cùng lúc.
    await this.otpCodeRepository.invalidateAllActive(userId, purpose);

    const otp = this.generateNumericOtp();
    const codeHash = this.hashOtp(userId, purpose, otp);
    const expiresAt = new Date(Date.now() + this.expiresMinutes() * 60_000);

    await this.otpCodeRepository.create({
      userId,
      purpose,
      codeHash,
      expiresAt,
      attemptCount: 0,
      used: false,
    });

    if (this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.warn(
        `[DEV] Generated OTP for userId=${userId} (${purpose}): ${otp}`,
      );
    }

    return otp;
  }

  async verify(
    userId: number,
    purpose: OtpPurpose,
    plainOtp: string,
  ): Promise<void> {
    const record = await this.otpCodeRepository.findLatestActive(
      userId,
      purpose,
    );
    if (!record) {
      throw new UnauthorizedException(AuthErrorMessage.INVALID_OTP);
    }

    if (record.expiresAt.getTime() < Date.now()) {
      record.used = true;
      await this.otpCodeRepository.save(record);
      throw new UnauthorizedException(AuthErrorMessage.INVALID_OTP);
    }

    const maxAttempts = this.maxAttempts();
    if (record.attemptCount >= maxAttempts) {
      throw new UnauthorizedException(AuthErrorMessage.OTP_LOCKED);
    }

    const expectedHash = this.hashOtp(userId, purpose, plainOtp);
    if (!this.safeCompareHex(expectedHash, record.codeHash)) {
      record.attemptCount += 1;
      const lockedOut = record.attemptCount >= maxAttempts;
      if (lockedOut) {
        record.used = true; // khoá hẳn OTP này, bắt buộc phải gửi lại mã mới
      }
      await this.otpCodeRepository.save(record);
      throw new UnauthorizedException(
        lockedOut ? AuthErrorMessage.OTP_LOCKED : AuthErrorMessage.INVALID_OTP,
      );
    }

    record.used = true;
    await this.otpCodeRepository.save(record);
  }

  expiresSeconds(): number {
    return this.expiresMinutes() * 60;
  }

  private generateNumericOtp(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private hashOtp(userId: number, purpose: OtpPurpose, otp: string): string {
    const secret = this.configService.getOrThrow<string>('OTP_HASH_SECRET');
    return createHmac('sha256', secret)
      .update(`${purpose}:${userId}:${otp}`)
      .digest('hex');
  }

  // Cả 2 chuỗi luôn là hex digest SHA-256 (64 ký tự) nên độ dài luôn bằng nhau - timingSafeEqual
  // dùng được trực tiếp mà không rò rỉ thông tin qua timing attack.
  private safeCompareHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length) {
      return false;
    }
    return timingSafeEqual(bufA, bufB);
  }

  private expiresMinutes(): number {
    return (
      this.configService.get<number>('OTP_EXPIRES_MINUTES') ??
      DEFAULT_OTP_EXPIRES_MINUTES
    );
  }

  private maxAttempts(): number {
    return (
      this.configService.get<number>('OTP_MAX_ATTEMPTS') ??
      DEFAULT_OTP_MAX_ATTEMPTS
    );
  }
}
