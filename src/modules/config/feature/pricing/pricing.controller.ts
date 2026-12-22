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
import {
  CreatePricingRuleDto,
  PricingRuleResponseDto,
} from './pricing-rule.dto';

@ApiTags('Config / Pricing')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('config/pricing-rules')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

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
  @ApiOperation({ summary: 'Lên lịch áp dụng biểu giá mới' })
  @ApiCreatedResponse({ type: PricingRuleResponseDto })
  createPricingRule(@Body() data: CreatePricingRuleDto) {
    return this.pricingService.createPricingRule(data);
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
