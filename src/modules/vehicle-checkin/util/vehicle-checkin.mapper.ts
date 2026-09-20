import { CheckinSession } from '../data-access/checkin-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import { User } from '../../auth/data-access/user.entity';
import { ParkingSessionResponseDto } from '../dto/create-parking-session.dto';
import { VehicleResponseDto } from '../dto/my-vehicle.dto';
import { RfidCardAssignResponseDto } from '../dto/assign-rfid-card.dto';

export function toParkingSessionResponseDto(
  session: CheckinSession,
): ParkingSessionResponseDto {
  return {
    id: session.id,
    userId: session.userId ?? null,
    vehicleId: session.vehicleId,
    packageId: session.packageId ?? null,
    entryTime: session.entryTime,
    exitTime: session.exitTime ?? null,
    entryPlate: session.entryPlate,
    exitPlate: session.exitPlate ?? null,
    entryImage: session.entryImage ?? null,
    exitImage: session.exitImage ?? null,
    status: session.status,
    feeToBePaid: session.feeToBePaid,
    feeCharged: session.feeCharged ?? null,
  };
}

export { toParkingSessionResponseDto as toCheckinSessionResponseDto };

export function toVehicleResponseDto(vehicle: Vehicle): VehicleResponseDto {
  return {
    id: vehicle.id,
    plate: vehicle.plate,
    vehicleType: vehicle.vehicleType ?? null,
    brandName: vehicle.brandName ?? null,
    isDefault: vehicle.isDefault,
    createdAt: vehicle.createdAt,
  };
}

export function toRfidCardAssignResponseDto(
  card: RfidCard,
  user: User,
): RfidCardAssignResponseDto {
  return {
    cardUid: card.cardUid,
    userId: card.userId,
    isActive: card.isActive,
    assignedUserFullName: user.fullName,
    assignedUserEmail: user.email,
  };
}
