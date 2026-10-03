import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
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
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../../common/decorators/current-user.decorator';
import { Roles } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import {
  CreateSystemParameterDto,
  ListSystemParametersQueryDto,
  SystemParameterDto,
  UpdateSystemParameterDto,
} from '../../dto/system-parameters.dto';
import { SystemParametersService } from './system-parameters.service';

@ApiTags('System - Parameters')
@ApiBearerAuth('access-token')
@Roles(UserRole.ADMIN)
@Controller('system/parameters')
export class SystemParametersController {
  constructor(private readonly service: SystemParametersService) {}

  @Get()
  @ApiOperation({
    summary: 'List system parameters',
    description:
      'Returns active system parameters. Secret values are masked by default.',
  })
  @ApiOkResponse({ type: [SystemParameterDto] })
  list(
    @Query() query: ListSystemParametersQueryDto,
  ): Promise<SystemParameterDto[]> {
    return this.service.list(query);
  }

  @Get('by-tag/:tag')
  @ApiOperation({
    summary: 'Get a system parameter by tag',
    description:
      'Lookup is admin-only. Secret values are masked by default.',
  })
  @ApiOkResponse({ type: SystemParameterDto })
  @ApiNotFoundResponse({ description: 'System parameter not found.' })
  getByTag(@Param('tag') tag: string): Promise<SystemParameterDto> {
    return this.service.getByTag(tag);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a system parameter',
    description:
      'Tag is normalized to uppercase and must be unique among non-deleted rows.',
  })
  @ApiCreatedResponse({ type: SystemParameterDto })
  @ApiConflictResponse({ description: 'Tag already exists.' })
  create(
    @CurrentUser() user: RequestUser,
    @Body() dto: CreateSystemParameterDto,
  ): Promise<SystemParameterDto> {
    return this.service.create(dto, user.userId);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update a system parameter',
    description:
      'Secret values are only replaced when a non-empty value/defaultValue is submitted.',
  })
  @ApiOkResponse({ type: SystemParameterDto })
  @ApiConflictResponse({ description: 'Tag already exists.' })
  @ApiNotFoundResponse({ description: 'System parameter not found.' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
    @Body() dto: UpdateSystemParameterDto,
  ): Promise<SystemParameterDto> {
    return this.service.update(id, dto, user.userId);
  }
}
