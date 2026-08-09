export const GUEST_MODULE_NAME = 'guest';

export enum GuestVisitStatus {
  PENDING = 'pending',
  CHECKED_IN = 'checked_in',
  CHECKED_OUT = 'checked_out',
}

export enum GuestErrorMessage {
  VISIT_NOT_FOUND = 'Guest visit not found',
}
