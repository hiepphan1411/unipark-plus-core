import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import {
  buildNewDeviceLoginAlertEmailHtml,
  buildOtpEmailHtml,
  buildPasswordChangedEmailHtml,
} from '../util/email-templates';
import { DEFAULT_OTP_EXPIRES_MINUTES } from '../util/auth.constants';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
  ) {}

  sendEmailVerificationOtp(to: string, otp: string): Promise<void> {
    return this.send(
      to,
      'Xác thực email UniPark+',
      buildOtpEmailHtml({
        heading: 'Xác thực email của bạn',
        introText:
          'Cảm ơn bạn đã đăng ký UniPark+. Nhập mã bên dưới để xác thực email:',
        otp,
        expiresMinutes: this.otpExpiresMinutes(),
      }),
    );
  }

  sendPasswordResetOtp(to: string, otp: string): Promise<void> {
    return this.send(
      to,
      'Mã OTP đặt lại mật khẩu UniPark+',
      buildOtpEmailHtml({
        heading: 'Đặt lại mật khẩu',
        introText:
          'Bạn vừa yêu cầu đặt lại mật khẩu. Nhập mã bên dưới để tiếp tục:',
        otp,
        expiresMinutes: this.otpExpiresMinutes(),
      }),
    );
  }

  sendNewDeviceLoginOtp(to: string, otp: string): Promise<void> {
    return this.send(
      to,
      'Xác thực đăng nhập thiết bị mới - UniPark+',
      buildOtpEmailHtml({
        heading: 'Xác thực thiết bị mới',
        introText:
          'Có một lượt đăng nhập từ thiết bị chưa được ghi nhận. Nhập mã bên dưới để xác nhận đây là bạn:',
        otp,
        expiresMinutes: this.otpExpiresMinutes(),
      }),
    );
  }

  sendPasswordChangedConfirmation(to: string): Promise<void> {
    return this.send(
      to,
      'Mật khẩu UniPark+ đã được thay đổi',
      buildPasswordChangedEmailHtml(),
    );
  }

  sendNewDeviceLoginAlert(
    to: string,
    params: { deviceName: string | null; loginAt: Date },
  ): Promise<void> {
    return this.send(
      to,
      'Cảnh báo: đăng nhập từ thiết bị mới - UniPark+',
      buildNewDeviceLoginAlertEmailHtml(params),
    );
  }

  private async send(to: string, subject: string, html: string): Promise<void> {
    try {
      await this.mailerService.sendMail({ to, subject, html });
    } catch (error) {
      this.logger.error(
        `Failed to send email to ${to} (subject="${subject}"): ${(error as Error).message}`,
      );
      throw new InternalServerErrorException(
        'Không thể gửi email, vui lòng thử lại sau',
      );
    }
  }

  private otpExpiresMinutes(): number {
    return (
      this.configService.get<number>('OTP_EXPIRES_MINUTES') ??
      DEFAULT_OTP_EXPIRES_MINUTES
    );
  }
}
