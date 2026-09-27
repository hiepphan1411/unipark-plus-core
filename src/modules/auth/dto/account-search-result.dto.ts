import { ApiProperty } from '@nestjs/swagger';
import { UserRole } from '../util/auth.constants';

export class AccountSearchResultDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: '20123456', nullable: true })
  userIdNumber!: string | null;

  @ApiProperty({ example: 'Nguyễn Văn An', nullable: true })
  fullName!: string | null;

  @ApiProperty({ example: 'an.nguyen@student.iuh.edu.vn' })
  email!: string;

  @ApiProperty({ example: '0901234567', nullable: true })
  phoneNumber!: string | null;

  @ApiProperty({ enum: UserRole, example: UserRole.STUDENT })
  role!: UserRole;
}
