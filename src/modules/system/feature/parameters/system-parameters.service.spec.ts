import { ConflictException, NotFoundException } from '@nestjs/common';
import { SystemParameterEntity } from '../../data-access/system-parameter.entity';
import { SystemParameterRepository } from '../../data-access/system-parameter.repository';
import { SystemParameterDataType } from '../../dto/system-parameters.dto';
import { SystemService } from '../system/system.service';
import { SystemParametersService } from './system-parameters.service';

function parameter(
  patch: Partial<SystemParameterEntity> = {},
): SystemParameterEntity {
  return Object.assign(new SystemParameterEntity(), {
    id: 1,
    tag: 'EXISTING_KEY',
    value: 'value',
    description: null,
    isVisible: true,
    createdBy: 1,
    createdAt: new Date('2026-10-03T00:00:00.000Z'),
    updatedBy: null,
    updatedAt: null,
    module: 'app',
    dataType: SystemParameterDataType.STRING,
    isMulti: false,
    defaultValue: 'default',
    sortOrder: 0,
    isConfigWeb: true,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    ...patch,
  });
}

describe('SystemParametersService', () => {
  let stored: SystemParameterEntity[];
  let nextId: number;
  let repository: jest.Mocked<
    Pick<
      SystemParameterRepository,
      'findAll' | 'findById' | 'findByTag' | 'tagTaken' | 'save'
    >
  >;
  let service: SystemParametersService;

  beforeEach(() => {
    stored = [parameter()];
    nextId = 2;
    repository = {
      findAll: jest.fn((filter) =>
        Promise.resolve(
          stored.filter(
            (row) =>
              !row.isDeleted &&
              (!filter.dataType || row.dataType === filter.dataType),
          ),
        ),
      ),
      findById: jest.fn((id) =>
        Promise.resolve(
          stored.find((row) => row.id === id && !row.isDeleted) ?? null,
        ),
      ),
      findByTag: jest.fn((tag) =>
        Promise.resolve(
          stored.find((row) => row.tag === tag && !row.isDeleted) ?? null,
        ),
      ),
      tagTaken: jest.fn((tag, exceptId) =>
        Promise.resolve(
          stored.some(
            (row) =>
              row.tag === tag && !row.isDeleted && row.id !== exceptId,
          ),
        ),
      ),
      save: jest.fn((row) => {
        if (!row.id) {
          row.id = nextId++;
          stored.push(row);
        }
        return Promise.resolve(row);
      }),
    };
    service = new SystemParametersService(
      repository as unknown as SystemParameterRepository,
      {
        record: jest.fn().mockResolvedValue(undefined),
      } as unknown as SystemService,
    );
  });

  it('creates a parameter and normalizes the tag', async () => {
    const created = await service.create(
      {
        tag: ' new_key ',
        value: 'abc',
        dataType: SystemParameterDataType.STRING,
      },
      7,
    );

    expect(created.tag).toBe('NEW_KEY');
    expect(created.value).toBe('abc');
    expect(created.defaultValue).toBe('abc');
    expect(created.createdBy).toBe(7);
  });

  it('rejects duplicate tags on create', async () => {
    await expect(
      service.create(
        {
          tag: 'existing_key',
          value: 'abc',
          dataType: SystemParameterDataType.STRING,
        },
        7,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates extended data types', async () => {
    for (const dataType of [
      SystemParameterDataType.HTML,
      SystemParameterDataType.FILE,
      SystemParameterDataType.IMAGE,
    ]) {
      const created = await service.create(
        {
          tag: `new_${dataType}`,
          value: dataType === SystemParameterDataType.HTML ? '<b>Hi</b>' : 'data:value',
          dataType,
        },
        7,
      );

      expect(created.dataType).toBe(dataType);
      expect(created.value).toBe(
        dataType === SystemParameterDataType.HTML ? '<b>Hi</b>' : 'data:value',
      );
    }
  });

  it('rejects duplicate tags on update', async () => {
    stored.push(parameter({ id: 2, tag: 'OTHER_KEY' }));

    await expect(
      service.update(1, { tag: 'other_key' }, 7),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('gets an active parameter by tag', async () => {
    const found = await service.getByTag('existing_key');

    expect(found.id).toBe(1);
    expect(found.tag).toBe('EXISTING_KEY');
  });

  it('throws when tag is not found', async () => {
    await expect(service.getByTag('MISSING_KEY')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('masks secret values and keeps them when update input is empty', async () => {
    stored[0] = parameter({
      dataType: SystemParameterDataType.SECRET,
      value: 'old-secret',
      defaultValue: 'old-default',
      isVisible: false,
      isConfigWeb: false,
    });

    const updated = await service.update(
      1,
      { value: '', defaultValue: '' },
      7,
    );

    expect(stored[0].value).toBe('old-secret');
    expect(stored[0].defaultValue).toBe('old-default');
    expect(updated.value).toBeNull();
    expect(updated.defaultValue).toBeNull();
    expect(updated.valueMasked).toBe(true);
    expect(updated.defaultValueMasked).toBe(true);
  });
});
