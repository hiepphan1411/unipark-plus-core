import { Controller, Get, Post, Body, Patch, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PricingService } from './pricing.service';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import { AuthGuard } from '@nestjs/passport';

@ApiTags('Config / Pricing')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('config/pricing-rules')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các quy tắc giá vé (Pricing Rules)' })
  async getPricingRules() {
    return this.pricingService.getPricingRules();
  }

  @Roles(UserRole.ADMIN)
  @Post()
  @ApiOperation({ summary: 'Tạo quy tắc giá vé mới' })
  async createPricingRule(@Body() data: any) {
    return this.pricingService.createPricingRule(data);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Cập nhật quy tắc giá vé' })
  async updatePricingRule(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: any,
  ) {
    return this.pricingService.updatePricingRule(id, data);
  }
}
