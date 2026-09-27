import { BadRequestException, Injectable } from '@nestjs/common';
import { SystemSettingRepository } from '../../data-access/system-setting.repository';
import { SystemSettingItemDto } from '../../dto/system-settings.dto';
import {
  SETTING_DEFINITIONS,
  SETTINGS_AUDIT_CONTEXT,
  SystemSettingsErrorMessage,
  type SettingKey,
} from '../../util/system-settings.constants';
import { SystemService } from '../system/system.service';

const CACHE_TTL_MS = 30_000;

// Cấu hình hệ thống - module khác inject để đọc (getNumber), Admin đổi qua API
@Injectable()
export class SystemSettingsService {
  private cache: { values: Map<string, number>; at: number } | null = null;

  constructor(
    private readonly repository: SystemSettingRepository,
    private readonly systemService: SystemService,
  ) {}

  // Cache ngắn vì dashboard/đăng ký đọc thường xuyên nhưng cấu hình hiếm khi đổi
  private async load(): Promise<Map<string, number>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) {
      return this.cache.values;
    }
    const rows = await this.repository.findAll();
    const values = new Map(rows.map((row) => [row.key, Number(row.value)]));
    this.cache = { values, at: Date.now() };
    return values;
  }

  async getNumber(key: SettingKey): Promise<number> {
    const values = await this.load();
    const definition = SETTING_DEFINITIONS.find((d) => d.key === key)!;
    return values.get(key) ?? definition.defaultValue;
  }

  async list(): Promise<SystemSettingItemDto[]> {
    const rows = await this.repository.findAll();
    const byKey = new Map(rows.map((row) => [row.key, row]));
    return SETTING_DEFINITIONS.map((definition) => {
      const row = byKey.get(definition.key);
      return {
        ...definition,
        value: row ? Number(row.value) : definition.defaultValue,
        updatedAt: row?.updatedAt ?? null,
      };
    });
  }

  async update(
    values: Record<string, number>,
    actorId: number,
  ): Promise<SystemSettingItemDto[]> {
    const rows = Object.entries(values).map(([key, value]) => {
      const definition = SETTING_DEFINITIONS.find((d) => d.key === key);
      if (!definition) {
        throw new BadRequestException(
          `${SystemSettingsErrorMessage.UNKNOWN_KEY}: ${key}`,
        );
      }
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < definition.min ||
        value > definition.max
      ) {
        throw new BadRequestException(
          `${SystemSettingsErrorMessage.OUT_OF_RANGE}: ${definition.label} (${definition.min} - ${definition.max})`,
        );
      }
      return { key, value: Math.round(value) };
    });

    if (rows.length > 0) {
      await this.repository.upsertMany(rows, actorId);
      this.cache = null;
      await this.systemService.record({
        context: SETTINGS_AUDIT_CONTEXT,
        userId: actorId,
        message: `Admin #${actorId} cập nhật cấu hình: ${rows.map((r) => `${r.key}=${r.value}`).join(', ')}`,
      });
    }
    return this.list();
  }
}
