import { ReputationEventType } from '../util/reputation.constants';

export class ReputationEntryResponseDto {
  id!: string;
  userId!: number | string;
  cameraId?: string | null;
  points!: number;
  eventType!: ReputationEventType;
  evidenceUrl?: string | null;
  reason?: string | null;
  createdAt!: Date;
}
