import { BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import {
  REPUTATION_POLICY,
  reputationLevels,
  resolveBenefits,
} from './reputation-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { SystemParameterRepository } from '../../system/data-access/system-parameter.repository';
import { SystemService } from '../../system/feature/system/system.service';
import { SystemParameterDataType } from '../../system/dto/system-parameters.dto';
import { AdminUserRepository } from '../../admin/data-access/admin-user.repository';
import { User } from '../../auth/data-access/user.entity';
import { toReputationStatusLabel } from './reputation.mapper';
import { ReputationStatusLabel, ReputationTier } from './reputation.constants';

describe('Reputation parameter validation and consumers', () => {
  const defaults = () => parseRuntimePolicy(REPUTATION_POLICY, new Map());
  it('keeps the historical penalties and clean-checkin reward as defaults', () => {
    const policy = defaults();
    expect([
      policy.minorPenalty,
      policy.moderatePenalty,
      policy.severePenalty,
      policy.fraudPenalty,
      policy.overnightPenalty,
    ]).toEqual([-3, -7, -15, -20, -3]);
    expect(policy.cleanCheckinPoints).toBe(1);
  });
  it.each(['1', '-1.5', 'abc', '-2000'])(
    'rejects invalid penalty value %s',
    async (value) => {
      const save = jest.fn();
      const service = new SystemParametersService(
        {
          findAll: jest.fn().mockResolvedValue([]),
          tagTaken: jest.fn().mockResolvedValue(false),
          save,
        } as unknown as SystemParameterRepository,
        {} as SystemService,
      );
      await expect(
        service.create(
          {
            tag: 'REPUTATION_PENALTY_MINOR',
            value,
            dataType: SystemParameterDataType.NUMBER,
            isMulti: false,
          },
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(save).not.toHaveBeenCalled();
    },
  );
  it.each([
    [95, ReputationTier.EXCELLENT, 20, 10, 50000],
    [75, ReputationTier.GOOD, 10, 5, 30000],
    [55, ReputationTier.IMPROVEMENT, 0, 0, 20000],
    [35, ReputationTier.WARNING, 0, 0, 0],
    [10, ReputationTier.RESTRICTED, 0, 0, 0],
  ])(
    'resolves default benefits at %i points',
    (points, tier, fee, pkg, debt) => {
      const benefits = resolveBenefits(points, defaults());
      expect(benefits).toMatchObject({
        tier,
        feeDiscountPercent: fee,
        packageDiscountPercent: pkg,
        debtLimit: debt,
        requiresGuardApproval: tier === ReputationTier.RESTRICTED,
      });
    },
  );
  it('rejects thresholds that are equal or out of order', () => {
    expect(() =>
      parseRuntimePolicy(
        REPUTATION_POLICY,
        new Map([['REPUTATION_GOOD_THRESHOLD', '90']]),
      ),
    ).toThrow('Ngưỡng uy tín');
    expect(() =>
      parseRuntimePolicy(
        REPUTATION_POLICY,
        new Map([['REPUTATION_IMPROVEMENT_THRESHOLD', '80']]),
      ),
    ).toThrow('Ngưỡng uy tín');
  });
  it.each([
    [95, ReputationStatusLabel.XUAT_SAC],
    [94, ReputationStatusLabel.TOT],
    [80, ReputationStatusLabel.TOT],
    [79, ReputationStatusLabel.CAN_CAI_THIEN],
    [60, ReputationStatusLabel.CAN_CAI_THIEN],
    [59, ReputationStatusLabel.CANH_BAO],
    [29, ReputationStatusLabel.HAN_CHE],
  ])('uses new inclusive label boundaries at %i', (points, label) => {
    const levels = reputationLevels({
      ...defaults(),
      excellentThreshold: 95,
      goodThreshold: 80,
      improvementThreshold: 60,
    });
    expect(toReputationStatusLabel(points, levels)).toBe(label);
  });
  it('binds the configurable admin window as a SQL parameter and exposes its actual days', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ violations30d: 2 }])
      .mockResolvedValue([]);
    const repository = new AdminUserRepository(
      {} as Repository<User>,
      { query } as unknown as DataSource,
      {
        readPolicy: jest
          .fn()
          .mockResolvedValue({ ...defaults(), adminViolationWindowDays: 7 }),
      } as unknown as SystemParametersService,
    );
    const extra = await repository.detailExtras(42);
    expect(query.mock.calls[0][0]).toContain("$2::int * interval '1 day'");
    expect(query.mock.calls[0][1]).toEqual([42, 7]);
    expect(extra.violationsWindowDays).toBe(7);
  });
});
