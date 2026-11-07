import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  CalibrateZoneDto,
  CalibrationPreviewDto,
  CreateMonitorZoneDto,
  CreateParkingAreaDto,
  MonitorZoneResponseDto,
  ParkingAreaResponseDto,
  UpdateMonitorZoneDto,
  UpdateParkingAreaDto,
} from '../dto/parking-config.dto';
import { ZoneSnapshotDto } from '../dto/zone-snapshot.dto';
import { ParkingConfigService } from './parking-config.service';
import type { AiZoneConfig } from './surveillance-clients.service';

@ApiTags('Parking Monitor - Cấu hình')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('parking-monitor')
export class ParkingConfigController {
  constructor(private readonly service: ParkingConfigService) {}

  // ------------------------------------------------------------------ nhà xe

  @Get('areas')
  @ApiOperation({
    summary: 'Danh sách nhà xe',
    description: 'Kèm số vùng giám sát của từng nhà xe.',
  })
  @ApiOkResponse({ type: [ParkingAreaResponseDto] })
  listAreas(): Promise<ParkingAreaResponseDto[]> {
    return this.service.listAreas();
  }

  @Post('areas')
  @ApiOperation({
    summary: 'Thêm nhà xe',
    description:
      'Mã viết hoa, không trùng. defaultRules là ngưỡng mặc định cho mọi vùng của nhà xe.',
  })
  @ApiOkResponse({ type: ParkingAreaResponseDto })
  createArea(
    @Body() dto: CreateParkingAreaDto,
  ): Promise<ParkingAreaResponseDto> {
    return this.service.createArea(dto);
  }

  @Patch('areas/:id')
  @ApiOperation({
    summary: 'Sửa nhà xe',
    description: 'Tắt nhà xe thì mọi vùng của nó ngừng giám sát.',
  })
  @ApiOkResponse({ type: ParkingAreaResponseDto })
  updateArea(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateParkingAreaDto,
  ): Promise<ParkingAreaResponseDto> {
    return this.service.updateArea(id, dto);
  }

  @Delete('areas/:id')
  @ApiOperation({
    summary: 'Xoá nhà xe',
    description: 'Chỉ xoá được khi không còn vùng giám sát.',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  removeArea(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ status: string }> {
    return this.service.removeArea(id);
  }

  // ------------------------------------------------------------------ vùng giám sát

  @Get('zones')
  @ApiOperation({
    summary: 'Danh sách vùng giám sát',
    description: 'Kèm lưới ô ảo đã dựng sẵn (cells, cm).',
  })
  @ApiQuery({ name: 'areaId', required: false })
  @ApiOkResponse({ type: [MonitorZoneResponseDto] })
  listZones(
    @Query('areaId') areaId?: string,
  ): Promise<MonitorZoneResponseDto[]> {
    return this.service.listZones(areaId || undefined);
  }

  @Get('zones/:id')
  @ApiOperation({
    summary: 'Chi tiết vùng giám sát',
    description: 'Gồm ngưỡng hiệu lực (mặc định ⊕ nhà xe ⊕ vùng).',
  })
  @ApiOkResponse({ type: MonitorZoneResponseDto })
  getZone(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MonitorZoneResponseDto> {
    return this.service.getZone(id);
  }

  @Post('zones')
  @ApiOperation({
    summary: 'Thêm vùng giám sát',
    description:
      'Gắn 1 camera vai trò surveillance + lưới R×C ô ảo (vd 2×15). Chưa giám sát cho tới khi hiệu chỉnh 4 góc.',
  })
  @ApiOkResponse({ type: MonitorZoneResponseDto })
  createZone(
    @Body() dto: CreateMonitorZoneDto,
  ): Promise<MonitorZoneResponseDto> {
    return this.service.createZone(dto);
  }

  @Patch('zones/:id')
  @ApiOperation({
    summary: 'Sửa vùng giám sát',
    description:
      'Đổi kích thước/lưới thì xoá trạng thái theo dõi xe hiện tại của vùng.',
  })
  @ApiOkResponse({ type: MonitorZoneResponseDto })
  updateZone(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMonitorZoneDto,
  ): Promise<MonitorZoneResponseDto> {
    return this.service.updateZone(id, dto);
  }

  @Delete('zones/:id')
  @ApiOperation({
    summary: 'Xoá vùng giám sát',
    description: 'Vùng đã có vi phạm thì chỉ tắt được, không xoá.',
  })
  @ApiOkResponse({ description: '{ status: "deleted" }' })
  removeZone(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ status: string }> {
    return this.service.removeZone(id);
  }

  @Post('zones/:id/calibration/preview')
  @ApiOperation({
    summary: 'Xem trước hiệu chỉnh',
    description:
      'Chụp ảnh mới từ camera, vẽ khung + lưới theo 4 góc đang chỉnh và trả ảnh nhìn từ trên xuống, ' +
      'sai số các đoạn kiểm tra. Không lưu gì.',
  })
  @ApiOkResponse({ type: CalibrationPreviewDto })
  previewCalibration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CalibrateZoneDto,
  ): Promise<CalibrationPreviewDto> {
    return this.service.calibrate(id, dto, false);
  }

  @Put('zones/:id/calibration')
  @ApiOperation({
    summary: 'Lưu hiệu chỉnh',
    description:
      'Lưu 4 góc + kích thước + lưới, xoá trạng thái theo dõi cũ, bỏ cảnh báo xê dịch và bắt đầu giám sát.',
  })
  @ApiOkResponse({ type: CalibrationPreviewDto })
  saveCalibration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CalibrateZoneDto,
  ): Promise<CalibrationPreviewDto> {
    return this.service.calibrate(id, dto, true);
  }

  @Post('zones/:id/reference')
  @ApiOperation({
    summary: 'Chụp ảnh nền (lúc vùng trống)',
    description:
      'Dùng cho cách trừ nền (mô hình thu nhỏ) và làm mốc kiểm tra camera xê dịch.',
  })
  @ApiOkResponse({ type: MonitorZoneResponseDto })
  captureReference(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MonitorZoneResponseDto> {
    return this.service.captureReference(id);
  }

  @Post('zones/:id/apply-drift-fix')
  @ApiOperation({
    summary: 'Áp dụng 4 góc đề xuất sau khi camera xê dịch',
    description:
      'Lấy 4 góc do so khớp ORB đề xuất, bỏ tạm dừng. Dùng trừ nền thì nên chụp lại ảnh nền.',
  })
  @ApiOkResponse({ type: MonitorZoneResponseDto })
  applyDriftFix(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MonitorZoneResponseDto> {
    return this.service.applyDriftSuggestion(id);
  }

  @Post('zones/:id/analyze-now')
  @ApiOperation({
    summary: 'Phân tích ngay',
    description:
      'Chụp + phân tích 1 lần như vòng giám sát thật (có thể sinh vi phạm), trả ma trận kèm ảnh.',
  })
  @ApiOkResponse({ type: ZoneSnapshotDto })
  analyzeNow(@Param('id', ParseUUIDPipe) id: string): Promise<ZoneSnapshotDto> {
    return this.service.analyzeNow(id);
  }

  @Get('zones/:id/export-config')
  @ApiOperation({
    summary: 'Xuất cấu hình vùng cho AI',
    description:
      'JSON ZoneConfig để chạy scripts/evaluate_parking.py dataset trên bộ ảnh tự gán nhãn.',
  })
  @ApiOkResponse({
    description: 'ZoneConfig (snake_case, đúng định dạng AI service nhận)',
  })
  exportConfig(@Param('id', ParseUUIDPipe) id: string): Promise<AiZoneConfig> {
    return this.service.exportConfig(id);
  }
}
