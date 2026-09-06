import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { OtpService } from './otp.service';
import { EmailService } from './email.service';
import { UserRepository } from '../data-access/user.repository';
import { TrustedDeviceRepository } from '../data-access/trusted-device.repository';
import { LoginSessionRepository } from '../data-access/login-session.repository';
import { User } from '../data-access/user.entity';
import { TrustedDevice } from '../data-access/trusted-device.entity';
import {
  LoginStatus,
  OtpPurpose,
  UserRole,
  UserStatus,
} from '../util/auth.constants';

function buildTestUser(overrides: Partial<User> = {}): User {
  const user = new User();
  user.id = 1;
  user.userIdNumber = null;
  user.email = 'student@test.com';
  user.pwdHash = 'hashed';
  user.role = UserRole.STUDENT;
  user.status = UserStatus.ACTIVE;
  user.fullName = null;
  user.phoneNumber = null;
  user.tokenVersion = 0;
  user.reputationPoint = 0;
  user.isDelete = false;
  user.emailVerified = true;
  user.createdAt = new Date();
  user.updatedAt = new Date();
  return Object.assign(user, overrides);
}

function buildTrustedDevice(
  overrides: Partial<TrustedDevice> = {},
): TrustedDevice {
  return Object.assign(new TrustedDevice(), {
    id: 1,
    userId: 1,
    deviceFingerprint: 'device-fp-1',
    deviceName: 'Chrome trên Windows',
    lastUsedAt: new Date(),
    createdAt: new Date(),
    ...overrides,
  });
}

describe('AuthService', () => {
  let authService: AuthService;
  let userRepository: jest.Mocked<
    Pick<
      UserRepository,
      'findByEmail' | 'save' | 'findById' | 'updateRoleAndBumpVersion'
    >
  >;
  let trustedDeviceRepository: jest.Mocked<
    Pick<
      TrustedDeviceRepository,
      | 'findByUserAndFingerprint'
      | 'touchLastUsedAt'
      | 'create'
      | 'findAllByUserId'
      | 'deleteForUser'
    >
  >;
  let loginSessionRepository: jest.Mocked<
    Pick<LoginSessionRepository, 'create' | 'get' | 'delete'>
  >;
  let tokenService: jest.Mocked<
    Pick<
      TokenService,
      'syncTokenVersionCache' | 'issueTokenPair' | 'invalidateAllSessions'
    >
  >;
  let otpService: jest.Mocked<
    Pick<OtpService, 'generate' | 'verify' | 'expiresSeconds'>
  >;
  let emailService: jest.Mocked<
    Pick<
      EmailService,
      | 'sendEmailVerificationOtp'
      | 'sendPasswordResetOtp'
      | 'sendNewDeviceLoginOtp'
      | 'sendPasswordChangedConfirmation'
      | 'sendNewDeviceLoginAlert'
    >
  >;

  beforeEach(() => {
    userRepository = {
      findByEmail: jest.fn(),
      save: jest.fn(),
      findById: jest.fn(),
      updateRoleAndBumpVersion: jest.fn(),
    };
    trustedDeviceRepository = {
      findByUserAndFingerprint: jest.fn(),
      touchLastUsedAt: jest.fn(),
      create: jest.fn(),
      findAllByUserId: jest.fn(),
      deleteForUser: jest.fn(),
    };
    loginSessionRepository = {
      create: jest.fn(),
      get: jest.fn(),
      delete: jest.fn(),
    };
    tokenService = {
      syncTokenVersionCache: jest.fn(),
      issueTokenPair: jest.fn(),
      invalidateAllSessions: jest.fn(),
    };
    otpService = {
      generate: jest.fn().mockResolvedValue('123456'),
      verify: jest.fn().mockResolvedValue(undefined),
      expiresSeconds: jest.fn().mockReturnValue(600),
    };
    emailService = {
      sendEmailVerificationOtp: jest.fn(),
      sendPasswordResetOtp: jest.fn(),
      sendNewDeviceLoginOtp: jest.fn(),
      sendPasswordChangedConfirmation: jest.fn(),
      sendNewDeviceLoginAlert: jest.fn(),
    };

    const configService = {
      get: () => 4,
    } as unknown as ConfigService;

    authService = new AuthService(
      userRepository as unknown as UserRepository,
      trustedDeviceRepository as unknown as TrustedDeviceRepository,
      loginSessionRepository as unknown as LoginSessionRepository,
      tokenService as unknown as TokenService,
      otpService as unknown as OtpService,
      emailService as unknown as EmailService,
      configService,
    );
  });

  describe('register', () => {
    it('rejects an already-registered email', async () => {
      userRepository.findByEmail.mockResolvedValue(buildTestUser());

      await expect(
        authService.register({
          email: 'student@test.com',
          password: 'password1',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('creates a STUDENT with a hashed password, emailVerified=false, and sends a verification OTP', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      userRepository.save.mockImplementation((user) =>
        Promise.resolve(
          Object.assign(buildTestUser({ emailVerified: false }), user, {
            id: 1,
          }),
        ),
      );

      const result = await authService.register({
        email: 'new@test.com',
        password: 'password1',
      });

      expect(result.role).toBe(UserRole.STUDENT);
      expect(result.emailVerified).toBe(false);
      expect(result).not.toHaveProperty('pwdHash');

      const savedUser = userRepository.save.mock.calls[0][0];
      expect(savedUser.emailVerified).toBe(false);
      const matches = await bcrypt.compare('password1', savedUser.pwdHash);
      expect(matches).toBe(true);

      expect(otpService.generate).toHaveBeenCalledWith(
        expect.any(Number),
        OtpPurpose.EMAIL_VERIFICATION,
      );
      expect(emailService.sendEmailVerificationOtp).toHaveBeenCalledWith(
        'new@test.com',
        '123456',
      );
    });
  });

  describe('validateUserCredentials', () => {
    it('returns null for an unknown email', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      const result = await authService.validateUserCredentials(
        'ghost@test.com',
        'whatever',
      );
      expect(result).toBeNull();
    });

    it('returns null when the password does not match', async () => {
      const user = buildTestUser({
        pwdHash: await bcrypt.hash('correct-password', 4),
      });
      userRepository.findByEmail.mockResolvedValue(user);

      const result = await authService.validateUserCredentials(
        user.email,
        'wrong-password',
      );
      expect(result).toBeNull();
    });

    it('returns the user when the password matches', async () => {
      const user = buildTestUser({
        pwdHash: await bcrypt.hash('correct-password', 4),
      });
      userRepository.findByEmail.mockResolvedValue(user);

      const result = await authService.validateUserCredentials(
        user.email,
        'correct-password',
      );
      expect(result?.id).toBe(user.id);
    });
  });

  describe('login', () => {
    it('rejects login when the email has not been verified yet', async () => {
      const user = buildTestUser({ emailVerified: false });
      await expect(authService.login(user, 'device-fp-1')).rejects.toThrow(
        ForbiddenException,
      );
      expect(
        trustedDeviceRepository.findByUserAndFingerprint,
      ).not.toHaveBeenCalled();
    });

    it('issues tokens immediately for an already-trusted device', async () => {
      const user = buildTestUser();
      const device = buildTrustedDevice();
      trustedDeviceRepository.findByUserAndFingerprint.mockResolvedValue(
        device,
      );
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
      });

      const result = await authService.login(user, device.deviceFingerprint);

      expect(result.status).toBe(LoginStatus.SUCCESS);
      expect(result.tokens?.accessToken).toBe('access');
      expect(trustedDeviceRepository.touchLastUsedAt).toHaveBeenCalledWith(
        device.id,
      );
      expect(otpService.generate).not.toHaveBeenCalled();
    });

    it('requires an OTP and does not issue tokens for an unrecognized device', async () => {
      const user = buildTestUser();
      trustedDeviceRepository.findByUserAndFingerprint.mockResolvedValue(null);
      loginSessionRepository.create.mockResolvedValue('login-session-id');

      const result = await authService.login(
        user,
        'new-device-fp',
        'iPhone 15',
      );

      expect(result.status).toBe(LoginStatus.NEW_DEVICE_OTP_REQUIRED);
      expect(result.loginSessionId).toBe('login-session-id');
      expect(result.tokens).toBeUndefined();
      expect(otpService.generate).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.NEW_DEVICE_LOGIN,
      );
      expect(emailService.sendNewDeviceLoginOtp).toHaveBeenCalledWith(
        user.email,
        '123456',
      );
      expect(tokenService.issueTokenPair).not.toHaveBeenCalled();
    });
  });

  describe('verifyDeviceLoginOtp', () => {
    it('throws when the login session does not exist or has expired', async () => {
      loginSessionRepository.get.mockResolvedValue(null);
      await expect(
        authService.verifyDeviceLoginOtp('missing-session', '123456'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('trusts the device, issues tokens, and sends a new-device alert on success', async () => {
      const user = buildTestUser();
      loginSessionRepository.get.mockResolvedValue({
        userId: user.id,
        deviceFingerprint: 'new-device-fp',
        deviceName: 'iPhone 15',
      });
      userRepository.findById.mockResolvedValue(user);
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
      });

      const tokens = await authService.verifyDeviceLoginOtp(
        'session-id',
        '123456',
      );

      expect(otpService.verify).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.NEW_DEVICE_LOGIN,
        '123456',
      );
      expect(trustedDeviceRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: user.id,
          deviceFingerprint: 'new-device-fp',
        }),
      );
      expect(loginSessionRepository.delete).toHaveBeenCalledWith('session-id');
      expect(emailService.sendNewDeviceLoginAlert).toHaveBeenCalled();
      expect(tokens.accessToken).toBe('access');
    });
  });

  describe('verifyEmail', () => {
    it('throws when the email does not belong to any user', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      await expect(
        authService.verifyEmail({ email: 'ghost@test.com', otp: '123456' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('is a no-op when the email is already verified', async () => {
      userRepository.findByEmail.mockResolvedValue(
        buildTestUser({ emailVerified: true }),
      );
      await authService.verifyEmail({
        email: 'student@test.com',
        otp: '123456',
      });
      expect(otpService.verify).not.toHaveBeenCalled();
    });

    it('marks the user verified after a correct OTP', async () => {
      const user = buildTestUser({ emailVerified: false });
      userRepository.findByEmail.mockResolvedValue(user);

      await authService.verifyEmail({ email: user.email, otp: '123456' });

      expect(otpService.verify).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.EMAIL_VERIFICATION,
        '123456',
      );
      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ emailVerified: true }),
      );
    });
  });

  describe('forgotPassword', () => {
    it('does nothing (no OTP, no email) when the email does not exist', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      await authService.forgotPassword('ghost@test.com');
      expect(otpService.generate).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it('generates and emails a PASSWORD_RESET OTP when the email exists', async () => {
      const user = buildTestUser();
      userRepository.findByEmail.mockResolvedValue(user);

      await authService.forgotPassword(user.email);

      expect(otpService.generate).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.PASSWORD_RESET,
      );
      expect(emailService.sendPasswordResetOtp).toHaveBeenCalledWith(
        user.email,
        '123456',
      );
    });
  });

  describe('resetPassword', () => {
    it('throws the same generic error as a wrong OTP when the email does not exist', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      await expect(
        authService.resetPassword({
          email: 'ghost@test.com',
          otp: '123456',
          newPassword: 'newpassword1',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('updates the password and revokes every existing session on success', async () => {
      const user = buildTestUser();
      userRepository.findByEmail.mockResolvedValue(user);

      await authService.resetPassword({
        email: user.email,
        otp: '123456',
        newPassword: 'newpassword1',
      });

      expect(otpService.verify).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.PASSWORD_RESET,
        '123456',
      );
      const savedUser = userRepository.save.mock.calls[0][0];
      const matches = await bcrypt.compare('newpassword1', savedUser.pwdHash);
      expect(matches).toBe(true);
      expect(tokenService.invalidateAllSessions).toHaveBeenCalledWith(user.id);
      expect(emailService.sendPasswordChangedConfirmation).toHaveBeenCalledWith(
        user.email,
      );
    });
  });

  describe('changePassword', () => {
    it('rejects a wrong current password without changing anything', async () => {
      const user = buildTestUser({
        pwdHash: await bcrypt.hash('correct-password', 4),
      });
      userRepository.findById.mockResolvedValue(user);

      await expect(
        authService.changePassword(user.id, {
          currentPassword: 'wrong-password',
          newPassword: 'newpassword1',
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(userRepository.save).not.toHaveBeenCalled();
      expect(tokenService.invalidateAllSessions).not.toHaveBeenCalled();
    });

    it('updates the password, revokes other sessions, and re-issues a token pair for the current one', async () => {
      const user = buildTestUser({
        pwdHash: await bcrypt.hash('correct-password', 4),
      });
      userRepository.findById.mockResolvedValueOnce(user);
      const refreshedUser = buildTestUser({
        tokenVersion: user.tokenVersion + 1,
      });
      userRepository.findById.mockResolvedValueOnce(refreshedUser);
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });

      const tokens = await authService.changePassword(user.id, {
        currentPassword: 'correct-password',
        newPassword: 'newpassword1',
      });

      expect(tokenService.invalidateAllSessions).toHaveBeenCalledWith(user.id);
      expect(tokenService.issueTokenPair).toHaveBeenCalledWith(refreshedUser);
      expect(emailService.sendPasswordChangedConfirmation).toHaveBeenCalledWith(
        user.email,
      );
      expect(tokens.accessToken).toBe('new-access');
    });
  });

  describe('trusted devices', () => {
    it("throws NotFoundException when revoking a device that is not the user's own", async () => {
      trustedDeviceRepository.deleteForUser.mockResolvedValue(false);
      await expect(authService.revokeTrustedDevice(1, 999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('lists the trusted devices for a user', async () => {
      trustedDeviceRepository.findAllByUserId.mockResolvedValue([
        buildTrustedDevice(),
      ]);
      const result = await authService.listTrustedDevices(1);
      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty('deviceFingerprint');
    });
  });

  describe('getMe', () => {
    it('throws NotFoundException when the user no longer exists', async () => {
      userRepository.findById.mockResolvedValue(null);
      await expect(authService.getMe(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateUserRole', () => {
    it('bumps the Redis tokenVersion cache after a role change', async () => {
      const updated = buildTestUser({
        role: UserRole.ADMIN,
        tokenVersion: 1,
      });
      userRepository.updateRoleAndBumpVersion.mockResolvedValue(updated);

      const result = await authService.updateUserRole(
        updated.id,
        UserRole.ADMIN,
      );

      expect(result.role).toBe(UserRole.ADMIN);
      expect(tokenService.syncTokenVersionCache).toHaveBeenCalledWith(
        updated.id,
        1,
      );
    });

    it('throws NotFoundException for a non-existent user', async () => {
      userRepository.updateRoleAndBumpVersion.mockResolvedValue(null);
      await expect(
        authService.updateUserRole(999, UserRole.ADMIN),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
