import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { UserRole } from '../util/auth.constants';

export class UpdateRoleDto {
  @ApiProperty({
    enum: UserRole,
    example: UserRole.SECURITY,
    description: 'Vai trò mới sẽ gán cho user.',
  })
  @IsEnum(UserRole)
  role!: UserRole;
}
