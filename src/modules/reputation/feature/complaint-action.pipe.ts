import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { XuLyKhieuNaiDto } from '../dto/xu-ly-khieu-nai.dto';
import { ComplaintAction } from '../util/reputation.constants';

// Gán hanhDong theo endpoint rồi validate lại - ketQua chỉ bắt buộc với accept/reject
@Injectable()
export class ComplaintActionPipe implements PipeTransform<
  unknown,
  Promise<XuLyKhieuNaiDto>
> {
  constructor(private readonly action: ComplaintAction) {}

  async transform(value: unknown): Promise<XuLyKhieuNaiDto> {
    const dto = plainToInstance(XuLyKhieuNaiDto, value ?? {});
    dto.hanhDong = this.action;
    const errors = await validate(dto);
    if (errors.length > 0) {
      throw new BadRequestException(
        errors.flatMap((error) => Object.values(error.constraints ?? {})),
      );
    }
    return dto;
  }
}
