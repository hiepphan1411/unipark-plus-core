import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { TokenService } from './token.service';
import { OtpService } from './otp.service';
import { EmailService } from './email.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { UserRepository } from '../data-access/user.repository';
import { TrustedDeviceRepository } from '../data-access/trusted-device.repository';
import { LoginSessionRepository } from '../data-access/login-session.repository';
import { AuthFlowSessionRepository } from '../data-access/auth-flow-session.repository';
import { User } from '../data-access/user.entity';
import { TrustedDevice } from '../data-access/trusted-device.entity';
import {
  AuthErrorMessage,
  Gender,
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
  user.gender = null;
  user.dateOfBirth = null;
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
      | 'findByEmail'
      | 'findByEmailInsensitive'
      | 'save'
      | 'findById'
      | 'updateRoleAndBumpVersion'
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
  let authFlowSessionRepository: jest.Mocked<
    Pick<
      AuthFlowSessionRepository,
      | 'createAccountRef'
      | 'getAccountRef'
      | 'deleteAccountRef'
      | 'createRegistrationToken'
      | 'getRegistrationToken'
      | 'deleteRegistrationToken'
    >
  >;
  let tokenService: jest.Mocked<
    Pick<
      TokenService,
      | 'syncTokenVersionCache'
      | 'issueTokenPair'
      | 'invalidateAllSessions'
      | 'revokeRefreshToken'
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
  let notificationService: jest.Mocked<
    Pick<NotificationService, 'removeToken'>
  >;

  beforeEach(() => {
    userRepository = {
      findByEmail: jest.fn(),
      findByEmailInsensitive: jest.fn(),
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
    authFlowSessionRepository = {
      createAccountRef: jest.fn().mockResolvedValue('account-ref-1'),
      getAccountRef: jest.fn(),
      deleteAccountRef: jest.fn(),
      createRegistrationToken: jest
        .fn()
        .mockResolvedValue('registration-token-1'),
      getRegistrationToken: jest.fn(),
      deleteRegistrationToken: jest.fn(),
    };
    tokenService = {
      syncTokenVersionCache: jest.fn(),
      issueTokenPair: jest.fn(),
      invalidateAllSessions: jest.fn(),
      revokeRefreshToken: jest.fn(),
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
    notificationService = {
      removeToken: jest.fn().mockResolvedValue(true),
    };

    const configService = {
      get: () => 4,
    } as unknown as ConfigService;

    const settingsService = { getNumber: jest.fn().mockResolvedValue(100) };
    authService = new AuthService(
      userRepository as unknown as UserRepository,
      trustedDeviceRepository as unknown as TrustedDeviceRepository,
      loginSessionRepository as unknown as LoginSessionRepository,
      authFlowSessionRepository as unknown as AuthFlowSessionRepository,
      tokenService as unknown as TokenService,
      otpService as unknown as OtpService,
      emailService as unknown as EmailService,
      notificationService as unknown as NotificationService,
      configService,
      settingsService as unknown as SystemSettingsService,
    );
  });

  describe('logout', () => {
    it('hủy FCM token của thiết bị rồi mới thu hồi refresh token', async () => {
      await authService.logout(1, 'raw-refresh-token', 'fcm-token-1');

      expect(notificationService.removeToken).toHaveBeenCalledWith(
        1,
        'fcm-token-1',
      );
      expect(tokenService.revokeRefreshToken).toHaveBeenCalledWith(
        'raw-refresh-token',
      );
      // Thứ tự quan trọng: hủy token push trước, nếu ngược lại máy vừa đăng xuất vẫn nhận push.
      const removeOrder =
        notificationService.removeToken.mock.invocationCallOrder[0];
      const revokeOrder =
        tokenService.revokeRefreshToken.mock.invocationCallOrder[0];
      expect(removeOrder).toBeLessThan(revokeOrder);
    });

    it('bỏ qua bước hủy push khi client không gửi fcmToken', async () => {
      await authService.logout(1, 'raw-refresh-token');

      expect(notificationService.removeToken).not.toHaveBeenCalled();
      expect(tokenService.revokeRefreshToken).toHaveBeenCalledWith(
        'raw-refresh-token',
      );
    });

    it('không gọi revoke khi request không mang refresh token', async () => {
      await authService.logout(1, null, 'fcm-token-1');

      expect(notificationService.removeToken).toHaveBeenCalledWith(
        1,
        'fcm-token-1',
      );
      expect(tokenService.revokeRefreshToken).not.toHaveBeenCalled();
    });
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
    it('từ chối tài khoản đã bị khóa với mã ACCOUNT_LOCKED', async () => {
      const user = buildTestUser({ status: UserStatus.LOCKED });
      await expect(authService.login(user, 'device-fp-1')).rejects.toThrow(
        AuthErrorMessage.ACCOUNT_LOCKED,
      );
      expect(tokenService.issueTokenPair).not.toHaveBeenCalled();
    });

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
  // ============================================================
  // Luồng quên mật khẩu và đăng ký nhiều bước của mobile
  // ============================================================

  describe('lookupAccounts', () => {
    it('returns an empty list without leaking anything for an unknown email', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(null);

      const result = await authService.lookupAccounts('unknown@test.com');

      expect(result.accounts).toEqual([]);
      expect(authFlowSessionRepository.createAccountRef).not.toHaveBeenCalled();
    });

    it('masks the email and returns an opaque ref instead of the user id', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(
        buildTestUser({ email: 'an.nguyen@student.iuh.edu.vn' }),
      );

      const result = await authService.lookupAccounts(
        'AN.NGUYEN@student.iuh.edu.vn',
      );

      expect(result.accounts).toHaveLength(1);
      expect(result.accounts[0].maskedEmail).toBe('an***en@student.iuh.edu.vn');
      expect(result.accounts[0].accountRef).toBe('account-ref-1');
      expect(result.accounts[0]).not.toHaveProperty('id');
    });

    it('skips soft-deleted accounts', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(
        buildTestUser({ isDelete: true }),
      );

      const result = await authService.lookupAccounts('student@test.com');

      expect(result.accounts).toEqual([]);
    });
  });

  describe('completePasswordReset', () => {
    const resetDto = {
      accountRef: 'account-ref-1',
      otp: '123456',
      newPassword: 'NewPassw0rd!23',
      deviceFingerprint: 'device-fp-1',
      deviceName: 'iPhone của An',
    };

    it('rejects an expired accountRef before touching the password', async () => {
      authFlowSessionRepository.getAccountRef.mockResolvedValue(null);

      await expect(authService.completePasswordReset(resetDto)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(otpService.verify).not.toHaveBeenCalled();
      expect(userRepository.save).not.toHaveBeenCalled();
    });

    it('revokes every old session and trusts the current device', async () => {
      const user = buildTestUser();
      authFlowSessionRepository.getAccountRef.mockResolvedValue(user.id);
      userRepository.findById.mockResolvedValue(user);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(value),
      );
      trustedDeviceRepository.findByUserAndFingerprint.mockResolvedValue(null);
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
      });

      const result = await authService.completePasswordReset(resetDto);

      expect(otpService.verify).toHaveBeenCalledWith(
        user.id,
        OtpPurpose.PASSWORD_RESET,
        resetDto.otp,
      );
      expect(tokenService.invalidateAllSessions).toHaveBeenCalledWith(user.id);
      expect(trustedDeviceRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ deviceFingerprint: 'device-fp-1' }),
      );
      expect(authFlowSessionRepository.deleteAccountRef).toHaveBeenCalledWith(
        resetDto.accountRef,
      );
      expect(emailService.sendPasswordChangedConfirmation).toHaveBeenCalled();
      expect(result.status).toBe(LoginStatus.SUCCESS);
      expect(result.accessToken).toBe('access');
    });

    it('reuses an existing trusted device instead of creating a duplicate', async () => {
      const user = buildTestUser();
      authFlowSessionRepository.getAccountRef.mockResolvedValue(user.id);
      userRepository.findById.mockResolvedValue(user);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(value),
      );
      trustedDeviceRepository.findByUserAndFingerprint.mockResolvedValue(
        buildTrustedDevice(),
      );
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
      });

      await authService.completePasswordReset(resetDto);

      expect(trustedDeviceRepository.create).not.toHaveBeenCalled();
      expect(trustedDeviceRepository.touchLastUsedAt).toHaveBeenCalledWith(1);
    });
  });

  describe('startRegistration', () => {
    const registrationDto = {
      email: 'An.Nguyen@student.iuh.edu.vn',
      fullName: '  Nguyễn Văn An  ',
      gender: Gender.MALE,
      dateOfBirth: '2004-05-17',
    };

    it('rejects an email that is already registered and verified', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(
        buildTestUser({ emailVerified: true }),
      );

      await expect(
        authService.startRegistration(registrationDto),
      ).rejects.toThrow(ConflictException);
      expect(emailService.sendEmailVerificationOtp).not.toHaveBeenCalled();
    });

    it('creates a profile with a lowercased email and sends the OTP', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(null);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(Object.assign(value, { id: 7 })),
      );

      const result = await authService.startRegistration(registrationDto);

      const saved = userRepository.save.mock.calls[0][0];
      expect(saved.email).toBe('an.nguyen@student.iuh.edu.vn');
      expect(saved.fullName).toBe('Nguyễn Văn An');
      expect(saved.gender).toBe(Gender.MALE);
      expect(saved.dateOfBirth).toBe('2004-05-17');
      expect(saved.emailVerified).toBe(false);
      expect(saved.pwdHash).toBeTruthy();
      expect(emailService.sendEmailVerificationOtp).toHaveBeenCalledWith(
        'an.nguyen@student.iuh.edu.vn',
        '123456',
      );
      expect(result.maskedEmail).toBe('an***en@student.iuh.edu.vn');
      expect(result.expiresInMinutes).toBe(10);
    });

    it('lets an unverified profile be filled in again instead of blocking the email', async () => {
      const abandoned = buildTestUser({
        id: 5,
        emailVerified: false,
        fullName: 'Tên gõ nhầm',
      });
      userRepository.findByEmailInsensitive.mockResolvedValue(abandoned);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(value),
      );

      await authService.startRegistration(registrationDto);

      const saved = userRepository.save.mock.calls[0][0];
      expect(saved.id).toBe(5);
      expect(saved.fullName).toBe('Nguyễn Văn An');
    });
  });

  describe('verifyRegistrationOtp', () => {
    it('hides whether the email exists behind the same OTP error', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(null);

      await expect(
        authService.verifyRegistrationOtp({
          email: 'unknown@test.com',
          otp: '123456',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('marks the email verified and hands back a registration token', async () => {
      const user = buildTestUser({ emailVerified: false });
      userRepository.findByEmailInsensitive.mockResolvedValue(user);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(value),
      );

      const result = await authService.verifyRegistrationOtp({
        email: user.email,
        otp: '123456',
      });

      expect(user.emailVerified).toBe(true);
      expect(result.registrationToken).toBe('registration-token-1');
    });

    it('refuses to restart a registration that is already complete', async () => {
      userRepository.findByEmailInsensitive.mockResolvedValue(
        buildTestUser({ emailVerified: true }),
      );

      await expect(
        authService.verifyRegistrationOtp({
          email: 'student@test.com',
          otp: '123456',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('completeRegistration', () => {
    const completeDto = {
      registrationToken: 'registration-token-1',
      password: 'Passw0rd!23',
      deviceFingerprint: 'device-fp-1',
    };

    it('rejects an expired registration token', async () => {
      authFlowSessionRepository.getRegistrationToken.mockResolvedValue(null);

      await expect(
        authService.completeRegistration(completeDto),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('stores a hashed password, trusts the device and returns a session', async () => {
      const user = buildTestUser({ emailVerified: true });
      authFlowSessionRepository.getRegistrationToken.mockResolvedValue(user.id);
      userRepository.findById.mockResolvedValue(user);
      userRepository.save.mockImplementation((value: User) =>
        Promise.resolve(value),
      );
      trustedDeviceRepository.findByUserAndFingerprint.mockResolvedValue(null);
      tokenService.issueTokenPair.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
      });

      const result = await authService.completeRegistration(completeDto);

      expect(user.pwdHash).not.toBe(completeDto.password);
      await expect(
        bcrypt.compare(completeDto.password, user.pwdHash),
      ).resolves.toBe(true);
      expect(trustedDeviceRepository.create).toHaveBeenCalled();
      expect(
        authFlowSessionRepository.deleteRegistrationToken,
      ).toHaveBeenCalledWith(completeDto.registrationToken);
      expect(result.status).toBe(LoginStatus.SUCCESS);
      expect(result.user.email).toBe(user.email);
    });
  });
});
