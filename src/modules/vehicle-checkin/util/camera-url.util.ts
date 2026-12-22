// IP camera cấu hình trên web là IP LAN (192.168.x.x) - Backend chạy trên cloud không gọi thẳng
// được, phải đi vòng qua camera gateway trên laptop cùng mạng (scripts/camera-gateway.js).
const PRIVATE_IPV4 =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function isPrivateIpv4(host: string): boolean {
  return PRIVATE_IPV4.test(host);
}

/**
 * Chuẩn hoá URL camera (thiếu scheme thì thêm http://) và, khi có cấu hình gateway, đổi URL IP
 * LAN thành `{proxyBase}/{ip}[:port]/{path}`. URL công khai (https://...) giữ nguyên.
 */
export function toReachableCameraUrl(
  rawUrl: string,
  proxyBase?: string | null,
): string {
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `http://${rawUrl}`;
  if (!proxyBase) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:' || !isPrivateIpv4(parsed.hostname)) {
    return url;
  }

  const hostPort = parsed.port
    ? `${parsed.hostname}:${parsed.port}`
    : parsed.hostname;
  return `${proxyBase.replace(/\/+$/, '')}/${hostPort}${parsed.pathname}${parsed.search}`;
}

/**
 * Thay IP trong URL camera, giữ port + path + query đã cấu hình. Chưa có URL (hoặc URL không trỏ
 * tới IP LAN) thì dùng `fallbackPath`, vd `/capture` hay `:81/stream`.
 */
export function withCameraIp(
  rawUrl: string | null | undefined,
  ip: string,
  fallbackPath: string,
): string {
  const fallback = `http://${ip}${fallbackPath}`;
  if (!rawUrl) return fallback;
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(rawUrl) ? rawUrl : `http://${rawUrl}`,
    );
    if (!isPrivateIpv4(parsed.hostname)) return fallback;
    parsed.hostname = ip;
    return parsed.toString();
  } catch {
    return fallback;
  }
}
