import { BadRequestException, Injectable } from '@nestjs/common';
import { PricingService } from '../../../config/feature/pricing/pricing.service';
import { SystemParameterDataType } from '../../dto/system-parameters.dto';
import { BusinessConfigItemDto } from '../../dto/business-config.dto';
import {
  BUSINESS_CONFIG,
  BusinessConfigDefinition,
} from '../../util/business-config.catalog';
import {
  parameterText,
  registeredPolicy,
  RuntimeParameter,
} from '../../util/runtime-parameter.policy';
import {
  SETTING_DEFINITIONS,
  SettingKey,
} from '../../util/system-settings.constants';
import { SystemParametersService } from '../parameters/system-parameters.service';
import { SystemSettingsService } from '../settings/system-settings.service';
import '../../../reputation/util/reputation-parameters.policy';
import '../../../payment/util/payment-parameters.policy';

type Limits = Pick<BusinessConfigItemDto, 'defaultValue' | 'min' | 'max'>;
type PolicyParameter = RuntimeParameter & { min?: number; max?: number };

const PRICING_FIELDS = {
  'pricing.basePrice': 'basePrice',
  'pricing.overnightPenalty': 'overnightPenalty',
} as const;

@Injectable()
export class BusinessConfigService {
  constructor(
    private readonly settings: SystemSettingsService,
    private readonly parameters: SystemParametersService,
    private readonly pricing: PricingService,
  ) {}

  async list(): Promise<BusinessConfigItemDto[]> {
    const [settings, values, rule] = await Promise.all([
      this.settings.list(),
      this.parameters.readValues(),
      this.pricing.getPrimaryRule(),
    ]);
    const settingValues = new Map(settings.map((s) => [s.key, s.value]));

    return BUSINESS_CONFIG.map((definition) => {
      const limits = this.limitsOf(definition);
      let value = limits.defaultValue;
      if (definition.source === 'setting') {
        value = settingValues.get(definition.key) ?? value;
      } else if (definition.source === 'pricing' && rule) {
        value = Number(
          rule[PRICING_FIELDS[definition.key as keyof typeof PRICING_FIELDS]],
        );
      } else if (definition.source === 'parameter') {
        const raw = values.get(definition.key);
        if (raw !== undefined) {
          value =
            definition.kind === 'boolean'
              ? Number(raw.trim().toLowerCase() === 'true')
              : Number(raw);
        }
      }
      return {
        key: definition.key,
        section: definition.section,
        label: definition.label,
        hint: definition.hint,
        unit: definition.unit,
        kind: definition.kind,
        value,
        ...limits,
      };
    });
  }

  async update(
    values: Record<string, number>,
    actorId: number,
  ): Promise<BusinessConfigItemDto[]> {
    const changes = Object.entries(values).map(([key, value]) => {
      const definition = BUSINESS_CONFIG.find((d) => d.key === key);
      if (!definition) {
        throw new BadRequestException(`Không có mục cấu hình ${key}`);
      }
      const { min, max } = this.limitsOf(definition);
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < min ||
        value > max
      ) {
        throw new BadRequestException(
          `${definition.label}: nhập số nguyên từ ${min} đến ${max}`,
        );
      }
      return { definition, value };
    });

    await this.parameters.setValues(
      changes
        .filter(({ definition }) => definition.source === 'parameter')
        .map(({ definition, value }) => ({
          tag: definition.key,
          value:
            definition.kind === 'boolean' ? String(value === 1) : String(value),
          dataType:
            definition.kind === 'boolean'
              ? SystemParameterDataType.BOOLEAN
              : SystemParameterDataType.NUMBER,
          module: definition.section === 'wallet' ? 'payment' : 'reputation',
          description: definition.hint ?? definition.label,
        })),
      actorId,
    );

    const settingChanges = changes.filter(
      ({ definition }) => definition.source === 'setting',
    );
    if (settingChanges.length > 0) {
      await this.settings.update(
        Object.fromEntries(
          settingChanges.map(({ definition, value }) => [
            definition.key,
            value,
          ]),
        ),
        actorId,
      );
    }

    const pricingChanges = changes.filter(
      ({ definition }) => definition.source === 'pricing',
    );
    if (pricingChanges.length > 0) {
      await this.pricing.updatePrimaryRule(
        Object.fromEntries(
          pricingChanges.map(({ definition, value }) => [
            PRICING_FIELDS[definition.key as keyof typeof PRICING_FIELDS],
            value,
          ]),
        ),
      );
    }

    return this.list();
  }

  private limitsOf(definition: BusinessConfigDefinition): Limits {
    if (definition.source === 'setting') {
      const setting = SETTING_DEFINITIONS.find(
        (s) => s.key === (definition.key as SettingKey),
      )!;
      return {
        defaultValue: setting.defaultValue,
        min: setting.min,
        max: setting.max,
      };
    }
    const policy = registeredPolicy(definition.key);
    const parameter = policy
      ? (Object.values(policy.definitions).find(
          (d) => d.tag === definition.key,
        ) as PolicyParameter | undefined)
      : undefined;
    if (parameter) {
      return {
        defaultValue: Number(parameterText(parameter)),
        min: parameter.min ?? 0,
        max: parameter.max ?? Number.MAX_SAFE_INTEGER,
      };
    }
    return {
      defaultValue: definition.defaultValue ?? 0,
      min: definition.min ?? 0,
      max:
        definition.kind === 'boolean'
          ? 1
          : (definition.max ?? Number.MAX_SAFE_INTEGER),
    };
  }
}
