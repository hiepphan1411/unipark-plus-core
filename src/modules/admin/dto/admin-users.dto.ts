import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AdminPageQueryDto } from './admin-common.dto';
import { UserRole, UserStatus } from '../../auth/util/auth.constants';
import { MIN_ADMIN_PASSWORD_LENGTH } from '../util/admin.constants';

export const USER_SORTS = [
  'newest',
  'oldest',
  'name',
  'reputation_asc',
  'reputation_desc',
] as const;
export type UserSort = (typeof USER_SORTS)[number];

export class ListUsersQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ enum: USER_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(USER_SORTS)
  sort: UserSort = 'newest';
}

export class CreateUserDto {
  @ApiProperty({
    example: 'nguyenvana@student.iuh.edu.vn',
    description: 'Email hoặc tên đăng nhập',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  email!: string;

  @ApiProperty({ example: 'Nguyễn Văn A' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: '@Matkhau123' })
  @IsString()
  @MinLength(MIN_ADMIN_PASSWORD_LENGTH)
  @MaxLength(64)
  password!: string;

  @ApiProperty({ enum: UserRole })
  @IsEnum(UserRole)
  role!: UserRole;

  @ApiPropertyOptional({ example: '0901234567' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phoneNumber?: string;

  @ApiPropertyOptional({ example: '22716371', description: 'MSSV / mã cán bộ' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  userIdNumber?: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phoneNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  userIdNumber?: string;

  @ApiPropertyOptional({
    enum: UserRole,
    description: 'Đổi vai trò sẽ thu hồi mọi phiên đăng nhập',
  })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

export class AdminUserItemDto {
  @ApiProperty() id!: number;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) fullName!: string | null;
  @ApiProperty({ type: String, nullable: true }) phoneNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) userIdNumber!: string | null;
  @ApiProperty({ enum: UserRole }) role!: UserRole;
  @ApiProperty({ enum: UserStatus }) status!: UserStatus;
  @ApiProperty() reputationPoint!: number;
  @ApiProperty({ description: 'Điểm dưới ngưỡng cảnh báo trong Cài đặt' })
  belowWarning!: boolean;
  @ApiProperty() emailVerified!: boolean;
  @ApiProperty() createdAt!: Date;
}

export class AdminUserDetailDto extends AdminUserItemDto {
  @ApiProperty({ type: String, nullable: true }) gender!: string | null;
  @ApiProperty({ type: String, nullable: true }) dateOfBirth!: string | null;
  @ApiProperty({ example: '150000.00' }) walletBalance!: string;
  @ApiProperty() vehicles!: {
    id: number;
    plate: string;
    vehicleType: string | null;
    brandName: string | null;
    isDefault: boolean;
  }[];
  @ApiProperty() rfidCards!: {
    cardUid: string;
    isActive: boolean;
    assignedAt: Date;
  }[];
  @ApiProperty() stats!: {
    totalSessions: number;
    inLot: boolean;
    violations30d: number;
    /** Configured window for the legacy violations30d counter; defaults to 30. */
    violationsWindowDays?: number;
    transactions: number;
  };
  @ApiProperty() recentReputation!: {
    id: string;
    eventType: string;
    impactPoints: number;
    pointsAfter: number;
    occurredAt: Date;
  }[];
}

export class AccountSearchItemDto {
  @ApiProperty() id!: number;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) fullName!: string | null;
  @ApiProperty({ type: String, nullable: true }) phoneNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) userIdNumber!: string | null;
  @ApiProperty({ enum: UserRole }) role!: UserRole;
}
