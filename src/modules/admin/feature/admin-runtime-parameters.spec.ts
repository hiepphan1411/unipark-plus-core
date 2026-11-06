import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Repository } from 'typeorm';
import { AdminReportsService } from './admin-reports.service';
import { AdminReportRepository } from '../data-access/admin-report.repository';
import { AdminPackagesService } from './admin-packages.service';
import { AdminPackageRepository } from '../data-access/admin-package.repository';
import { AdminAuditService } from './admin-audit.service';
import { AdminUsersService } from './admin-users.service';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { CreatePackageDto } from '../dto/admin-packages.dto';
import { ReportGranularity } from '../util/admin.constants';
import { ADMIN_POLICY } from '../util/admin-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ServicePackage } from '../../payment/data-access/service-package.entity';
import { PackageTargetRole } from '../../payment/util/payment.constants';
import { UserRepository } from '../../auth/data-access/user.repository';
import { AuthService } from '../../auth/feature/auth.service';
import { TokenService } from '../../auth/feature/token.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { User } from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { RequestUser } from '../../../common/decorators/current-user.decorator';
import { CreateRfidCardBatchDto } from '../../rfid-card/dto/rfid-card-issuance.dto';
import { RegisterRfidCardDto } from '../../rfid-card/dto/my-rfid-card.dto';
import { ADMIN_PARAMETER_SEEDS } from '../../../database/migrations/1770000000032-SeedAdminRuntimeParameters';

const actor: RequestUser = { userId: 1, role: UserRole.ADMIN, tokenVersion: 0 };

describe('Administration runtime parameters', () => {
  const configuredValues = new Map<string, string>();
  const parameters = {
    readPolicy: jest.fn(async () =>
      parseRuntimePolicy(ADMIN_POLICY, configuredValues),
    ),
  } as unknown as SystemParametersService;
  beforeEach(() => {
    configuredValues.clear();
    jest.clearAllMocks();
  });

  it('seeds exactly the 13 runtime tags with matching defaults and Vietnamese explanations', () => {
    expect(ADMIN_PARAMETER_SEEDS).toHaveLength(13);
    expect(new Set(ADMIN_PARAMETER_SEEDS.map((row) => row.tag)).size).toBe(13);
    const values = parseRuntimePolicy(
      ADMIN_POLICY,
      new Map(ADMIN_PARAMETER_SEEDS.map((row) => [row.tag, row.value])),
    );
    expect(values).toEqual(parseRuntimePolicy(ADMIN_POLICY, new Map()));
    expect(
      ADMIN_PARAMETER_SEEDS.every((row) =>
        /[ăâđêôơưáàảãạéèẻẽẹíìỉĩịóòỏõọúùủũụýỳỷỹỵ]/i.test(row.description),
      ),
    ).toBe(true);
  });

  describe('report day range', () => {
    const repository = {
      revenue: jest.fn().mockResolvedValue([]),
      violationsByType: jest.fn().mockResolvedValue([]),
      trafficByHour: jest.fn().mockResolvedValue([]),
      sessionTotals: jest.fn().mockResolvedValue({ entries: 0, exits: 0 }),
    };
    const service = new AdminReportsService(
      repository as unknown as AdminReportRepository,
      parameters,
    );
    it.each(['2026-11-01', '2026-11-02'])(
      'accepts inclusive range ending %s',
      async (to) => {
        configuredValues.set('MAX_REPORT_DAYS', '2');
        await expect(
          service.build({
            from: '2026-11-01',
            to,
            granularity: ReportGranularity.DAY,
          }),
        ).resolves.toMatchObject({ to });
        expect(repository.revenue).toHaveBeenCalledWith(
          '2026-11-01',
          to,
          ReportGranularity.DAY,
        );
      },
    );
    it('rejects one day over the configured maximum before any report query', async () => {
      configuredValues.set('MAX_REPORT_DAYS', '2');
      await expect(
        service.build({
          from: '2026-11-01',
          to: '2026-11-03',
          granularity: ReportGranularity.DAY,
        }),
      ).rejects.toThrow('1 đến 2 ngày');
      expect(repository.revenue).not.toHaveBeenCalled();
    });
  });

  describe('package creation and update', () => {
    let service: AdminPackagesService;
    let repository: {
      save: jest.Mock;
      findById: jest.Mock;
      usageCounts: jest.Mock;
      purchaseCounts: jest.Mock;
    };
    const dto = (price = 100, durationDays = 30): CreatePackageDto => ({
      name: 'Gói thử',
      price,
      durationDays,
      targetRole: PackageTargetRole.ALL,
    });
    beforeEach(() => {
      repository = {
        save: jest.fn(async (item) => Object.assign(item, { id: 1 })),
        findById: jest.fn().mockResolvedValue(
          Object.assign(new ServicePackage(), dto(50000, 366), {
            id: 1,
            price: '50000.00',
          }),
        ),
        usageCounts: jest.fn().mockResolvedValue(new Map()),
        purchaseCounts: jest.fn().mockResolvedValue(new Map()),
      };
      service = new AdminPackagesService(
        repository as unknown as AdminPackageRepository,
        { log: jest.fn() } as unknown as AdminAuditService,
        parameters,
      );
    });
    it.each([99, 100])(
      'accepts package price %i at/below the configured limit',
      async (price) => {
        configuredValues.set('MAX_SERVICE_PACKAGE_PRICE', '100');
        await service.create(dto(price), actor);
        expect(repository.save).toHaveBeenCalledWith(
          expect.objectContaining({ price: `${price}.00` }),
        );
      },
    );
    it.each([101, -1, 1.5, NaN, Infinity])(
      'rejects price %j without saving or auditing',
      async (price) => {
        configuredValues.set('MAX_SERVICE_PACKAGE_PRICE', '100');
        await expect(service.create(dto(price), actor)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(repository.save).not.toHaveBeenCalled();
      },
    );
    it.each([1, 2])(
      'accepts duration %i within the configured limit',
      async (days) => {
        configuredValues.set('MAX_SERVICE_PACKAGE_DURATION_DAYS', '2');
        await service.create(dto(100, days), actor);
        expect(repository.save).toHaveBeenCalledWith(
          expect.objectContaining({ durationDays: days }),
        );
      },
    );
    it('rejects duration above configured limit and permits metadata edits of older packages', async () => {
      configuredValues.set('MAX_SERVICE_PACKAGE_PRICE', '100');
      configuredValues.set('MAX_SERVICE_PACKAGE_DURATION_DAYS', '2');
      await expect(service.create(dto(100, 3), actor)).rejects.toThrow(
        '1 đến 2 ngày',
      );
      await expect(service.update(1, { price: 101 }, actor)).rejects.toThrow(
        '0 đến 100',
      );
      expect(repository.save).not.toHaveBeenCalled();
      await service.update(1, { description: 'Sửa mô tả' }, actor);
      expect(repository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          price: '50000.00',
          durationDays: 366,
          description: 'Sửa mô tả',
        }),
      );
    });
    it('allows configured price/duration above both old DTO limits', async () => {
      configuredValues.set('MAX_SERVICE_PACKAGE_PRICE', '200000000');
      configuredValues.set('MAX_SERVICE_PACKAGE_DURATION_DAYS', '400');
      const input = dto(100000001, 367);
      expect(await validate(plainToInstance(CreatePackageDto, input))).toEqual(
        [],
      );
      await service.create(input, actor);
      expect(repository.save).toHaveBeenCalledWith(
        expect.objectContaining({ price: '100000001.00', durationDays: 367 }),
      );
    });
    it('retains structural DTO validation for negative/fractional inputs', async () => {
      expect(
        (await validate(plainToInstance(CreatePackageDto, dto(-1, 0)))).map(
          (e) => e.property,
        ),
      ).toEqual(expect.arrayContaining(['price', 'durationDays']));
      expect(
        (await validate(plainToInstance(CreatePackageDto, dto(1.5, 1.5)))).map(
          (e) => e.property,
        ),
      ).toEqual(expect.arrayContaining(['price', 'durationDays']));
    });
  });

  describe('account search', () => {
    it('uses the configured admin quick-search limit and does not search empty input', async () => {
      configuredValues.set('ACCOUNT_SEARCH_LIMIT', '3');
      const repository = { search: jest.fn().mockResolvedValue([]) };
      const service = new AdminUsersService(
        repository as unknown as AdminUserRepository,
        {} as AuthService,
        {} as TokenService,
        {} as SystemSettingsService,
        {} as ConfigService,
        {} as AdminAuditService,
        parameters,
      );
      await service.search('Nguyễn');
      expect(repository.search).toHaveBeenCalledWith('Nguyễn', 3);
      await service.search('  ');
      expect(repository.search).toHaveBeenCalledTimes(1);
    });
    it('uses the configured active-account search limit while retaining explicit caller limits', async () => {
      configuredValues.set('USER_ACCOUNT_SEARCH_LIMIT', '4');
      const builder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      const repository = { createQueryBuilder: jest.fn(() => builder) };
      const service = new UserRepository(
        repository as unknown as Repository<User>,
        parameters,
      );
      await service.searchActiveAccounts('SV');
      expect(builder.take).toHaveBeenLastCalledWith(4);
      expect(builder.where).toHaveBeenCalledWith('user.isDelete = false');
      await service.searchActiveAccounts('SV', 7);
      expect(builder.take).toHaveBeenLastCalledWith(7);
    });
  });

  it('does not retain fixed DTO maxima on configurable RFID fields', async () => {
    const batch = plainToInstance(CreateRfidCardBatchDto, {
      name: 'Đợt thử',
      registrationStartAt: '2026-11-01T00:00:00Z',
      registrationEndAt: '2026-12-01T00:00:00Z',
      capacity: 100001,
    });
    expect(await validate(batch)).toEqual([]);
    const request = plainToInstance(RegisterRfidCardDto, {
      batchId: '3d242ad1-e57e-43bd-ae63-a186188a3381',
      note: 'a'.repeat(301),
    });
    expect(await validate(request)).toEqual([]);
    batch.capacity = -1;
    expect((await validate(batch)).map((e) => e.property)).toContain(
      'capacity',
    );
  });
});
