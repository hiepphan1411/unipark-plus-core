import {
  Body,
  Controller,
  Get,
  MethodNotAllowedException,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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
      'Mốc áp dụng phải ở tương lai. Xe vào trước mốc này vẫn tính theo giá cũ. Ghi nhật ký hệ thống.',
  })
  @ApiCreatedResponse({ type: PricingRuleResponseDto })
  async createPricingRule(
    @Body() data: CreatePricingRuleDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<PricingRuleResponseDto> {
    const rule = await this.pricingService.createPricingRule(data);
    const startsAt = new Date(data.effectiveFrom).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    await this.systemService.record({
      context: 'Pricing',
      userId: actor.userId,
      message:
        `${actor.role} #${actor.userId} lên lịch biểu giá #${rule.id} "${rule.name}": ` +
        `phí lượt ${rule.basePrice}đ, qua đêm ${rule.overnightPenalty}đ, áp dụng từ ${startsAt}`,
    });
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
}
