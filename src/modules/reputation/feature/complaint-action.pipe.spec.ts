import { BadRequestException } from '@nestjs/common';
import { ComplaintActionPipe } from './complaint-action.pipe';
import { ComplaintAction } from '../util/reputation.constants';

describe('ComplaintActionPipe - XuLyKhieuNaiDto', () => {
  it.each([ComplaintAction.ACCEPT, ComplaintAction.REJECT])(
    '%s thiếu ketQua → 400',
    async (action) => {
      const pipe = new ComplaintActionPipe(action);
      await expect(pipe.transform({})).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(pipe.transform({ ketQua: '' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    },
  );

  it('ESCALATE không bắt buộc ketQua', async () => {
    const dto = await new ComplaintActionPipe(
      ComplaintAction.ESCALATE,
    ).transform({});
    expect(dto.hanhDong).toBe(ComplaintAction.ESCALATE);
  });

  it('REJECT có ketQua hợp lệ thì qua', async () => {
    const dto = await new ComplaintActionPipe(ComplaintAction.REJECT).transform(
      { ketQua: 'Camera ghi rõ vi phạm' },
    );
    expect(dto.ketQua).toBe('Camera ghi rõ vi phạm');
  });
});
