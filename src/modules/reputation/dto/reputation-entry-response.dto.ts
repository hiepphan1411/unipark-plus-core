import { ReputationEventType } from '../util/reputation.constants';

export class ReputationEntryResponseDto {
  id!: string;
  userId!: string;
  points!: number;
  eventType!: ReputationEventType;
  reason?: string;
  createdAt!: Date;
}
