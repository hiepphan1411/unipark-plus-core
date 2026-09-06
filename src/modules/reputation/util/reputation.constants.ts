export const REPUTATION_MODULE_NAME = 'reputation';

export enum ReputationEventType {
  VIOLATION_MINOR = 'violation_minor',
  VIOLATION_MODERATE = 'violation_moderate',
  VIOLATION_SEVERE = 'violation_severe',
  FRAUD_SUSPECTED = 'fraud_suspected',
  GREEN_COMMUTE = 'green_commute',
}

export enum ReputationErrorMessage {
  ENTRY_NOT_FOUND = 'Reputation entry not found',
}
