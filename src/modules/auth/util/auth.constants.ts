export const AUTH_MODULE_NAME = 'auth';

export enum UserRole {
  ADMIN = 'admin',
  STAFF = 'staff',
  STUDENT = 'student',
  GUEST = 'guest',
}

export enum AuthErrorMessage {
  INVALID_CREDENTIALS = 'Invalid email or password',
  EMAIL_ALREADY_REGISTERED = 'Email is already registered',
  USER_NOT_FOUND = 'User not found',
}
