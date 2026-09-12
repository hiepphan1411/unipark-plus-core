require('dotenv/config');
const nodemailer = require('nodemailer');

// ============================================================
// Kiểm tra cấu hình SMTP trong .env mà không cần chạy cả server Nest.
//   npm run mail:test                  -> gửi về chính SMTP_USER
//   npm run mail:test -- a@gmail.com   -> gửi về địa chỉ chỉ định
// ============================================================

const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT || 587);
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_APP_PASSWORD;
const fromName = process.env.SMTP_FROM_NAME || 'UniPark+';

const recipient = process.argv[2] || user;

function requireEnv(name, value) {
  if (!value) {
    console.error(`[mail:test] Thiếu biến môi trường ${name} trong .env`);
    process.exit(1);
  }
}

async function main() {
  requireEnv('SMTP_HOST', host);
  requireEnv('SMTP_USER', user);
  requireEnv('SMTP_APP_PASSWORD', pass);

  console.log(`[mail:test] Kết nối ${host}:${port} bằng tài khoản ${user}...`);

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  try {
    await transporter.verify();
    console.log('[mail:test] Xác thực SMTP thành công.');
  } catch (error) {
    console.error(`[mail:test] Không xác thực được SMTP: ${error.message}`);
    console.error(
      '[mail:test] Gmail: kiểm tra đã bật xác minh 2 bước và dùng App Password 16 ký tự ' +
        '(không có dấu cách), không phải mật khẩu đăng nhập Gmail.',
    );
    process.exit(1);
  }

  const info = await transporter.sendMail({
    from: `"${fromName}" <${user}>`,
    to: recipient,
    subject: 'UniPark+ · Kiểm tra cấu hình gửi email',
    html: `
      <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;padding:24px">
        <h2 style="margin:0 0 12px">Cấu hình SMTP hoạt động</h2>
        <p style="margin:0 0 8px;color:#475569">
          Nếu bạn đọc được email này thì AuthModule đã gửi được OTP đăng ký, quên mật khẩu và
          cảnh báo đăng nhập thiết bị mới.
        </p>
        <p style="margin:0;color:#94a3b8;font-size:12px">
          Máy chủ: ${host}:${port} · Tài khoản: ${user}
        </p>
      </div>
    `,
  });

  console.log(`[mail:test] Đã gửi tới ${recipient} (messageId: ${info.messageId}).`);
  console.log('[mail:test] Không thấy thư thì kiểm tra thêm hộp thư Spam / Quảng cáo.');
}

main().catch((error) => {
  console.error(`[mail:test] Gửi thất bại: ${error.message}`);
  process.exit(1);
});
