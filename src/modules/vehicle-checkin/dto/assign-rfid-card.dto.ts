import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsPositive, IsString } from 'class-validator';

export class AssignRfidCardDto {
  @ApiProperty({
    example: 'A1B2C3D4',
    description:
      'UID thẻ RFID bảo vệ nhập tay (chưa có đầu đọc riêng cho chức năng này).',
  })
  @IsString()
  @IsNotEmpty()
  cardUid!: string;

  @ApiProperty({
    example: 1,
    description: 'ID tài khoản được chọn từ kết quả tìm kiếm để gán thẻ.',
  })
  @IsInt()
  @IsPositive()
  userId!: number;
}

export class RfidCardOwnerInfoDto {
  @ApiProperty({ example: 2 })
  id!: number;

  @ApiProperty({ example: 'Trần Thị Bình', nullable: true })
  fullName!: string | null;

  @ApiProperty({ example: 'binh.tran@student.iuh.edu.vn' })
  email!: string;

  @ApiProperty({ example: '0909876543', nullable: true })
  phoneNumber!: string | null;
}

export class RfidCardAssignResponseDto {
  @ApiProperty({ example: 'A1B2C3D4' })
  cardUid!: string;

  @ApiProperty({ example: 1 })
  userId!: number;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ example: 'Nguyễn Văn An', nullable: true })
  assignedUserFullName!: string | null;

  @ApiProperty({ example: 'an.nguyen@student.iuh.edu.vn' })
  assignedUserEmail!: string;
}
