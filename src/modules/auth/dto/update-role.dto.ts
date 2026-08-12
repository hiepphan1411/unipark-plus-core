import { IsEnum } from 'class-validator';
import { UserRole } from '../util/auth.constants';

export class UpdateRoleDto {
  @IsEnum(UserRole)
  role!: UserRole;
}
