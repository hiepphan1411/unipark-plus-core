// Template HTML thuần (template string) cho email - tách biệt nội dung khỏi logic gửi
// (EmailService). Không dùng thư viện template engine để giữ đơn giản, dễ audit.

const WRAPPER_STYLE =
  'font-family: Arial, Helvetica, sans-serif; max-width: 480px; margin: 0 auto; ' +
  'padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px; color: #111827;';
const OTP_BOX_STYLE =
  'font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; ' +
  'background: #f3f4f6; border-radius: 6px; padding: 16px; margin: 20px 0; color: #111827;';
const FOOTER_STYLE = 'font-size: 12px; color: #6b7280; margin-top: 24px;';

function wrap(title: string, bodyHtml: string): string {
  return `
    <div style="${WRAPPER_STYLE}">
      <h2 style="margin-top: 0;">${title}</h2>
      ${bodyHtml}
      <p style="${FOOTER_STYLE}">
        Đây là email tự động từ hệ thống UniPark+. Vui lòng không trả lời email này.
      </p>
    </div>
  `;
}

export function buildOtpEmailHtml(params: {
  heading: string;
  introText: string;
  otp: string;
  expiresMinutes: number;
}): string {
  return wrap(
    params.heading,
    `
      <p>${params.introText}</p>
      <div style="${OTP_BOX_STYLE}">${params.otp}</div>
      <p>Mã có hiệu lực trong <strong>${params.expiresMinutes} phút</strong>. Không chia sẻ mã này với bất kỳ ai.</p>
    `,
  );
}

export function buildPasswordChangedEmailHtml(): string {
  return wrap(
    'Mật khẩu của bạn đã được thay đổi',
    `
      <p>Mật khẩu tài khoản UniPark+ của bạn vừa được thay đổi thành công.</p>
      <p>Nếu đây không phải là bạn, vui lòng liên hệ quản trị viên ngay lập tức.</p>
    `,
  );
}

export function buildNewDeviceLoginAlertEmailHtml(params: {
  deviceName: string | null;
  loginAt: Date;
}): string {
  const deviceText = params.deviceName
    ? `từ thiết bị "${params.deviceName}"`
    : 'từ một thiết bị mới';
  return wrap(
    'Đăng nhập từ thiết bị mới',
    `
      <p>Tài khoản UniPark+ của bạn vừa đăng nhập thành công ${deviceText}.</p>
      <p>Thời gian: <strong>${params.loginAt.toLocaleString('vi-VN')}</strong></p>
      <p>Nếu đây không phải là bạn, vui lòng đổi mật khẩu ngay và thu hồi thiết bị này trong mục "Thiết bị tin cậy".</p>
    `,
  );
}
