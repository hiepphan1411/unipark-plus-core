import { IsString } from 'class-validator';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

export class CheckinDto {
  @IsString()
  plateNumber!: string;
}

export class CheckinSessionResponseDto {
  id!: string;
  vehicleId!: string;
  status!: CheckinStatus;
  checkedInAt!: Date;
  checkedOutAt?: Date;
}
