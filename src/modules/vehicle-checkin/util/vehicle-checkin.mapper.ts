import { CheckinSession } from '../data-access/checkin-session.entity';
import { CheckinSessionResponseDto } from '../dto/checkin.dto';

export function toCheckinSessionResponseDto(
  session: CheckinSession,
): CheckinSessionResponseDto {
  return {
    id: session.id,
    vehicleId: session.vehicleId,
    status: session.status,
    checkedInAt: session.checkedInAt,
    checkedOutAt: session.checkedOutAt,
  };
}
