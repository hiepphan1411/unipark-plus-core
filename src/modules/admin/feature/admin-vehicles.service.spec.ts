import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminVehiclesService } from './admin-vehicles.service';
import { AdminVehicleRepository } from '../data-access/admin-vehicle.repository';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { AdminAuditService } from './admin-audit.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import { User } from '../../auth/data-access/user.entity';
import { UserStatus } from '../../auth/util/auth.constants';
import { VehicleOwnershipDocument } from '../dto/admin-vehicles.dto';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

describe('AdminVehiclesService.transferOwner', () => {
  const actor = { userId: 1, role: 'admin' } as RequestUser;
  const dto = {
    toUserId: 57,
    document: VehicleOwnershipDocument.VEHICLE_REGISTRATION,
    note: 'Đối chiếu cà vẹt bản gốc',
  };
  let service: AdminVehiclesService;
  let repository: jest.Mocked<
    Pick<
      AdminVehicleRepository,
      | 'findById'
      | 'idsInLot'
      | 'save'
      | 'countActiveByUser'
      | 'ensureDefaultVehicle'
    >
  >;
  let users: jest.Mocked<Pick<AdminUserRepository, 'findById'>>;
  let audit: { log: jest.Mock };
  let notifications: { send: jest.Mock };

  const vehicle = () =>
    Object.assign(new Vehicle(), {
      id: 7,
      plate: '59F112345',
      userId: 42,
      isDefault: true,
      isDelete: false,
    });
  const buyer = Object.assign(new User(), {
    id: 57,
    status: UserStatus.ACTIVE,
  });

  beforeEach(() => {
    repository = {
      findById: jest.fn().mockResolvedValue(vehicle()),
      idsInLot: jest.fn().mockResolvedValue(new Set()),
      save: jest.fn(async (v: Vehicle) => v),
      countActiveByUser: jest.fn().mockResolvedValue(0),
      ensureDefaultVehicle: jest.fn().mockResolvedValue(undefined),
    };
    users = { findById: jest.fn().mockResolvedValue(buyer) };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    notifications = { send: jest.fn().mockResolvedValue(undefined) };
    service = new AdminVehiclesService(
      repository as unknown as AdminVehicleRepository,
      audit as unknown as AdminAuditService,
      users as unknown as AdminUserRepository,
      notifications as unknown as NotificationService,
    );
  });

  it('chuyển xe sang người mua: đổi chủ, xe đầu tiên thành mặc định, ghi nhật ký kèm giấy tờ, báo cả hai bên', async () => {
    const result = await service.transferOwner(7, dto, actor);

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7, userId: 57, isDefault: true }),
    );
    expect(repository.ensureDefaultVehicle).toHaveBeenCalledWith(42);
    expect(audit.log).toHaveBeenCalledWith(
      actor,
      expect.stringContaining('Giấy đăng ký xe'),
    );
    expect(notifications.send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
    expect(notifications.send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 57 }),
    );
    expect(result.inLot).toBe(false);
  });

  it('người nhận đã có xe khác: xe chuyển sang không chiếm quyền xe mặc định', async () => {
    repository.countActiveByUser.mockResolvedValue(2);

    await service.transferOwner(7, dto, actor);

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 57, isDefault: false }),
    );
  });

  it('xe đang trong bãi: từ chối, không đổi gì', async () => {
    repository.idsInLot.mockResolvedValue(new Set([7]));

    await expect(service.transferOwner(7, dto, actor)).rejects.toThrow(
      BadRequestException,
    );
    expect(repository.save).not.toHaveBeenCalled();
    expect(notifications.send).not.toHaveBeenCalled();
  });

  it('tài khoản nhận không tồn tại hoặc bị khóa: từ chối', async () => {
    users.findById.mockResolvedValueOnce(null);
    await expect(service.transferOwner(7, dto, actor)).rejects.toThrow(
      NotFoundException,
    );

    users.findById.mockResolvedValueOnce(
      Object.assign(new User(), { id: 57, status: UserStatus.LOCKED }),
    );
    await expect(service.transferOwner(7, dto, actor)).rejects.toThrow(
      BadRequestException,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('chuyển cho chính chủ hiện tại: từ chối', async () => {
    await expect(
      service.transferOwner(7, { ...dto, toUserId: 42 }, actor),
    ).rejects.toThrow(BadRequestException);
  });
});
