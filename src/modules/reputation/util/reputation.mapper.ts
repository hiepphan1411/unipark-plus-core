import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationEntryResponseDto } from '../dto/reputation-entry-response.dto';

export function toReputationEntryResponseDto(
  entry: ReputationEvent,
): ReputationEntryResponseDto {
  return {
    id: entry.id,
    userId: entry.userId,
    cameraId: entry.cameraId ?? null,
    points: entry.impactPoints ?? entry.points,
    eventType: entry.eventType,
    evidenceUrl: entry.evidenceUrl ?? null,
    reason: entry.reason ?? null,
    createdAt: entry.timestamp ?? entry.createdAt,
  };
}
