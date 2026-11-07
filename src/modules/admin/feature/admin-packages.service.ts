import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import {
  ADMIN_POLICY,
  AdminPolicyValues,
} from '../util/admin-parameters.policy';
import { AdminPackageRepository } from '../data-access/admin-package.repository';
import {
  AdminPackageDto,
  CreatePackageDto,
  UpdatePackageDto,
} from '../dto/admin-packages.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { toAdminPackage } from '../util/admin.mapper';
import { AdminAuditService } from './admin-audit.service';
import { ServicePackage } from '../../payment/data-access/service-package.entity';
import { isServicePackageReferenceError } from '../../payment/util/service-package-reference.util';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@Injectable()
export class AdminPackagesService {
  constructor(
    private readonly repository: AdminPackageRepository,
    private readonly audit: AdminAuditService,
    private readonly parameters: SystemParametersService,
  ) {}

  async list(): Promise<AdminPackageDto[]> {
    const [packages, usage, purchases] = await Promise.all([
      this.repository.findAll(),
      this.repository.usageCounts(),
      this.repository.purchaseCounts(),
    ]);
    return packages.map((p) =>
      toAdminPackage(p, usage.get(p.id) ?? 0, purchases.get(p.id) ?? 0),
    );
  }

  async create(
    dto: CreatePackageDto,
    actor: RequestUser,
  ): Promise<AdminPackageDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    this.assertPackageBounds(dto, policy);
    const servicePackage = Object.assign(new ServicePackage(), {
      name: dto.name.trim(),
      price: dto.price.toFixed(2),
      durationDays: dto.durationDays,
      targetRole: dto.targetRole,
      description: dto.description?.trim() || null,
      isActive: dto.isActive ?? true,
    });
    const saved = await this.repository.save(servicePackage);
    void this.audit.log(actor, `tạo gói dịch vụ #${saved.id} "${saved.name}"`);
    return toAdminPackage(saved, 0, 0);
  }

  async update(
    id: number,
    dto: UpdatePackageDto,
    actor: RequestUser,
  ): Promise<AdminPackageDto> {
    const servicePackage = await this.requirePackage(id);
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    this.assertPackageBounds(dto, policy);
    if (dto.name !== undefined) servicePackage.name = dto.name.trim();
    if (dto.price !== undefined) servicePackage.price = dto.price.toFixed(2);
    if (dto.durationDays !== undefined)
      servicePackage.durationDays = dto.durationDays;
    if (dto.targetRole !== undefined)
      servicePackage.targetRole = dto.targetRole;
    if (dto.description !== undefined)
      servicePackage.description = dto.description.trim() || null;
    if (dto.isActive !== undefined) servicePackage.isActive = dto.isActive;
    const saved = await this.repository.save(servicePackage);
    void this.audit.log(actor, `sửa gói dịch vụ #${id} "${saved.name}"`);
    return this.withUsage(saved);
  }

  async setVisibility(
    id: number,
    isActive: boolean,
    actor: RequestUser,
  ): Promise<AdminPackageDto> {
    const servicePackage = await this.requirePackage(id);
    servicePackage.isActive = isActive;
    const saved = await this.repository.save(servicePackage);
    void this.audit.log(
      actor,
      `${isActive ? 'hiện' : 'ẩn'} gói dịch vụ #${id}`,
    );
    return this.withUsage(saved);
  }

  // Giữ mọi lịch sử mua/gửi xe, kể cả bản mua đã hết hạn, hủy hoặc hoàn tiền.
  async remove(id: number, actor: RequestUser): Promise<{ status: string }> {
    const result = await this.repository.remove(id).catch((error: unknown) => {
      if (isServicePackageReferenceError(error))
        throw new ConflictException(AdminErrorMessage.PACKAGE_IN_USE);
      throw error;
    });
    if (result.status === 'not_found')
      throw new NotFoundException(AdminErrorMessage.PACKAGE_NOT_FOUND);
    if (result.status === 'in_use')
      throw new ConflictException(AdminErrorMessage.PACKAGE_IN_USE);
    const { servicePackage } = result;
    void this.audit.log(
      actor,
      `xóa gói dịch vụ #${id} "${servicePackage.name}"`,
    );
    return { status: 'deleted' };
  }

  private assertPackageBounds(
    dto: UpdatePackageDto,
    policy: AdminPolicyValues,
  ): void {
    if (
      dto.price !== undefined &&
      (!Number.isSafeInteger(dto.price) ||
        dto.price < 0 ||
        dto.price > policy.maxServicePackagePrice)
    ) {
      throw new BadRequestException(
        `Giá gói phải là số nguyên từ 0 đến ${policy.maxServicePackagePrice} đồng.`,
      );
    }
    if (
      dto.durationDays !== undefined &&
      (!Number.isSafeInteger(dto.durationDays) ||
        dto.durationDays < 1 ||
        dto.durationDays > policy.maxServicePackageDurationDays)
    ) {
      throw new BadRequestException(
        `Thời hạn gói phải là số nguyên từ 1 đến ${policy.maxServicePackageDurationDays} ngày.`,
      );
    }
  }

  private async withUsage(
    servicePackage: ServicePackage,
  ): Promise<AdminPackageDto> {
    const [usage, purchases] = await Promise.all([
      this.repository.usageCounts(),
      this.repository.purchaseCounts(),
    ]);
    return toAdminPackage(
      servicePackage,
      usage.get(servicePackage.id) ?? 0,
      purchases.get(servicePackage.id) ?? 0,
    );
  }

  private async requirePackage(id: number): Promise<ServicePackage> {
    const servicePackage = await this.repository.findById(id);
    if (!servicePackage)
      throw new NotFoundException(AdminErrorMessage.PACKAGE_NOT_FOUND);
    return servicePackage;
  }
}
