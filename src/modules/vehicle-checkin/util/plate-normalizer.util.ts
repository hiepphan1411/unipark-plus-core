/** ' 59f1-987.65 ' -> '59F1-987.65': bỏ khoảng trắng và viết hoa để so khớp biển số ổn định. */
export function normalizePlate(plate: string): string {
  // Trước mắt comment phần format lại ở core, dùng trực tiếp dữ liệu từ ai-service:
  // return plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return plate.trim().toUpperCase();
}

