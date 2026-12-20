import { ParkingSession } from '../data-access/parking-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import { Gate } from '../data-access/gate.entity';
import { User } from '../../auth/data-access/user.entity';
import { ParkingSessionResponseDto } from '../dto/create-parking-session.dto';
import { VehicleResponseDto } from '../dto/my-vehicle.dto';
import { RfidCardAssignResponseDto } from '../dto/assign-rfid-card.dto';
import { GateCameraDto, GateResponseDto } from '../dto/gate-response.dto';

function getDurationMinutes(session: ParkingSession): number | null {
  if (session.durationMinutes != null) {
    return session.durationMinutes;
  }
  if (!session.exitTime) {
    return null;
  }
  const diffMs = session.exitTime.getTime() - session.entryTime.getTime();
  return Math.max(0, Math.round(diffMs / 60_000));
}

export function toParkingSessionResponseDto(
  session: ParkingSession,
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
    checkoutPaymentMethod: session.checkoutPaymentMethod ?? null,
    paymentTransactionId: session.paymentTransactionId ?? null,
    durationMinutes: getDurationMinutes(session),
    overnightPenalty:
      session.overnightPenalty != null
        ? Number(session.overnightPenalty)
        : null,
    reputationDiscount:
      session.reputationDiscount != null
        ? Number(session.reputationDiscount)
        : null,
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

function toGateCameraDto(
  camera?: { id: string; cameraCode: string; ipCamera?: string | null } | null,
): GateCameraDto | null {
  if (!camera) return null;
  return {
    id: camera.id,
    cameraCode: camera.cameraCode,
    ipCamera: camera.ipCamera ?? null,
  };
}

export function toGateResponseDto(gate: Gate): GateResponseDto {
  return {
    id: gate.id,
    code: gate.code,
    name: gate.name,
    entryCamera: toGateCameraDto(gate.entryCamera),
    exitCamera: toGateCameraDto(gate.exitCamera),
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
