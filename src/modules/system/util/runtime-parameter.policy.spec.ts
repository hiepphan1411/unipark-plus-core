import { BadRequestException } from '@nestjs/common';
import { SystemParametersService } from '../feature/parameters/system-parameters.service';
import { SystemParameterRepository } from '../data-access/system-parameter.repository';
import { SystemService } from '../feature/system/system.service';
import { SystemParameterEntity } from '../data-access/system-parameter.entity';
import { SystemParameterDataType } from '../dto/system-parameters.dto';
import { PAYMENT_POLICY } from '../../payment/util/payment-parameters.policy';
import { parseRuntimePolicy } from './runtime-parameter.policy';

describe('Managed runtime parameter policy', () => {
  let rows: SystemParameterEntity[];
  let service: SystemParametersService;
  let save: jest.Mock;
  beforeEach(() => {
    rows = [];
    save = jest.fn(async (value) => {
      rows = [...rows.filter((r) => r.tag !== value.tag), value];
      return value;
    });
    service = new SystemParametersService(
      {
        findAll: jest.fn(async () => rows),
        findById: jest.fn(async (id) => rows.find((r) => r.id === id) ?? null),
        tagTaken: jest.fn(async (tag) => rows.some((r) => r.tag === tag)),
        save,
      } as unknown as SystemParameterRepository,
      { record: jest.fn() } as unknown as SystemService,
    );
  });
  const record = (tag: string, value: string, id = 1) =>
    Object.assign(new SystemParameterEntity(), {
      id,
      tag,
      value,
      defaultValue: value,
      dataType: 'number',
      isMulti: false,
      isDeleted: false,
    });

  it('preserves all previous defaults when the new tags have not been seeded', async () => {
    await expect(service.readPolicy(PAYMENT_POLICY)).resolves.toEqual({
      minTopupAmount: 10000,
      maxTopupAmount: 50000000,
      renewWindowDays: 2,
      autoRenewGraceHours: 24,
      fullRefundWindowHours: 24,
      cancellationFeePercent: 20,
      minRefundableRemainingDays: 1,
    });
  });
  it('reads non-default values and invalidates the same-process cache after a valid update', async () => {
    rows = [record('MIN_TOPUP_AMOUNT', '20000')];
    expect((await service.readPolicy(PAYMENT_POLICY)).minTopupAmount).toBe(
      20000,
    );
    await service.update(1, { value: '25000' }, 7);
    expect((await service.readPolicy(PAYMENT_POLICY)).minTopupAmount).toBe(
      25000,
    );
  });
  it.each(['', 'NaN', 'Infinity', '-1', '1.5'])(
    'rejects invalid positive integral money %j before saving',
    async (value) => {
      await expect(
        service.create(
          {
            tag: 'MIN_TOPUP_AMOUNT',
            value,
            dataType: SystemParameterDataType.NUMBER,
          },
          7,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(save).not.toHaveBeenCalled();
    },
  );
  it('rejects minimum greater than maximum without changing the stored row', async () => {
    rows = [
      record('MIN_TOPUP_AMOUNT', '10000'),
      record('MAX_TOPUP_AMOUNT', '50000', 2),
    ];
    await expect(service.update(1, { value: '50001' }, 7)).rejects.toThrow(
      'MIN_TOPUP_AMOUNT',
    );
    expect(rows[0].value).toBe('10000');
    expect(save).not.toHaveBeenCalled();
  });
  it('rejects a percent over 100, wrong type and renaming a managed tag', async () => {
    rows = [record('CANCELLATION_FEE_PERCENT', '20')];
    await expect(service.update(1, { value: '101' }, 7)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.update(1, { dataType: SystemParameterDataType.STRING }, 7),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(1, { tag: 'NEW_NAME' }, 7),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('uses a safe complete default snapshot for invalid legacy data instead of accepting NaN or an inverted range', async () => {
    rows = [
      record('MIN_TOPUP_AMOUNT', '99999999'),
      record('MAX_TOPUP_AMOUNT', '10000', 2),
    ];
    expect(await service.readPolicy(PAYMENT_POLICY)).toEqual(
      parseRuntimePolicy(PAYMENT_POLICY, new Map()),
    );
  });
});
