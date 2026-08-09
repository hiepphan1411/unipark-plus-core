import { ReputationEntry } from '../data-access/reputation-entry.entity';
import { ReputationEntryResponseDto } from '../dto/reputation-entry-response.dto';

export function toReputationEntryResponseDto(
  entry: ReputationEntry,
): ReputationEntryResponseDto {
  return {
    id: entry.id,
    userId: entry.userId,
    points: entry.points,
    eventType: entry.eventType,
    reason: entry.reason,
    createdAt: entry.createdAt,
  };
}
