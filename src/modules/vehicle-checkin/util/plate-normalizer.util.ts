export function normalizePlate(plate: string): string {
  return plate.trim().toUpperCase();
}

export function plateKey(plate: string | null | undefined): string {
  return (plate ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function samePlate(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const ka = plateKey(a);
  return ka.length > 0 && ka === plateKey(b);
}

export function plateKeySql(column: string): string {
  return `REGEXP_REPLACE(UPPER(${column}), '[^A-Z0-9]', '', 'g')`;
}
