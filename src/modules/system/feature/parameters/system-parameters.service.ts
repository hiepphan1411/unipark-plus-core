import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, QueryFailedError } from 'typeorm';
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
import {
  parseRuntimePolicy,
  PolicyDefinitions,
  PolicyValues,
  registeredPolicy,
  RuntimePolicy,
  validateManagedParameter,
} from '../../util/runtime-parameter.policy';

const AUDIT_CONTEXT = 'SystemParameters';
const PARAMETER_NOT_FOUND = 'System parameter not found';
const PARAMETER_TAG_TAKEN = 'System parameter tag already exists';
const PARAMETER_TAG_INVALID = 'System parameter tag is invalid';
const VALUE_CACHE_TTL_MS = 30_000;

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
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string };
    }
  ).driverError;
  return driverError?.code === '23505';
}

@Injectable()
export class SystemParametersService {
  private readonly logger = new Logger(SystemParametersService.name);
  private readonly invalidPolicies = new Set<string>();
  private valueCache: { values: Map<string, string>; at: number } | null = null;

  constructor(
    private readonly repository: SystemParameterRepository,
    private readonly systemService: SystemService,
  ) {}

  // #region Đọc tham số (dùng trong code)
  /**
   * Đọc giá trị thô (tag -> value) cho nghiệp vụ dùng lúc runtime (vd PaymentService đọc khung
   * giờ hoàn tiền) - cache ngắn vì các tag này hiếm khi đổi, mô phỏng đúng cách
   * SystemSettingsService.getNumber() đang làm cho bảng system_settings (khác bảng, cùng ý
   * tưởng). Chỉ đọc parameter CHƯA xoá mềm, giống `findAll`/`findByTag`.
   */
  private async loadValues(
    manager?: EntityManager,
  ): Promise<Map<string, string>> {
    if (
      this.valueCache &&
      Date.now() - this.valueCache.at < VALUE_CACHE_TTL_MS
    ) {
      return this.valueCache.values;
    }
    // Refund đang giữ khóa ví: dùng cùng connection để không chờ thêm connection từ pool.
    const rows = manager
      ? await manager.find(SystemParameterEntity, {
          where: { isDeleted: false },
        })
      : await this.repository.findAll({});
    const values = new Map(rows.map((row) => [row.tag, row.value]));
    this.valueCache = { values, at: Date.now() };
    return values;
  }

  /** Đọc 1 tham số dạng số - trả `fallback` nếu tag chưa seed/chưa tồn tại thay vì NaN. */
  async getNumber(
    tag: string,
    fallback = 0,
    manager?: EntityManager,
  ): Promise<number> {
    const values = await this.loadValues(manager);
    const raw = values.get(normalizeTag(tag));
    const parsed = raw != null ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  /** Đọc 1 tham số dạng boolean - chuỗi `'true'` (không phân biệt hoa thường) mới tính là true. */
  async getBoolean(
    tag: string,
    fallback = false,
    manager?: EntityManager,
  ): Promise<boolean> {
    const values = await this.loadValues(manager);
    const raw = values.get(normalizeTag(tag));
    return raw != null ? raw.trim().toLowerCase() === 'true' : fallback;
  }

  /** One validated snapshot per operation; invalid legacy data falls back as a whole policy. */
  async readPolicy<T extends PolicyDefinitions>(
    policy: RuntimePolicy<T>,
    manager?: EntityManager,
  ): Promise<PolicyValues<T>> {
    const values = await this.loadValues(manager);
    try {
      return parseRuntimePolicy(policy, values);
    } catch (error) {
      const warning = error instanceof Error ? error.message : String(error);
      if (!this.invalidPolicies.has(warning)) {
        this.invalidPolicies.add(warning);
        this.logger.warn(
          `Cấu hình không hợp lệ, dùng chính sách mặc định: ${warning}`,
        );
      }
      return parseRuntimePolicy(policy, new Map());
    }
  }

  private async validateRuntimeValue(
    parameter: SystemParameterEntity,
  ): Promise<void> {
    if (!registeredPolicy(parameter.tag)) return;
    const rows = await this.repository.findAll({});
    try {
      validateManagedParameter(
        parameter,
        new Map(rows.map((row) => [row.tag, row.value])),
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async readValues(): Promise<Map<string, string>> {
    return new Map(await this.loadValues());
  }
  // #endregion

  // #region Ghi nhiều tham số
  /** Ghi nhiều tham số một lần: kiểm tra cả chính sách trước, tag chưa có thì tạo mới. */
  async setValues(
    entries: {
      tag: string;
      value: string;
      dataType: SystemParameterDataType;
      module: string;
      description: string;
    }[],
    actorId: number,
  ): Promise<void> {
    if (entries.length === 0) return;
    const rows = await this.repository.findAll({});
    const byTag = new Map(rows.map((row) => [row.tag, row]));
    const proposed = new Map(rows.map((row) => [row.tag, row.value]));
    for (const entry of entries) proposed.set(entry.tag, entry.value);

    const policies = new Set(
      entries
        .map((entry) => registeredPolicy(entry.tag))
        .filter((policy) => policy !== undefined),
    );
    try {
      for (const policy of policies) parseRuntimePolicy(policy, proposed);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : String(error),
      );
    }

    const now = new Date();
    for (const entry of entries) {
      const stored = byTag.get(entry.tag);
      const parameter = stored
        ? Object.assign(new SystemParameterEntity(), stored, {
            value: entry.value,
            updatedBy: actorId,
            updatedAt: now,
          })
        : Object.assign(new SystemParameterEntity(), {
            tag: entry.tag,
            value: entry.value,
            defaultValue: entry.value,
            description: entry.description,
            module: entry.module,
            dataType: entry.dataType,
            isMulti: false,
            isVisible: true,
            isConfigWeb: true,
            sortOrder: 0,
            isDeleted: false,
            createdBy: actorId,
            createdAt: now,
            updatedBy: null,
            updatedAt: null,
            deletedAt: null,
            deletedBy: null,
          });
      await this.repository.save(parameter);
    }
    this.valueCache = null;
    await this.record(
      actorId,
      `updated parameters ${entries.map((entry) => entry.tag).join(', ')}`,
    );
  }
  // #endregion

  // #region CRUD tham số (admin)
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

    await this.validateRuntimeValue(parameter);
    try {
      const saved = await this.repository.save(parameter);
      this.valueCache = null;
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
    const stored = await this.repository.findById(id);
    if (!stored) throw new NotFoundException(PARAMETER_NOT_FOUND);
    const parameter = Object.assign(new SystemParameterEntity(), stored);

    if (dto.tag !== undefined) {
      const tag = requireValidTag(dto.tag);
      if (tag !== parameter.tag && registeredPolicy(parameter.tag)) {
        throw new BadRequestException(
          'Không đổi mã tham số đang được nghiệp vụ sử dụng.',
        );
      }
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
    if (dto.value !== undefined && !(nextIsSecret && dto.value.trim() === '')) {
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

    await this.validateRuntimeValue(parameter);
    try {
      const saved = await this.repository.save(parameter);
      this.valueCache = null;
      await this.record(actorId, `updated parameter ${saved.tag}`);
      return this.toDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(PARAMETER_TAG_TAKEN);
      }
      throw error;
    }
  }
  // #endregion

  // #region Hàm phụ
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
  // #endregion
}
