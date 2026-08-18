import { UserRole, UserStatus } from '../util/auth.constants';

export class UserResponseDto {
  id!: number;
  userIdNumber!: string | null;
  email!: string;
  role!: UserRole;
  status!: UserStatus;
  fullName!: string | null;
  phoneNumber!: string | null;
  reputationPoint!: number;
  createdAt!: Date;
}
