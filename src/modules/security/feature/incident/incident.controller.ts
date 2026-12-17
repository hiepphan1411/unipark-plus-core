import {
  Controller,
  Get,
  Patch,
  Param,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IncidentService } from './incident.service';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import { AuthGuard } from '@nestjs/passport';

@ApiTags('Security / Incidents')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('security/incidents')
export class IncidentController {
  constructor(private readonly incidentService: IncidentService) {}

  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các sự cố / cảnh báo an ninh' })
  async getIncidents() {
    return this.incidentService.getIncidents();
  }

  @Roles(UserRole.ADMIN, UserRole.SECURITY)
  @Patch(':id/resolve')
  @ApiOperation({ summary: 'Xử lý sự cố' })
  async resolveIncident(@Param('id', ParseIntPipe) id: number) {
    return this.incidentService.resolveIncident(id);
  }
}
