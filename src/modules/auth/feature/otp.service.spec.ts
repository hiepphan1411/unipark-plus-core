import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpService } from './otp.service';
import { OtpCodeRepository } from '../data-access/otp-code.repository';
import { OtpCode } from '../data-access/otp-code.entity';
import { AuthErrorMessage, OtpPurpose } from '../util/auth.constants';

const TEST_ENV: Record<string, number | string> = {
  OTP_HASH_SECRET: 'test-otp-secret',
  OTP_EXPIRES_MINUTES: 10,
  OTP_MAX_ATTEMPTS: 5,
};

describe('OtpService', () => {
  let otpService: OtpService;
  let store: Map<number, OtpCode>;
  let nextId: number;
  let otpCodeRepository: jest.Mocked<
    Pick<
      OtpCodeRepository,
      'create' | 'findLatestActive' | 'save' | 'invalidateAllActive'
    >
  >;

  beforeEach(() => {
    store = new Map();
    nextId = 1;

    otpCodeRepository = {
      create: jest.fn((data: Partial<OtpCode>) => {
        const entity = Object.assign(new OtpCode(), {
          id: nextId++,
          ...data,
        });
        store.set(entity.id, entity);
        return Promise.resolve(entity);
      }),
      findLatestActive: jest.fn((userId: number, purpose: OtpPurpose) => {
        const candidates = [...store.values()].filter(
          (o) => o.userId === userId && o.purpose === purpose && !o.used,
        );
        candidates.sort((a, b) => b.id - a.id);
        return Promise.resolve(candidates[0] ?? null);
      }),
      save: jest.fn((otp: OtpCode) => {
        store.set(otp.id, otp);
        return Promise.resolve(otp);
      }),
      invalidateAllActive: jest.fn((userId: number, purpose: OtpPurpose) => {
        for (const otp of store.values()) {
          if (otp.userId === userId && otp.purpose === purpose && !otp.used) {
            otp.used = true;
          }
        }
        return Promise.resolve();
      }),
    };

    const configService = {
      get: (key: string) => TEST_ENV[key],
      getOrThrow: (key: string) => TEST_ENV[key] as string,
    } as unknown as ConfigService;

    otpService = new OtpService(
      otpCodeRepository as unknown as OtpCodeRepository,
      configService,
    );
  });

  it('verifies successfully with the exact OTP just generated', async () => {
    const otp = await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);
    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, otp),
    ).resolves.toBeUndefined();
  });

  it('rejects a wrong OTP', async () => {
    await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);
    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, '000000'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('cannot be reused after a successful verification', async () => {
    const otp = await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);
    await otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, otp);

    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, otp),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('locks the OTP out after 5 consecutive wrong attempts, even with the correct code afterwards', async () => {
    const otp = await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);

    for (let i = 0; i < 4; i++) {
      await expect(
        otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, '000000'),
      ).rejects.toThrow(AuthErrorMessage.INVALID_OTP);
    }
    // 5th wrong attempt -> locked
    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, '000000'),
    ).rejects.toThrow(AuthErrorMessage.OTP_LOCKED);

    // Even the real OTP is now rejected - it was invalidated by the lockout.
    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, otp),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an expired OTP even if the code is correct', async () => {
    const otp = await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);
    const record = [...store.values()][0];
    record.expiresAt = new Date(Date.now() - 1000);

    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, otp),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('invalidates the previous OTP when a new one is generated for the same purpose (resend)', async () => {
    const firstOtp = await otpService.generate(
      1,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await otpService.generate(1, OtpPurpose.EMAIL_VERIFICATION);

    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, firstOtp),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('keeps OTPs for different purposes independent from one another', async () => {
    const emailOtp = await otpService.generate(
      1,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await otpService.generate(1, OtpPurpose.PASSWORD_RESET);

    await expect(
      otpService.verify(1, OtpPurpose.EMAIL_VERIFICATION, emailOtp),
    ).resolves.toBeUndefined();
  });

  it('keeps OTPs for different users independent from one another', async () => {
    const otpUser1 = await otpService.generate(
      1,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await otpService.generate(2, OtpPurpose.EMAIL_VERIFICATION);

    await expect(
      otpService.verify(2, OtpPurpose.EMAIL_VERIFICATION, otpUser1),
    ).rejects.toThrow(UnauthorizedException);
  });
});
