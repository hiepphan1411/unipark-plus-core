import { ApiProperty } from '@nestjs/swagger';

export class PlateRecognitionResponseDto {
  @ApiProperty({ example: '59F198765' })
  plate!: string;

  @ApiProperty({ example: 0.92 })
  confidence!: number;

  @ApiProperty({
    nullable: true,
    description: 'Ảnh đã khoanh vùng biển số để khách hàng đối chiếu.',
  })
  annotatedImage!: string | null;

  @ApiProperty({
    example: 1,
    description: 'Số lần đã gọi AI service để đạt được kết quả này.',
  })
  attemptsUsed!: number;
}
