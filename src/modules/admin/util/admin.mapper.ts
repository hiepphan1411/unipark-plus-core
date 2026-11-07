import { User } from '../../auth/data-access/user.entity';
import type {
  AccountSearchItemDto,
  AdminUserItemDto,
} from '../dto/admin-users.dto';
import type {
  RfidCardItemDto,
  RfidHistoryItemDto,
  RfidOwnerDto,
} from '../dto/admin-rfid.dto';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardHistory } from '../data-access/rfid-card-history.entity';
import { getRfidCardStatus } from '../../rfid-card/util/rfid-card-status.util';
import type { AdminVehicleItemDto } from '../dto/admin-vehicles.dto';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import type { AdminPackageDto } from '../dto/admin-packages.dto';
import { ServicePackage } from '../../payment/data-access/service-package.entity';

export function toAdminUserItem(
  user: User,
  warningThreshold: number,
): AdminUserItemDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
    userIdNumber: user.userIdNumber,
    role: user.role,
    status: user.status,
    reputationPoint: user.reputationPoint,
    belowWarning: user.reputationPoint < warningThreshold,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

export function toAccountSearchItem(user: User): AccountSearchItemDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
    userIdNumber: user.userIdNumber,
    role: user.role,
  };
}

export function toRfidOwner(user: User): RfidOwnerDto {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phoneNumber: user.phoneNumber,
  };
}

export function toRfidCardItem(card: RfidCard): RfidCardItemDto {
  return {
    cardUid: card.cardUid,
    isActive: card.isActive,
    status: getRfidCardStatus(card),
    lockedAt: card.lockedAt,
    lostAt: card.lostAt,
    issuedAt: card.issuedAt,
    owner: card.user ? toRfidOwner(card.user) : null,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

export function toRfidHistoryItem(row: RfidCardHistory): RfidHistoryItemDto {
  return {
    id: row.id,
    cardUid: row.cardUid,
    action: row.action,
    user: row.user ? toRfidOwner(row.user) : null,
    actorName: row.actor ? (row.actor.fullName ?? row.actor.email) : null,
    note: row.note,
    createdAt: row.createdAt,
  };
}

export function toAdminVehicleItem(
  vehicle: Vehicle,
  inLot: boolean,
): AdminVehicleItemDto {
  return {
    id: vehicle.id,
    plate: vehicle.plate,
    vehicleType: vehicle.vehicleType ?? null,
    brandName: vehicle.brandName ?? null,
    isDefault: vehicle.isDefault,
    inLot,
    owner: vehicle.user
      ? {
          id: vehicle.user.id,
          fullName: vehicle.user.fullName,
          email: vehicle.user.email,
          role: vehicle.user.role,
        }
      : null,
    createdAt: vehicle.createdAt,
  };
}

export function toAdminPackage(
  servicePackage: ServicePackage,
  usageCount: number,
  purchaseCount: number,
): AdminPackageDto {
  return {
    id: servicePackage.id,
    name: servicePackage.name,
    price: servicePackage.price,
    durationDays: servicePackage.durationDays,
    targetRole: servicePackage.targetRole,
    description: servicePackage.description ?? null,
    isActive: servicePackage.isActive,
    usageCount,
    purchaseCount,
    canDelete: usageCount === 0 && purchaseCount === 0,
    createdAt: servicePackage.createdAt,
    updatedAt: servicePackage.updatedAt,
  };
}
