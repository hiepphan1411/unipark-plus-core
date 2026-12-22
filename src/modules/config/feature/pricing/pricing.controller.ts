import {
  Body,
  Controller,
  Delete,
  Get,
  MethodNotAllowedException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PricingNoticeService } from './pricing-notice.service';
import { PricingService } from './pricing.service';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import { AuthGuard } from '@nestjs/passport';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../../common/decorators/current-user.decorator';
import { SystemService } from '../../../system/feature/system/system.service';
import {
  CreatePricingRuleDto,
  PricingRuleResponseDto,
} from './pricing-rule.dto';

@ApiTags('Config / Pricing')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('config/pricing-rules')
export class PricingController {
  constructor(
    private readonly pricingService: PricingService,
    private readonly systemService: SystemService,
    private readonly pricingNotice: PricingNoticeService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách biểu giá và trạng thái áp dụng' })
  @ApiOkResponse({ type: [PricingRuleResponseDto] })
  getPricingRules() {
    return this.pricingService.getPricingRules();
  }

  @Get('active')
  @ApiOperation({ summary: 'Lấy biểu giá đang áp dụng' })
  @ApiOkResponse({ type: PricingRuleResponseDto })
  getActivePricingRule() {
    return this.pricingService.getActivePricingRule();
  }

  @Roles(UserRole.ADMIN)
  @Post()
  @ApiOperation({
    summary: 'Lên lịch áp dụng biểu giá mới',
    description:
      'Mốc áp dụng phải ở tương lai. Xe vào trước mốc này vẫn tính theo giá cũ. Ghi nhật ký hệ thống và gửi thông báo cho sinh viên, giảng viên nếu mức phí thay đổi.',
  })
  @ApiCreatedResponse({ type: PricingRuleResponseDto })
  async createPricingRule(
    @Body() data: CreatePricingRuleDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<PricingRuleResponseDto> {
    const rule = await this.pricingService.createPricingRule(data);
    await this.record(actor, 'lên lịch', rule, new Date(data.effectiveFrom));
    void this.pricingNotice.announceScheduled(rule);
    return rule;
  }

  @Roles(UserRole.ADMIN)
  @Delete(':id')
  @ApiOperation({
    summary: 'Huỷ biểu giá chưa tới giờ áp dụng',
    description:
      'Ghi nhật ký hệ thống và gửi thông báo huỷ cho sinh viên, giảng viên.',
  })
  @ApiOkResponse({ type: PricingRuleResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy biểu giá.' })
  @ApiConflictResponse({ description: 'Biểu giá đã áp dụng.' })
  async cancelPricingRule(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: RequestUser,
  ): Promise<PricingRuleResponseDto> {
    const rule = await this.pricingService.cancelPricingRule(id);
    await this.record(actor, 'huỷ lịch', rule, rule.effectiveFrom);
    void this.pricingNotice.announceCancelled(rule);
    return rule;
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id')
  @ApiOperation({
    summary: 'Thao tác ghi đè biểu giá cũ đã ngừng hỗ trợ',
    deprecated: true,
  })
  updatePricingRule(): never {
    throw new MethodNotAllowedException(
      'Hãy lên lịch bằng cách thêm biểu giá mới.',
    );
  }

  private record(
    actor: RequestUser,
    action: string,
    rule: PricingRuleResponseDto,
    effectiveFrom: Date | null,
  ): Promise<void> {
    const startsAt = effectiveFrom?.toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    return this.systemService.record({
      context: 'Pricing',
      userId: actor.userId,
      message:
        `${actor.role} #${actor.userId} ${action} biểu giá #${rule.id} "${rule.name}": ` +
        `phí lượt ${rule.basePrice}đ, qua đêm ${rule.overnightPenalty}đ, áp dụng từ ${startsAt}`,
    });
  }
}
