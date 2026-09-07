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
    await this.seedDefaultMasterUser();
  }

  private async seedDefaultMasterUser() {
    const defaultAccounts = [
      { email: 'master', hoTen: 'Master Admin' },
      { email: 'master@unipark.edu.vn', hoTen: 'Master Admin' },
    ];

    const passwordRaw = '@Master123';
    const saltRounds =
      Number(this.configService.get<number>('BCRYPT_SALT_ROUNDS')) || 10;

    for (const account of defaultAccounts) {
      try {
        const existing = await this.userRepository.findByEmail(account.email);
        if (!existing) {
          const passwordHash = await bcrypt.hash(passwordRaw, saltRounds);
          const user = new User();
          user.email = account.email;
          user.pwdHash = passwordHash;
          user.role = UserRole.ADMIN;
          user.fullName = account.hoTen;
          user.phoneNumber = '0900000000';
          user.reputationPoint = 100;
          // Tài khoản bootstrap: bỏ qua bước xác thực email OTP, không thì không ai đăng nhập được lần đầu.
          user.emailVerified = true;

          await this.userRepository.save(user);
          this.logger.log(
            `>>> Default user [${account.email}] SEEDED SUCCESSFULLY! (Role: ADMIN, Pass: ${passwordRaw})`,
          );
        } else {
          if (!existing.emailVerified) {
            existing.emailVerified = true;
            await this.userRepository.save(existing);
            this.logger.log(
              `Default user [${account.email}] emailVerified updated to true.`,
            );
          } else {
            this.logger.log(
              `Default user [${account.email}] already exists in DB (ID: ${existing.id}).`,
            );
          }
        }
      } catch (error) {
        this.logger.error(
          `Failed to seed default user [${account.email}]: ${(error as Error).message}`,
        );
      }
    }
  }
}
