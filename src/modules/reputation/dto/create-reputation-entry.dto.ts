import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { ReputationEventType } from '../util/reputation.constants';

export class CreateReputationEntryDto {
  @IsString()
  userId!: string;

  @IsInt()
  points!: number;

  @IsEnum(ReputationEventType)
  eventType!: ReputationEventType;

  @IsOptional()
  @IsString()
  reason?: string;
}
