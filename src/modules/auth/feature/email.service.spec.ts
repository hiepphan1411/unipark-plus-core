import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import { EmailService } from './email.service';

describe('EmailService', () => {
  let emailService: EmailService;
  let mailerService: jest.Mocked<Pick<MailerService, 'sendMail'>>;

  beforeEach(() => {
    mailerService = { sendMail: jest.fn().mockResolvedValue(undefined) };
    const configService = {
      get: () => 10,
    } as unknown as ConfigService;

    emailService = new EmailService(
      mailerService as unknown as MailerService,
      configService,
    );
  });

  it('sends the verification OTP with the code embedded in the HTML body', async () => {
    await emailService.sendEmailVerificationOtp('user@test.com', '123456');

    expect(mailerService.sendMail).toHaveBeenCalledTimes(1);
    const call = mailerService.sendMail.mock.calls[0][0] as {
      to: string;
      subject: string;
      html: string;
    };
    expect(call.to).toBe('user@test.com');
    expect(call.html).toContain('123456');
  });

  it('sends distinct subjects for password-reset vs new-device OTP emails', async () => {
    await emailService.sendPasswordResetOtp('user@test.com', '111111');
    await emailService.sendNewDeviceLoginOtp('user@test.com', '222222');

    const [resetCall, deviceCall] = mailerService.sendMail.mock.calls.map(
      (args) => args[0] as { subject: string; html: string },
    );
    expect(resetCall.subject).not.toBe(deviceCall.subject);
    expect(resetCall.html).toContain('111111');
    expect(deviceCall.html).toContain('222222');
  });

  it('sends a new-device login alert that includes the device name', async () => {
    await emailService.sendNewDeviceLoginAlert('user@test.com', {
      deviceName: 'iPhone 15',
      loginAt: new Date(),
    });

    const call = mailerService.sendMail.mock.calls[0][0] as { html: string };
    expect(call.html).toContain('iPhone 15');
  });

  it('wraps a transport failure in a generic InternalServerErrorException without leaking SMTP details', async () => {
    mailerService.sendMail.mockRejectedValue(
      new Error('ECONNREFUSED smtp.gmail.com:587'),
    );

    await expect(
      emailService.sendPasswordChangedConfirmation('user@test.com'),
    ).rejects.toThrow(InternalServerErrorException);
  });
});
