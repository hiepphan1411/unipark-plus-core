import { GuestVisitStatus } from '../util/guest.constants';

export class GuestResponseDto {
  id!: string;
  guestName!: string;
  hostName!: string;
  vehiclePlate?: string;
  status!: GuestVisitStatus;
  createdAt!: Date;
}
