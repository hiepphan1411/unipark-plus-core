import { UserRole } from '../util/auth.constants';

export class UserResponseDto {
  id!: string;
  email!: string;
  role!: UserRole;
}
