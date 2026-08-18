import { Type } from 'class-transformer';
import { IsInt, IsOptional } from 'class-validator';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

export class CreateParkingSessionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  userId?: number;
}

export class ParkingSessionResponseDto {
  id!: number;
  userId!: number | null;
  vehicleId!: number;
  entryTime!: Date;
  exitTime!: Date | null;
  entryPlate!: string;
  exitPlate!: string | null;
  entryImage!: string | null;
  exitImage!: string | null;
  status!: CheckinStatus;
  feeToBePaid!: number | null;
}
