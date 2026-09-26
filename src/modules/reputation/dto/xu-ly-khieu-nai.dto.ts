import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import {
  ComplaintAction,
  ReputationErrorMessage,
} from '../util/reputation.constants';

export function isResultRequired(action?: ComplaintAction): boolean {
  return action === ComplaintAction.ACCEPT || action === ComplaintAction.REJECT;
}

// Dùng chung cho accept/reject/escalate - hanhDong do ComplaintActionPipe gán theo endpoint
export class XuLyKhieuNaiDto {
  hanhDong?: ComplaintAction;

  @ApiPropertyOptional({
    example: 'Ảnh camera cho thấy xe đậu đúng ô',
    description: 'Bắt buộc khi chấp nhận hoặc từ chối',
  })
  @ValidateIf(
    (o: XuLyKhieuNaiDto) =>
      isResultRequired(o.hanhDong) || o.ketQua !== undefined,
  )
  @IsString({ message: ReputationErrorMessage.RESULT_REQUIRED })
  @IsNotEmpty({ message: ReputationErrorMessage.RESULT_REQUIRED })
  @MaxLength(2000)
  ketQua?: string;
}
