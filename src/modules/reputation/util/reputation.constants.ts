export const REPUTATION_MODULE_NAME = 'reputation';

export enum ReputationEventType {
  VIOLATION = 'violation',
  GOOD_BEHAVIOR = 'good_behavior',
  MANUAL_ADJUSTMENT = 'manual_adjustment',
}

export enum ReputationErrorMessage {
  ENTRY_NOT_FOUND = 'Reputation entry not found',
}
