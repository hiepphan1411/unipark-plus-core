import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { SystemParameterEntity } from '../../data-access/system-parameter.entity';
import {
  SystemParameterFilter,
  SystemParameterRepository,
} from '../../data-access/system-parameter.repository';
import {
  CreateSystemParameterDto,
  SYSTEM_PARAMETER_TAG_PATTERN,
  SystemParameterDataType,
  SystemParameterDto,
  UpdateSystemParameterDto,
} from '../../dto/system-parameters.dto';
import { SystemService } from '../system/system.service';

const AUDIT_CONTEXT = 'SystemParameters';
const PARAMETER_NOT_FOUND = 'System parameter not found';
const PARAMETER_TAG_TAKEN = 'System parameter tag already exists';
const PARAMETER_TAG_INVALID = 'System parameter tag is invalid';

function cleanNullable(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeTag(tag: string): string {
  return tag.trim().toUpperCase();
}

function requireValidTag(tag: string): string {
  const normalized = normalizeTag(tag);
  if (!normalized || !SYSTEM_PARAMETER_TAG_PATTERN.test(normalized)) {
    throw new BadRequestException(PARAMETER_TAG_INVALID);
  }
  return normalized;
}

function isSecret(dataType: string): boolean {
  return dataType === SystemParameterDataType.SECRET;
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (error as QueryFailedError & {
    driverError?: { code?: string };
  }).driverError;
  return driverError?.code === '23505';
}

@Injectable()
export class SystemParametersService {
  constructor(
    private readonly repository: SystemParameterRepository,
    private readonly systemService: SystemService,
  ) {}

  async list(filter: SystemParameterFilter): Promise<SystemParameterDto[]> {
    const rows = await this.repository.findAll(filter);
    return rows.map((row) => this.toDto(row));
  }

  async getByTag(tag: string): Promise<SystemParameterDto> {
    const normalized = requireValidTag(tag);
    const parameter = await this.repository.findByTag(normalized);
    if (!parameter) throw new NotFoundException(PARAMETER_NOT_FOUND);
    return this.toDto(parameter);
  }

  async create(
    dto: CreateSystemParameterDto,
    actorId: number,
  ): Promise<SystemParameterDto> {
    const tag = requireValidTag(dto.tag);
    if (await this.repository.tagTaken(tag)) {
      throw new ConflictException(PARAMETER_TAG_TAKEN);
    }

    const parameter = Object.assign(new SystemParameterEntity(), {
      tag,
      value: dto.value,
      description: cleanNullable(dto.description) ?? null,
      isVisible: dto.isVisible ?? !isSecret(dto.dataType),
      createdBy: actorId,
      createdAt: new Date(),
      updatedBy: null,
      updatedAt: null,
      module: cleanNullable(dto.module) ?? null,
      dataType: dto.dataType,
      isMulti: dto.isMulti ?? false,
      defaultValue: dto.defaultValue ?? dto.value,
      sortOrder: dto.sortOrder ?? 0,
      isConfigWeb: dto.isConfigWeb ?? !isSecret(dto.dataType),
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });

    try {
      const saved = await this.repository.save(parameter);
      await this.record(actorId, `created parameter ${saved.tag}`);
      return this.toDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(PARAMETER_TAG_TAKEN);
      }
      throw error;
    }
  }

  async update(
    id: number,
    dto: UpdateSystemParameterDto,
    actorId: number,
  ): Promise<SystemParameterDto> {
    const parameter = await this.repository.findById(id);
    if (!parameter) throw new NotFoundException(PARAMETER_NOT_FOUND);

    if (dto.tag !== undefined) {
      const tag = requireValidTag(dto.tag);
      if (tag !== parameter.tag && (await this.repository.tagTaken(tag, id))) {
        throw new ConflictException(PARAMETER_TAG_TAKEN);
      }
      parameter.tag = tag;
    }

    if (dto.dataType !== undefined) {
      parameter.dataType = dto.dataType;
      if (isSecret(dto.dataType)) {
        if (dto.isVisible === undefined) parameter.isVisible = false;
        if (dto.isConfigWeb === undefined) parameter.isConfigWeb = false;
      }
    }

    const nextIsSecret = isSecret(parameter.dataType);
    if (
      dto.value !== undefined &&
      !(nextIsSecret && dto.value.trim() === '')
    ) {
      parameter.value = dto.value;
    }
    if (
      dto.defaultValue !== undefined &&
      !(nextIsSecret && dto.defaultValue.trim() === '')
    ) {
      parameter.defaultValue = dto.defaultValue;
    }
    if (dto.description !== undefined) {
      parameter.description = cleanNullable(dto.description) ?? null;
    }
    if (dto.isVisible !== undefined) parameter.isVisible = dto.isVisible;
    if (dto.module !== undefined) {
      parameter.module = cleanNullable(dto.module) ?? null;
    }
    if (dto.isMulti !== undefined) parameter.isMulti = dto.isMulti;
    if (dto.sortOrder !== undefined) parameter.sortOrder = dto.sortOrder;
    if (dto.isConfigWeb !== undefined) parameter.isConfigWeb = dto.isConfigWeb;
    parameter.updatedBy = actorId;
    parameter.updatedAt = new Date();

    try {
      const saved = await this.repository.save(parameter);
      await this.record(actorId, `updated parameter ${saved.tag}`);
      return this.toDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(PARAMETER_TAG_TAKEN);
      }
      throw error;
    }
  }

  private toDto(parameter: SystemParameterEntity): SystemParameterDto {
    const secret = isSecret(parameter.dataType);
    return {
      id: parameter.id,
      tag: parameter.tag,
      value: secret ? null : parameter.value,
      description: parameter.description,
      isVisible: parameter.isVisible,
      createdBy: parameter.createdBy,
      createdAt: parameter.createdAt,
      updatedBy: parameter.updatedBy,
      updatedAt: parameter.updatedAt,
      module: parameter.module,
      dataType: parameter.dataType,
      isMulti: parameter.isMulti,
      defaultValue: secret ? null : parameter.defaultValue,
      sortOrder: parameter.sortOrder,
      isConfigWeb: parameter.isConfigWeb,
      valueMasked: secret && (parameter.value?.length ?? 0) > 0,
      defaultValueMasked: secret && (parameter.defaultValue?.length ?? 0) > 0,
    };
  }

  private record(actorId: number, message: string): Promise<void> {
    return this.systemService.record({
      context: AUDIT_CONTEXT,
      userId: actorId,
      message: `Admin #${actorId} ${message}`,
    });
  }
}
