import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './feature/auth.controller';
import { AuthService } from './feature/auth.service';
import { TokenService } from './feature/token.service';
import { OtpService } from './feature/otp.service';
import { EmailService } from './feature/email.service';
import { AuthSeederService } from './feature/auth-seeder.service';
import { LocalStrategy } from './feature/local.strategy';
import { JwtStrategy } from './feature/jwt.strategy';
import { JwtRefreshStrategy } from './feature/jwt-refresh.strategy';
import { User } from './data-access/user.entity';
import { OtpCode } from './data-access/otp-code.entity';
import { TrustedDevice } from './data-access/trusted-device.entity';
import { UserRepository } from './data-access/user.repository';
import { TokenDenylistRepository } from './data-access/token-denylist.repository';
import { OtpCodeRepository } from './data-access/otp-code.repository';
import { TrustedDeviceRepository } from './data-access/trusted-device.repository';
import { LoginSessionRepository } from './data-access/login-session.repository';
import { AuthFlowSessionRepository } from './data-access/auth-flow-session.repository';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, OtpCode, TrustedDevice]),
    SystemModule,
    PassportModule,
    JwtModule.register({}),
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        transport: {
          host: configService.getOrThrow<string>('SMTP_HOST'),
          port: configService.getOrThrow<number>('SMTP_PORT'),
          secure: configService.get<number>('SMTP_PORT') === 465,
          auth: {
            user: configService.getOrThrow<string>('SMTP_USER'),
            pass: configService.getOrThrow<string>('SMTP_APP_PASSWORD'),
          },
        },
        defaults: {
          from: `"${configService.get<string>('SMTP_FROM_NAME') ?? 'UniPark+'}" <${configService.get<string>('SMTP_USER')}>`,
        },
      }),
    }),
    // Default lenient limit cho toàn bộ route auth; các endpoint dễ bị lạm dụng
    // (forgot-password, resend-verification-otp, login/verify-device-otp) override chặt hơn
    // qua @Throttle() ngay tại controller.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 20 }]),
    // AuthService.logout() hủy FCM token của thiết bị vừa đăng xuất. Chiều phụ thuộc chỉ một hướng:
    // NotificationModule không import AuthModule (tự đăng ký entity User để tránh phụ thuộc vòng).
    NotificationModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    OtpService,
    EmailService,
    AuthSeederService,
    UserRepository,
    TokenDenylistRepository,
    OtpCodeRepository,
    TrustedDeviceRepository,
    LoginSessionRepository,
    AuthFlowSessionRepository,
    LocalStrategy,
    JwtStrategy,
    JwtRefreshStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService, TokenService, UserRepository],
})
export class AuthModule {}
