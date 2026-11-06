import { ConflictException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AdminPackagesService } from './admin-packages.service';
import { AdminPackageRepository } from '../data-access/admin-package.repository';
import { AdminAuditService } from './admin-audit.service';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ServicePackage } from '../../payment/data-access/service-package.entity';
import { PackageTargetRole } from '../../payment/util/payment.constants';
import {
  PARKING_SESSION_SERVICE_PACKAGE_FK,
  USER_PACKAGE_SERVICE_PACKAGE_FK,
} from '../../payment/util/service-package-reference.util';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

describe('AdminPackagesService - purchase history protection', () => {
  const actor = { userId: 1 } as RequestUser;
  const pkg = Object.assign(new ServicePackage(), {
    id: 3,
    name: 'Gói thử',
    price: '50000.00',
    durationDays: 30,
    targetRole: PackageTargetRole.ALL,
    isActive: true,
  });
  let service: AdminPackagesService;
  let repository: {
    remove: jest.Mock;
    findAll: jest.Mock;
    findById: jest.Mock;
    save: jest.Mock;
    usageCounts: jest.Mock;
    purchaseCounts: jest.Mock;
  };
  let audit: { log: jest.Mock };

  beforeEach(() => {
    repository = {
      remove: jest.fn(),
      findAll: jest.fn().mockResolvedValue([pkg]),
      findById: jest.fn().mockResolvedValue({ ...pkg }),
      save: jest.fn(async (value) => ({ ...value, id: pkg.id })),
      usageCounts: jest.fn().mockResolvedValue(new Map()),
      purchaseCounts: jest.fn().mockResolvedValue(new Map()),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new AdminPackagesService(
      repository as unknown as AdminPackageRepository,
      audit as unknown as AdminAuditService,
      {
        readPolicy: jest.fn().mockResolvedValue({
          maxServicePackagePrice: 1000000,
          maxServicePackageDurationDays: 366,
        }),
      } as unknown as SystemParametersService,
    );
  });

  it.each([
    [0, 0, true],
    [0, 2, false],
    [1, 0, false],
    [1, 2, false],
  ])(
    'returns independent usage=%i, purchases=%i, canDelete=%s',
    async (usage, purchases, canDelete) => {
      repository.usageCounts.mockResolvedValue(new Map([[3, usage]]));
      repository.purchaseCounts.mockResolvedValue(new Map([[3, purchases]]));
      const expected = {
        usageCount: usage,
        purchaseCount: purchases,
        canDelete,
      };
      expect(await service.list()).toEqual([expect.objectContaining(expected)]);
      expect(
        await service.update(3, { description: 'Mới' }, actor),
      ).toMatchObject(expected);
      expect(await service.setVisibility(3, false, actor)).toMatchObject(
        expected,
      );
    },
  );

  it('returns deletion eligibility for a newly created package', async () => {
    expect(
      await service.create(
        {
          name: pkg.name,
          price: 50000,
          durationDays: 30,
          targetRole: PackageTargetRole.ALL,
        },
        actor,
      ),
    ).toMatchObject({ purchaseCount: 0, usageCount: 0, canDelete: true });
  });

  it('audits only after a successful deletion', async () => {
    repository.remove.mockResolvedValue({
      status: 'deleted',
      servicePackage: pkg,
    });
    await expect(service.remove(3, actor)).resolves.toEqual({
      status: 'deleted',
    });
    expect(repository.remove).toHaveBeenCalledWith(3);
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      actor,
      expect.stringContaining('#3'),
    );
  });

  it.each([
    ['not_found', NotFoundException],
    ['in_use', ConflictException],
  ])('rejects %s without auditing', async (status, exception) => {
    repository.remove.mockResolvedValue({ status });
    await expect(service.remove(3, actor)).rejects.toBeInstanceOf(exception);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it.each([
    [USER_PACKAGE_SERVICE_PACKAGE_FK, '23503'],
    [PARKING_SESSION_SERVICE_PACKAGE_FK, '23503'],
    [USER_PACKAGE_SERVICE_PACKAGE_FK, '23001'],
    [PARKING_SESSION_SERVICE_PACKAGE_FK, '23001'],
  ])(
    'maps reference constraint %s / %s to 409 without auditing',
    async (constraint, code) => {
      repository.remove.mockRejectedValue(
        new QueryFailedError(
          'DELETE',
          [],
          Object.assign(new Error('reference'), { code, constraint }),
        ),
      );
      await expect(service.remove(3, actor)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  it.each([
    { code: '23503', constraint: 'unrelated_fk' },
    { code: '23505', constraint: USER_PACKAGE_SERVICE_PACKAGE_FK },
  ])('does not conceal unrelated database errors: %j', async (details) => {
    const error = new QueryFailedError(
      'DELETE',
      [],
      Object.assign(new Error('db'), details),
    );
    repository.remove.mockRejectedValue(error);
    await expect(service.remove(3, actor)).rejects.toBe(error);
    expect(audit.log).not.toHaveBeenCalled();
  });
});
