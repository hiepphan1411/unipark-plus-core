import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UserRepository } from '../data-access/user.repository';
import { User } from '../data-access/user.entity';
import { UserRole } from '../util/auth.constants';

@Injectable()
export class AuthSeederService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthSeederService.name);

  constructor(
    private readonly userRepository: UserRepository,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    this.logger.log('Checking default master accounts...');
    await this.seedDefaultAccounts();
  }

  private async seedDefaultAccounts() {
    const defaultAccounts = [
      {
        email: 'master',
        hoTen: 'Master Admin',
        role: UserRole.ADMIN,
        passwordRaw: '@Master123',
      },
      {
        email: 'master@unipark.edu.vn',
        hoTen: 'Master Admin',
        role: UserRole.ADMIN,
        passwordRaw: '@Master123',
      },
      // Tài khoản bảo vệ dùng thử màn trực bãi trên Web Admin
      {
        email: 'user',
        hoTen: 'Bảo vệ trực bãi',
        role: UserRole.SECURITY,
        passwordRaw: '@User123',
      },
    ];

    const saltRounds =
      Number(this.configService.get<number>('BCRYPT_SALT_ROUNDS')) || 10;

    for (const { passwordRaw, ...account } of defaultAccounts) {
      try {
        const existing = await this.userRepository.findByEmail(account.email);
        if (!existing) {
          const passwordHash = await bcrypt.hash(passwordRaw, saltRounds);
          const user = new User();
          user.email = account.email;
          user.pwdHash = passwordHash;
          user.role = account.role;
          user.fullName = account.hoTen;
          user.phoneNumber = '0900000000';
          user.reputationPoint = 100;
          // Tài khoản bootstrap: bỏ qua bước xác thực email OTP, không thì không ai đăng nhập được lần đầu.
          user.emailVerified = true;

          await this.userRepository.save(user);
          this.logger.log(
            `>>> Default user [${account.email}] SEEDED SUCCESSFULLY! (Role: ${account.role})`,
          );
        } else {
          this.logger.log(
            `Default user [${account.email}] already exists in DB (ID: ${existing.id}).`,
          );
        }
      } catch (error) {
        this.logger.error(
          `Failed to seed default user [${account.email}]: ${(error as Error).message}`,
        );
      }
    }
  }
}
