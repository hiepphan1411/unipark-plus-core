import { CheckinSession } from '../data-access/checkin-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSessionResponseDto } from '../dto/create-parking-session.dto';
import { VehicleResponseDto } from '../dto/my-vehicle.dto';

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
