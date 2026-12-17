import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  GateAuditChainStatusDto,
  GateAuditLogDto,
  GateAuditQueryDto,
} from '../dto/gate-audit.dto';
import { GateAuditService } from './gate-audit.service';

@ApiTags('Vehicle & Checkin')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('vehicle-checkin/gate-audit')
export class GateAuditController {
  constructor(private readonly gateAuditService: GateAuditService) {}

  @Get()
  @ApiOperation({
    summary: 'Nhật ký can thiệp cổng',
    description:
      'Mọi lượt cổng mở không qua luồng tự động thẻ/điện thoại + AI: bảo vệ cho vào/ra bằng tay, ' +
      'nút khẩn cấp bấm nhanh, barrier mở không có lệnh máy chủ (giữ nút 3 giây). Mỗi dòng có ' +
      'người bấm, lý do, giấy tờ đã đối chiếu, IP; mới nhất lên đầu.',
  })
  @ApiOkResponse({ type: GateAuditLogDto, isArray: true })
  list(@Query() query: GateAuditQueryDto): Promise<GateAuditLogDto[]> {
    return this.gateAuditService.list(query);
  }

  @Get('verify')
  @ApiOperation({
    summary: 'Kiểm tra chuỗi băm của nhật ký can thiệp cổng',
    description:
      'Tính lại SHA-256 từng dòng theo thứ tự chain_seq. ok=false kèm brokenAt là có dòng bị ' +
      'sửa, xoá hoặc chèn lén ngoài ứng dụng. Chỉ đọc, không thay đổi gì.',
  })
  @ApiOkResponse({ type: GateAuditChainStatusDto })
  verify(): Promise<GateAuditChainStatusDto> {
    return this.gateAuditService.verify();
  }
}
