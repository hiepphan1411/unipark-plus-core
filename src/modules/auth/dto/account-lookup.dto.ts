import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';
import { UserRole } from '../util/auth.constants';

export class AccountLookupDto {
  @ApiProperty({
    example: 'an.nguyen@student.iuh.edu.vn',
    description: 'Email cần tìm tài khoản trong luồng quên mật khẩu.',
  })
  @IsEmail()
  email!: string;
}

export class AccountSummaryDto {
  @ApiProperty({
    example: 'c3b1a2f0-1234-4a5b-8c6d-abcdef123456',
    description:
      'Tham chiếu tạm thời tới tài khoản (sống 15 phút trong Redis). Hai bước tiếp theo ' +
      'dùng chuỗi này thay cho userId thật nên không lộ id nội bộ ra ngoài.',
  })
  accountRef!: string;

  @ApiPropertyOptional({
    example: 'Nguyễn Văn An',
    nullable: true,
    description: 'Họ tên hiển thị trên thẻ chọn tài khoản.',
  })
  fullName!: string | null;

  @ApiProperty({
    example: 'an***en@student.iuh.edu.vn',
    description: 'Email đã che bớt phần định danh.',
  })
  maskedEmail!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.STUDENT })
  role!: UserRole;

  @ApiProperty({
    example: '2026-09-01T08:00:00.000Z',
    description:
      'Ngày tạo tài khoản - giúp người dùng phân biệt khi có nhiều tài khoản.',
  })
  createdAt!: Date;
}

export class AccountLookupResponseDto {
  @ApiProperty({
    type: [AccountSummaryDto],
    description:
      'Danh sách tài khoản khớp với email. Hiện mỗi email chỉ gắn tối đa 1 tài khoản nên ' +
      'mảng có 0 hoặc 1 phần tử, nhưng client vẫn xử lý dạng danh sách để không phải đổi ' +
      'giao diện nếu về sau cho phép nhiều tài khoản trên cùng email.',
  })
  accounts!: AccountSummaryDto[];
}
