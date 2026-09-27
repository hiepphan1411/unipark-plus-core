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
  UpdateVehicleDto,
} from '../dto/admin-vehicles.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { toAdminVehicleItem } from '../util/admin.mapper';
import { AdminAuditService } from './admin-audit.service';
import { normalizePlate } from '../../vehicle-checkin/util/plate-normalizer.util';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@Injectable()
export class AdminVehiclesService {
  constructor(
    private readonly repository: AdminVehicleRepository,
    private readonly audit: AdminAuditService,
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

  private async requireVehicle(id: number): Promise<Vehicle> {
    const vehicle = await this.repository.findById(id);
    if (!vehicle)
      throw new NotFoundException(AdminErrorMessage.VEHICLE_NOT_FOUND);
    return vehicle;
  }
}
