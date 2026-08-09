import { GuestVisit } from '../data-access/guest-visit.entity';
import { GuestResponseDto } from '../dto/guest-response.dto';

export function toGuestResponseDto(guestVisit: GuestVisit): GuestResponseDto {
  return {
    id: guestVisit.id,
    guestName: guestVisit.guestName,
    hostName: guestVisit.hostName,
    vehiclePlate: guestVisit.vehiclePlate,
    status: guestVisit.status,
    createdAt: guestVisit.createdAt,
  };
}
