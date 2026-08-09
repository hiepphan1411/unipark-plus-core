import { IsOptional, IsString } from 'class-validator';

export class RegisterGuestDto {
  @IsString()
  guestName!: string;

  @IsString()
  hostName!: string;

  @IsOptional()
  @IsString()
  vehiclePlate?: string;
}
