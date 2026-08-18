import { ParkingSession } from '../data-access/parking-session.entity';
import { ParkingSessionResponseDto } from '../dto/create-parking-session.dto';

export function toParkingSessionResponseDto(
  session: ParkingSession,
): ParkingSessionResponseDto {
  return {
    id: session.id,
    userId: session.userId,
    vehicleId: session.vehicleId,
    entryTime: session.entryTime,
    exitTime: session.exitTime,
    entryPlate: session.entryPlate,
    exitPlate: session.exitPlate,
    entryImage: session.entryImage,
    exitImage: session.exitImage,
    status: session.status,
    feeToBePaid: session.feeToBePaid,
  };
}
