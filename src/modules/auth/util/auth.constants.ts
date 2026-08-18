export const AUTH_MODULE_NAME = 'auth';

export enum UserRole {
  STUDENT = 'student',
  LECTURER = 'lecturer',
  SECURITY = 'security',
  ADMIN = 'admin',
}

export enum UserStatus {
  ACTIVE = 'active',
  LOCKED = 'locked',
}

export enum AuthErrorMessage {
  INVALID_CREDENTIALS = 'Invalid email or password',
  EMAIL_ALREADY_REGISTERED = 'Email is already registered',
  USER_NOT_FOUND = 'User not found',
  INVALID_REFRESH_TOKEN = 'Invalid or expired refresh token',
  SESSION_REVOKED = 'Session has been revoked',
}

export const REFRESH_DENYLIST_KEY_PREFIX = 'refresh_denylist:';
export const USER_TOKEN_VERSION_KEY_PREFIX = 'user_token_version:';

export const USER_TOKEN_VERSION_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

const DURATION_UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }
  return Number(match[1]) * DURATION_UNIT_MS[match[2]];
}
