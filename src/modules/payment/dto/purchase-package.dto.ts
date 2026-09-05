import { Type } from 'class-transformer';
import { IsInt, IsPositive } from 'class-validator';

export class PurchasePackageDto {
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  packageId!: number;
}
