import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  IsNull,
  LessThan,
  LessThanOrEqual,
  MoreThan,
  Repository,
} from 'typeorm';
import { isUniqueViolation } from '../../../../common/utils/db-error.util';
import {
  PRICING_EFFECTIVE_FROM_INDEX,
  PricingRuleEntity,
} from '../../data-access/pricing-rule.entity';
import {
  CreatePricingRuleDto,
  PricingRuleResponseDto,
  PricingRuleStatus,
} from './pricing-rule.dto';

// Mốc "qua đêm" tính theo lịch Việt Nam - server có thể chạy UTC
const PARKING_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** Phí 1 lượt gửi xe, tách rõ từng khoản để hiển thị/ghi nhận riêng khoản phạt. */
export interface ParkingCharge {
  baseFee: number;
  /** 0 khi không qua đêm. */
  overnightPenalty: number;
  isOvernight: boolean;
  total: number;
  /** Biểu giá được lưu cùng phiên khi checkout. */
  pricingRuleId?: number | null;
}

/** Xe còn trong bãi lúc 0h = giờ vào và giờ ra rơi vào 2 ngày khác nhau (giờ VN). */
export function isOvernightStay(entryTime: Date, exitTime: Date): boolean {
  const day = (date: Date) =>
    new Date(date).toLocaleDateString('en-CA', { timeZone: PARKING_TIME_ZONE });
  return exitTime > entryTime && day(entryTime) !== day(exitTime);
}

@Injectable()
export class PricingService implements OnModuleInit {
  constructor(
    @InjectRepository(PricingRuleEntity)
    private readonly pricingRuleRepo: Repository<PricingRuleEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    // Dev dùng synchronize thay cho migration 47. Giữ dòng giá cũ có id nhỏ nhất.
    const repo = this.pricingRuleRepo;
    if (!repo.manager.connection.options.synchronize) return;
    const now = new Date();
    if (await repo.existsBy({ effectiveFrom: LessThanOrEqual(now) })) return;
    const baseline = await repo.findOne({
      where: { effectiveFrom: IsNull() },
      order: { id: 'ASC' },
    });
    if (baseline) {
      await repo.update(
        { id: baseline.id, effectiveFrom: IsNull() },
        { effectiveFrom: now },
      );
    } else {
      await repo.insert({
        name: 'Biểu giá mặc định',
        vehicleType: 'motorcycle',
        basePrice: '3000.00',
        overnightPenalty: '15000.00',
        effectiveFrom: now,
      });
    }
  }

  async getPricingRules(): Promise<PricingRuleResponseDto[]> {
    const now = new Date();
    const rules = await this.pricingRuleRepo.find({
      order: { effectiveFrom: { direction: 'DESC', nulls: 'LAST' }, id: 'ASC' },
    });
    const active = rules.find(
      (rule) => rule.effectiveFrom && rule.effectiveFrom <= now,
    );

    return rules.map((rule) => {
      if (rule.id === active?.id) {
        return this.toResponse(rule, PricingRuleStatus.ACTIVE);
      }
      const status =
        rule.effectiveFrom && rule.effectiveFrom > now
          ? PricingRuleStatus.SCHEDULED
          : PricingRuleStatus.SUPERSEDED;
      return this.toResponse(rule, status);
    });
  }

  async createPricingRule(
    data: CreatePricingRuleDto,
  ): Promise<PricingRuleResponseDto> {
    const effectiveFrom = new Date(data.effectiveFrom);
    if (
      !Number.isFinite(effectiveFrom.getTime()) ||
      effectiveFrom.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        'Ngày/giờ áp dụng phải sau thời điểm hiện tại.',
      );
    }

    const rule = this.pricingRuleRepo.create({
      name: data.name,
      basePrice: data.basePrice.toFixed(2),
      overnightPenalty: data.overnightPenalty.toFixed(2),
      vehicleType: 'motorcycle',
      effectiveFrom,
    });
    try {
      const saved = await this.pricingRuleRepo.save(rule);
      return this.toResponse(saved, PricingRuleStatus.SCHEDULED);
    } catch (error) {
      if (isUniqueViolation(error, PRICING_EFFECTIVE_FROM_INDEX)) {
        throw new ConflictException('Đã có biểu giá tại ngày/giờ áp dụng này.');
      }
      throw error;
    }
  }

  /** Chỉ huỷ được lịch chưa tới giờ áp dụng, trả về biểu giá vừa huỷ để ghi nhật ký và báo tin. */
  async cancelPricingRule(id: number): Promise<PricingRuleResponseDto> {
    const rule = await this.pricingRuleRepo.findOne({ where: { id } });
    if (!rule) {
      throw new NotFoundException('Không tìm thấy biểu giá.');
    }
    // Điều kiện mốc nằm ngay trong lệnh xoá: giá vừa tới giờ áp dụng thì không bị xoá mất
    const { affected } = await this.pricingRuleRepo.delete({
      id,
      effectiveFrom: MoreThan(new Date()),
    });
    if (!affected) {
      throw new ConflictException('Biểu giá đã áp dụng, không thể huỷ.');
    }
    return this.toResponse(rule, PricingRuleStatus.SCHEDULED);
  }

  /** Biểu giá áp dụng ngay trước một mốc - để so giá cũ với giá mới. */
  async getRuleBefore(moment: Date): Promise<PricingRuleResponseDto | null> {
    const rule = await this.pricingRuleRepo.findOne({
      where: { effectiveFrom: LessThan(moment) },
      order: { effectiveFrom: 'DESC' },
    });
    return rule && this.toResponse(rule, PricingRuleStatus.ACTIVE);
  }

  async getActivePricingRule(): Promise<PricingRuleResponseDto> {
    const rule = await this.findRuleAt(new Date());
    if (!rule) {
      throw new ServiceUnavailableException('Chưa có biểu giá đang áp dụng.');
    }
    return this.toResponse(rule, PricingRuleStatus.ACTIVE);
  }

  private findRuleAt(moment: Date): Promise<PricingRuleEntity | null> {
    return this.pricingRuleRepo.findOne({
      where: { effectiveFrom: LessThanOrEqual(moment) },
      order: { effectiveFrom: 'DESC' },
    });
  }

  // Xe vào trước khi có lịch giá thì tính theo biểu giá sớm nhất
  private async getRuleForEntry(entryTime: Date): Promise<PricingRuleEntity> {
    const rule =
      (await this.findRuleAt(entryTime)) ??
      (await this.pricingRuleRepo.findOne({
        where: { effectiveFrom: LessThanOrEqual(new Date()) },
        order: { effectiveFrom: 'ASC' },
      }));
    if (!rule) {
      throw new ServiceUnavailableException('Chưa có biểu giá đang áp dụng.');
    }
    return rule;
  }

  private toResponse(
    rule: PricingRuleEntity,
    status: PricingRuleStatus,
  ): PricingRuleResponseDto {
    return {
      id: rule.id,
      name: rule.name,
      basePrice: Number(rule.basePrice),
      overnightPenalty: Number(rule.overnightPenalty),
      effectiveFrom: rule.effectiveFrom,
      status,
    };
  }

  /**
   * Tính theo biểu giá có hiệu lực lúc xe vào: đó là mức khách được niêm yết khi gửi, giá mới có
   * hiệu lực trong lúc xe còn trong bãi không áp ngược cho lượt đang gửi.
   */
  async calculateCharge(
    entryTime: Date,
    exitTime: Date,
  ): Promise<ParkingCharge> {
    const rule = await this.getRuleForEntry(entryTime);
    const baseFee = Number(rule.basePrice);
    const isOvernight = isOvernightStay(entryTime, exitTime);
    const overnightPenalty = isOvernight
      ? Number(rule.overnightPenalty ?? 0)
      : 0;
    return {
      baseFee,
      overnightPenalty,
      isOvernight,
      total: baseFee + overnightPenalty,
      pricingRuleId: rule.id,
    };
  }

  /** Tổng phí 1 lượt - giữ cho các chỗ chỉ cần con số cuối. */
  async calculateFee(entryTime: Date, exitTime: Date): Promise<number> {
    return (await this.calculateCharge(entryTime, exitTime)).total;
  }
}
