import { IsOptional, IsString } from 'class-validator';

export class RegisterVehicleDto {
  @IsString()
  plateNumber!: string;

  @IsOptional()
  @IsString()
  ownerId?: string;
}
