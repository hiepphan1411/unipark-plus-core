import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminVehicleRepository } from '../data-access/admin-vehicle.repository';
import {
  AdminVehicleItemDto,
  ListVehiclesQueryDto,
  TransferVehicleDto,
  UpdateVehicleDto,
  VehicleOwnershipDocument,
} from '../dto/admin-vehicles.dto';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { UserStatus } from '../../auth/util/auth.constants';
import type { Paginated } from '../dto/admin-common.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { toAdminVehicleItem } from '../util/admin.mapper';
import { AdminAuditService } from './admin-audit.service';
import { normalizePlate } from '../../vehicle-checkin/util/plate-normalizer.util';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const OWNERSHIP_DOCUMENT_LABELS: Record<VehicleOwnershipDocument, string> = {
  [VehicleOwnershipDocument.VEHICLE_REGISTRATION]: 'Giấy đăng ký xe',
  [VehicleOwnershipDocument.SALE_CONTRACT]: 'Giấy mua bán xe',
  [VehicleOwnershipDocument.OTHER]: 'Giấy tờ khác',
};

@Injectable()
export class AdminVehiclesService {
  constructor(
    private readonly repository: AdminVehicleRepository,
    private readonly audit: AdminAuditService,
    private readonly userRepository: AdminUserRepository,
    private readonly notificationService: NotificationService,
  ) {}

  async list(
    query: ListVehiclesQueryDto,
  ): Promise<Paginated<AdminVehicleItemDto>> {
    const [vehicles, total] = await this.repository.findPage(
      query,
      query.page,
      query.limit,
    );
    const inLot = await this.repository.idsInLot(vehicles.map((v) => v.id));
    return {
      items: vehicles.map((v) => toAdminVehicleItem(v, inLot.has(v.id))),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async update(
    id: number,
    dto: UpdateVehicleDto,
    actor: RequestUser,
  ): Promise<AdminVehicleItemDto> {
    const vehicle = await this.requireVehicle(id);
    if (dto.plate !== undefined) {
      const plate = normalizePlate(dto.plate);
      if (!plate)
        throw new BadRequestException(AdminErrorMessage.VEHICLE_NOT_FOUND);
      if (
        plate !== vehicle.plate &&
        (await this.repository.plateTaken(plate, id))
      ) {
        throw new ConflictException(AdminErrorMessage.PLATE_TAKEN);
      }
      vehicle.plate = plate;
    }
    if (dto.vehicleType !== undefined) vehicle.vehicleType = dto.vehicleType;
    if (dto.brandName !== undefined)
      vehicle.brandName = dto.brandName.trim() || null;
    const saved = await this.repository.save(vehicle);
    void this.audit.log(actor, `sửa phương tiện #${id} (${saved.plate})`);
    const inLot = await this.repository.idsInLot([id]);
    return toAdminVehicleItem(saved, inLot.has(id));
  }

  // Xóa mềm để lịch sử gửi xe cũ vẫn tra được biển số
  async remove(id: number, actor: RequestUser): Promise<{ status: string }> {
    const vehicle = await this.requireVehicle(id);
    if ((await this.repository.idsInLot([id])).has(id)) {
      throw new BadRequestException(
        'Xe đang ở trong bãi - chờ xe ra rồi mới xóa',
      );
    }
    vehicle.isDelete = true;
    vehicle.isDefault = false;
    await this.repository.save(vehicle);
    void this.audit.log(actor, `xóa phương tiện #${id} (${vehicle.plate})`);
    return { status: 'deleted' };
  }

  /**
   * Chuyển chủ xe sau khi admin đối chiếu giấy tờ: bán xe mà chủ cũ quên gỡ, hoặc ai đó khai
   * nhầm/khai gian biển của người khác. Người dùng không tự giành biển được (registerMyVehicle
   * trả 409), nên đây là đường duy nhất - bắt buộc ghi loại giấy tờ + cách xác minh, ghi nhật
   * ký và báo cả hai bên để chủ cũ phản đối được nếu không phải họ đồng ý.
   */
  async transferOwner(
    id: number,
    dto: TransferVehicleDto,
    actor: RequestUser,
  ): Promise<AdminVehicleItemDto> {
    const vehicle = await this.requireVehicle(id);
    if (vehicle.userId === dto.toUserId) {
      throw new BadRequestException(AdminErrorMessage.VEHICLE_SAME_OWNER);
    }
    // Xe đang gửi thì phiên gắn với chủ cũ - đổi chủ lúc này làm lượt ra tính tiền nhầm người
    if ((await this.repository.idsInLot([id])).has(id)) {
      throw new BadRequestException(AdminErrorMessage.VEHICLE_IN_LOT);
    }
    const target = await this.userRepository.findById(dto.toUserId);
    if (!target) {
      throw new NotFoundException(AdminErrorMessage.USER_NOT_FOUND);
    }
    if (target.status !== UserStatus.ACTIVE) {
      throw new BadRequestException(AdminErrorMessage.TRANSFER_TARGET_INACTIVE);
    }

    const previousOwnerId = vehicle.userId;
    const note = dto.note.trim();
    vehicle.userId = target.id;
    vehicle.user = target;
    vehicle.isDefault =
      (await this.repository.countActiveByUser(target.id)) === 0;
    const saved = await this.repository.save(vehicle);
    if (previousOwnerId) {
      await this.repository.ensureDefaultVehicle(previousOwnerId);
    }

    void this.audit.log(
      actor,
      `chuyển chủ phương tiện #${id} (${saved.plate}) từ tài khoản #${previousOwnerId ?? '-'} sang #${target.id}, ` +
        `giấy tờ: ${OWNERSHIP_DOCUMENT_LABELS[dto.document]}, xác minh: ${note}`,
    );
    const data = { vehicleId: String(id), plate: saved.plate };
    if (previousOwnerId) {
      void this.notificationService.send({
        userId: previousOwnerId,
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        title: 'Xe đã được chuyển sang tài khoản khác',
        body:
          `Quản trị viên đã chuyển xe ${saved.plate} sang tài khoản khác sau khi đối chiếu ` +
          `${OWNERSHIP_DOCUMENT_LABELS[dto.document].toLowerCase()}. Nếu bạn không bán hay cho xe này, hãy liên hệ ban quản lý bãi ngay.`,
        data,
      });
    }
    void this.notificationService.send({
      userId: target.id,
      type: NotificationType.SYSTEM_ANNOUNCEMENT,
      title: 'Xe đã được thêm vào tài khoản của bạn',
      body: `Xe ${saved.plate} đã được chuyển sang tài khoản của bạn. Từ lượt sau bạn ra vào bằng thẻ hoặc điện thoại của mình.`,
      data,
    });
    return toAdminVehicleItem(saved, false);
  }

  private async requireVehicle(id: number): Promise<Vehicle> {
    const vehicle = await this.repository.findById(id);
    if (!vehicle)
      throw new NotFoundException(AdminErrorMessage.VEHICLE_NOT_FOUND);
    return vehicle;
  }
}
