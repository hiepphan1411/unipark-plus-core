import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { UserRepository } from '../data-access/user.repository';
import { User } from '../data-access/user.entity';
import { UserRole, UserStatus } from '../util/auth.constants';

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
  user.createdAt = new Date();
  user.updatedAt = new Date();
  return Object.assign(user, overrides);
}

describe('AuthService', () => {
  let authService: AuthService;
  let userRepository: jest.Mocked<
    Pick<
      UserRepository,
      'findByEmail' | 'save' | 'findById' | 'updateRoleAndBumpVersion'
    >
  >;
  let tokenService: jest.Mocked<Pick<TokenService, 'syncTokenVersionCache'>>;

  beforeEach(() => {
    userRepository = {
      findByEmail: jest.fn(),
      save: jest.fn(),
      findById: jest.fn(),
      updateRoleAndBumpVersion: jest.fn(),
    };
    tokenService = {
      syncTokenVersionCache: jest.fn(),
    };

    const configService = {
      get: () => 4,
    } as unknown as ConfigService;

    authService = new AuthService(
      userRepository as unknown as UserRepository,
      tokenService as unknown as TokenService,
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

    it('creates a STUDENT with a hashed password and never leaks pwdHash', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      userRepository.save.mockImplementation((user) =>
        Promise.resolve(Object.assign(buildTestUser(), user)),
      );

      const result = await authService.register({
        email: 'new@test.com',
        password: 'password1',
      });

      expect(result.role).toBe(UserRole.STUDENT);
      expect(result).not.toHaveProperty('pwdHash');

      const savedUser = userRepository.save.mock.calls[0][0];
      expect(savedUser.pwdHash).not.toBe('password1');
      const matches = await bcrypt.compare('password1', savedUser.pwdHash);
      expect(matches).toBe(true);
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
