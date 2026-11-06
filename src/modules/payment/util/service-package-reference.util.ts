import { QueryFailedError } from 'typeorm';

// Shared by entity metadata, migrations and the narrow PostgreSQL error mapping.
export const USER_PACKAGE_SERVICE_PACKAGE_FK =
  'FK_user_packages_service_package';
export const PARKING_SESSION_SERVICE_PACKAGE_FK =
  'FK_parking_sessions_service_package';

export function isServicePackageReferenceError(
  error: unknown,
  purchaseOnly = false,
): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = error.driverError as {
    code?: string;
    constraint?: string;
  };
  return (
    // RESTRICT can report restrict_violation (23001); a missing parent on INSERT is 23503.
    (driverError.code === '23503' ||
      (!purchaseOnly && driverError.code === '23001')) &&
    (driverError.constraint === USER_PACKAGE_SERVICE_PACKAGE_FK ||
      (!purchaseOnly &&
        driverError.constraint === PARKING_SESSION_SERVICE_PACKAGE_FK))
  );
}
