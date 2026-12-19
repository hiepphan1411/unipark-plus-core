import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import {
  User,
  USER_ID_NUMBER_UNIQUE_INDEX,
} from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import type { AdminUserRepository } from '../data-access/admin-user.repository';
import { AdminErrorMessage } from '../util/admin.constants';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService: mã số không được trùng', () => {
  const actor = { userId: 1 } as never;
  const create = {
    email: 'a@student.iuh.edu.vn',
    fullName: 'Nguyễn Văn A',
    password: '@Matkhau123',
    role: UserRole.STUDENT,
    userIdNumber: ' 22716371 ',
  };
  let repository: jest.Mocked<
    Pick<
      AdminUserRepository,
      | 'existsByEmail'
      | 'existsByIdNumber'
      | 'save'
      | 'findById'
      | 'detailExtras'
    >
  >;
  let service: AdminUsersService;

  beforeEach(() => {
    repository = {
      existsByEmail: jest.fn().mockResolvedValue(false),
      existsByIdNumber: jest.fn().mockResolvedValue(false),
      save: jest.fn((user: User) =>
        Promise.resolve(Object.assign(user, { id: 5 })),
      ),
      findById: jest
        .fn()
        .mockResolvedValue(
          Object.assign(new User(), { id: 5, role: UserRole.STUDENT }),
        ),
      detailExtras: jest.fn().mockResolvedValue({}),
    };
    service = new AdminUsersService(
      repository as unknown as AdminUserRepository,
      {} as never,
      {} as never,
      { getNumber: jest.fn().mockResolvedValue(100) } as never,
      { get: jest.fn().mockReturnValue(4) } as never,
      { log: jest.fn() } as never,
      {
        readPolicy: jest.fn().mockResolvedValue({ improvementThreshold: 50 }),
      } as never,
    );
  });

  const uniqueError = (constraint: string) =>
    new QueryFailedError(
      'INSERT',
      [],
      Object.assign(new Error('duplicate key'), { code: '23505', constraint }),
    );

  it('tạo tài khoản: bỏ khoảng trắng rồi lưu mã số', async () => {
    await service.create(create, actor);

    expect(repository.existsByIdNumber).toHaveBeenCalledWith(
      '22716371',
      undefined,
    );
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ userIdNumber: '22716371' }),
    );
  });

  it('tạo tài khoản: mã số đã có thì báo lỗi, không lưu', async () => {
    repository.existsByIdNumber.mockResolvedValue(true);

    await expect(service.create(create, actor)).rejects.toThrow(
      AdminErrorMessage.USER_ID_NUMBER_TAKEN,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('sửa tài khoản: bỏ qua chính tài khoản đó khi kiểm trùng', async () => {
    await service.update(5, { userIdNumber: '22716371' }, actor);

    expect(repository.existsByIdNumber).toHaveBeenCalledWith('22716371', 5);
  });

  it('sửa tài khoản: để trống mã số thì lưu NULL và không kiểm trùng', async () => {
    await service.update(5, { userIdNumber: '  ' }, actor);

    expect(repository.existsByIdNumber).not.toHaveBeenCalled();
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ userIdNumber: null }),
    );
  });

  it('hai yêu cầu cùng lúc: lỗi từ chỉ mục được đổi thành 409', async () => {
    repository.save.mockRejectedValue(uniqueError(USER_ID_NUMBER_UNIQUE_INDEX));

    await expect(service.create(create, actor)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('lỗi trùng ở cột khác thì giữ nguyên lỗi gốc', async () => {
    const error = uniqueError('UQ_users_email');
    repository.save.mockRejectedValue(error);

    await expect(service.create(create, actor)).rejects.toBe(error);
  });
});
