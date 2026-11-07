import { PackageAutoRenewCron } from './package-auto-renew.cron';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { PAYMENT_POLICY } from '../util/payment-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { PaymentService } from './payment.service';
import { UserPackageRepository } from '../data-access/user-package.repository';
import { UserPackage } from '../data-access/user-package.entity';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';

function buildRecord(overrides: Partial<UserPackage>): UserPackage {
  return Object.assign(new UserPackage(), {
    id: 1,
    userId: 42,
    packageId: 7,
    expiresAt: new Date(),
    autoRenew: true,
    autoRenewHandledAt: null,
    ...overrides,
  });
}

describe('PackageAutoRenewCron', () => {
  let cron: PackageAutoRenewCron;
  let repo: jest.Mocked<
    Pick<
      UserPackageRepository,
      'findAutoRenewCandidates' | 'markAutoRenewHandled'
    >
  >;
  let paymentService: jest.Mocked<
    Pick<PaymentService, 'hasActivePackage' | 'autoRenewPackage'>
  >;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  const now = new Date('2026-09-27T10:00:00Z');

  beforeEach(() => {
    repo = {
      findAutoRenewCandidates: jest.fn(),
      markAutoRenewHandled: jest.fn().mockResolvedValue(undefined),
    };
    paymentService = {
      hasActivePackage: jest.fn().mockResolvedValue(false),
      autoRenewPackage: jest.fn(),
    };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    cron = new PackageAutoRenewCron(
      repo as unknown as UserPackageRepository,
      paymentService as unknown as PaymentService,
      notificationService as unknown as NotificationService,
      {
        readPolicy: jest
          .fn()
          .mockResolvedValue(parseRuntimePolicy(PAYMENT_POLICY, new Map())),
      } as unknown as SystemParametersService,
    );
  });

  it('chỉ xét gói hết hạn trong 24 giờ gần nhất', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([]);

    await cron.handleAutoRenew(now);

    const [since, until] = repo.findAutoRenewCandidates.mock.calls[0];
    expect(until).toBe(now);
    expect(now.getTime() - since.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('đọc cửa sổ tự gia hạn đã đổi thành 2 giờ thay vì hằng 24 giờ', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([]);
    const parameters = {
      readPolicy: jest.fn().mockResolvedValue({
        ...parseRuntimePolicy(PAYMENT_POLICY, new Map()),
        autoRenewGraceHours: 2,
      }),
    };
    const dynamicCron = new PackageAutoRenewCron(
      repo as unknown as UserPackageRepository,
      paymentService as unknown as PaymentService,
      notificationService as unknown as NotificationService,
      parameters as unknown as SystemParametersService,
    );
    await dynamicCron.handleAutoRenew(now);
    expect(
      now.getTime() - repo.findAutoRenewCandidates.mock.calls[0][0].getTime(),
    ).toBe(2 * 60 * 60 * 1000);
  });

  it('gia hạn đúng gói hết hạn sau cùng, đánh dấu mọi bản ghi của user, báo PACKAGE_RENEWED', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([
      buildRecord({ id: 2, packageId: 9 }),
      buildRecord({ id: 1, packageId: 7 }),
    ]);
    paymentService.autoRenewPackage.mockResolvedValue({
      status: 'RENEWED',
      packageName: 'Gói học kỳ',
      price: '220000.00',
      expiresAt: new Date('2027-01-25T10:00:00Z'),
    });

    await cron.handleAutoRenew(now);

    expect(paymentService.autoRenewPackage).toHaveBeenCalledWith(42, 9);
    expect(repo.markAutoRenewHandled).toHaveBeenCalledWith([2, 1], now);
    const [params] = notificationService.send.mock.calls[0];
    expect(params.type).toBe(NotificationType.PACKAGE_RENEWED);
    expect(params.body).toContain('220.000đ');
  });

  it('ví không đủ: báo PACKAGE_EXPIRED 1 lần và vẫn đánh dấu để không trừ lặp', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([buildRecord({})]);
    paymentService.autoRenewPackage.mockResolvedValue({
      status: 'INSUFFICIENT_BALANCE',
      packageName: 'Gói tháng',
      price: '50000.00',
    });

    await cron.handleAutoRenew(now);

    expect(repo.markAutoRenewHandled).toHaveBeenCalledWith([1], now);
    expect(notificationService.send.mock.calls[0][0].type).toBe(
      NotificationType.PACKAGE_EXPIRED,
    );
  });

  it('user vẫn còn gói khác: không trừ ví, không báo', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([buildRecord({})]);
    paymentService.hasActivePackage.mockResolvedValue(true);

    await cron.handleAutoRenew(now);

    expect(paymentService.autoRenewPackage).not.toHaveBeenCalled();
    expect(repo.markAutoRenewHandled).toHaveBeenCalledWith([1], now);
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('lỗi bất ngờ ở 1 user: không đánh dấu (lần sau thử lại) và không chặn user khác', async () => {
    repo.findAutoRenewCandidates.mockResolvedValue([
      buildRecord({ id: 1, userId: 42 }),
      buildRecord({ id: 2, userId: 43 }),
    ]);
    paymentService.autoRenewPackage
      .mockRejectedValueOnce(new Error('DB down'))
      .mockResolvedValueOnce({ status: 'PACKAGE_UNAVAILABLE' });

    await cron.handleAutoRenew(now);

    expect(repo.markAutoRenewHandled).toHaveBeenCalledTimes(1);
    expect(repo.markAutoRenewHandled).toHaveBeenCalledWith([2], now);
  });
});
