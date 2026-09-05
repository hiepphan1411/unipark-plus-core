const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');

if (fs.existsSync(envPath)) {
  console.log('[env:setup] .env đã tồn tại, bỏ qua.');
  process.exit(0);
}

fs.copyFileSync(examplePath, envPath);
console.log(
  '[env:setup] Đã tạo .env từ .env.example. Kiểm tra lại các giá trị secret (JWT, SePay, ...) trước khi chạy thật.',
);
