import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString } from 'class-validator';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

export class CreateParkingSessionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  userId?: number;

  @IsOptional()
  @IsString()
  packageId?: string;
}

export class ParkingSessionResponseDto {
  id!: string | number;
  userId!: number | null;
  vehicleId!: number;
  packageId?: string | null;
  entryTime!: Date;
  exitTime!: Date | null;
  entryPlate!: string;
  exitPlate!: string | null;
  entryImage!: string | null;
  exitImage!: string | null;
  status!: CheckinStatus;
  feeToBePaid!: number | null;
  feeCharged?: string | null;
}

export { ParkingSessionResponseDto as CheckinSessionResponseDto };
