/** ' 59f1-987.65 ' -> '59F1-987.65': bỏ khoảng trắng và viết hoa để so khớp biển số ổn định. */
export function normalizePlate(plate: string): string {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
