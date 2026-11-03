import { BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import {
  REPUTATION_POLICY,
  reputationLevels,
} from './reputation-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { SystemParameterRepository } from '../../system/data-access/system-parameter.repository';
import { SystemService } from '../../system/feature/system/system.service';
import { SystemParameterDataType } from '../../system/dto/system-parameters.dto';
import { AdminUserRepository } from '../../admin/data-access/admin-user.repository';
import { User } from '../../auth/data-access/user.entity';
import { toReputationStatusLabel } from './reputation.mapper';
import { ReputationStatusLabel } from './reputation.constants';

describe('Reputation parameter validation and consumers', () => {
  const defaults = () => parseRuntimePolicy(REPUTATION_POLICY, new Map());
  it('preserves the four historical penalties and clean-checkin reward', () => {
    const policy = defaults();
    expect(policy.penaltyRules.map((r) => r.points)).toEqual([
      -3, -7, -15, -20,
    ]);
    expect(policy.cleanCheckinPoints).toBe(1);
  });
  const invalid = [
    {},
    [],
    [{ eventType: 'VIOLATION_MINOR', points: -3 }],
    'not-json',
    [
      ...defaults().penaltyRules.slice(0, 3),
      { eventType: 'COMPLAINT_ACCEPTED', points: -1 },
    ],
    defaults().penaltyRules.map((r, i) => (i === 0 ? { ...r, points: 1 } : r)),
    defaults().penaltyRules.map((r, i) =>
      i === 0 ? { ...r, points: -1.5 } : r,
    ),
    defaults().penaltyRules.map((r, i) =>
      i === 0 ? { ...r, eventType: 'VIOLATION_MODERATE' } : r,
    ),
  ];
  it.each(invalid.map(value => [value]))(
    'rejects invalid/incomplete/duplicate or positive penalty JSON %#',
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
            tag: 'REPUTATION_PENALTY_RULES',
            value: typeof value === 'string' ? value : JSON.stringify(value),
            dataType: SystemParameterDataType.STRING,
            isMulti: true,
          },
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(save).not.toHaveBeenCalled();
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
