// Gateway chạy trên laptop cùng mạng WiFi với các ESP32-CAM (và AI service).
// Backend trên EC2 không gọi được IP LAN 192.168.x.x -> Backend đổi URL camera cấu hình trên web
// (vd http://192.168.43.242/capture) thành {CAMERA_PROXY_URL}/192.168.43.242/capture, gateway
// nhận rồi gọi đúng IP đó trong LAN. IP camera vẫn quản lý ở màn Camera của web, không khai ở đây.
//
// Mọi đường dẫn KHÔNG bắt đầu bằng /cam/ được chuyển sang AI service, nhờ vậy chỉ cần 1 tunnel
// ngrok (domain free cố định) cho cả AI lẫn camera:
//
//   npm run camera:gateway                      # mặc định cổng 8090, AI ở http://localhost:8000
//   ngrok http 8090 --url=<domain>.ngrok-free.dev
//
//   Backend: AI_SERVICE_URL=https://<domain>.ngrok-free.dev
//            CAMERA_PROXY_URL=https://<domain>.ngrok-free.dev/cam
const http = require('http');

function readArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const PORT = Number(readArg('port', process.env.CAMERA_GATEWAY_PORT || '8090'));
const AI_ORIGIN = readArg('ai', process.env.AI_ORIGIN || 'http://localhost:8000');
const CAMERA_PREFIX = '/cam/';
// ESP32-CAM chỉ mở 80 (chụp) và 81 (stream) - chặn port khác để tunnel không thành cửa vào cả LAN
const ALLOWED_CAMERA_PORTS = new Set(['80', '81']);
// Ngắn hơn timeout gọi camera của Backend (6-8s) để Backend nhận lỗi rõ ràng thay vì tự timeout
const CAMERA_TIMEOUT_MS = 5000;

const PRIVATE_IPV4 =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

function log(message) {
  console.log(`[${new Date().toLocaleTimeString('vi-VN')}] ${message}`);
}

function reply(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

// /cam/192.168.43.242/capture -> http://192.168.43.242:80/capture
function resolveCameraTarget(url) {
  const rest = url.slice(CAMERA_PREFIX.length);
  const slash = rest.indexOf('/');
  const hostPort = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? '/' : rest.slice(slash);
  const [host, port = '80'] = hostPort.split(':');

  if (!PRIVATE_IPV4.test(host)) return { error: `Chỉ cho phép IP LAN, nhận "${host}"` };
  if (!ALLOWED_CAMERA_PORTS.has(port)) return { error: `Không cho phép cổng ${port}` };
  return { target: new URL(path, `http://${host}:${port}`) };
}

function forward(req, res, target, { isCamera }) {
  const isStream = isCamera && target.port === '81';
  const upstream = http.request(
    target,
    { method: req.method, headers: { ...req.headers, host: target.host } },
    (upstreamRes) => {
      const headers = { ...upstreamRes.headers };
      if (isCamera) {
        // Web (Vercel) có thể nhúng ảnh/stream trực tiếp nên cần CORS
        headers['access-control-allow-origin'] = '*';
        headers['cache-control'] = 'no-store';
      }
      res.writeHead(upstreamRes.statusCode ?? 502, headers);
      upstreamRes.pipe(res);
    },
  );

  // Stream MJPEG chạy vô hạn, AI xử lý ảnh có thể lâu -> chỉ áp timeout cho lượt chụp camera
  if (isCamera && !isStream) {
    upstream.setTimeout(CAMERA_TIMEOUT_MS, () => upstream.destroy(new Error('timeout')));
  }
  upstream.on('error', (err) => {
    log(`${req.method} ${req.url} -> ${target.href} lỗi: ${err.message}`);
    if (!res.headersSent) reply(res, 502, `Không gọi được ${target.host}: ${err.message}`);
    else res.destroy();
  });
  // Client đóng kết nối (vd tắt tab stream) -> ngắt luôn phía camera, ESP32 chỉ chịu ít client
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith(CAMERA_PREFIX)) {
    const { target, error } = resolveCameraTarget(req.url);
    if (error) {
      reply(res, 400, error);
      return;
    }
    log(`camera ${req.method} ${target.href}`);
    forward(req, res, target, { isCamera: true });
    return;
  }

  forward(req, res, new URL(req.url, AI_ORIGIN), { isCamera: false });
});

server.listen(PORT, () => {
  console.log(`Camera gateway: http://localhost:${PORT}`);
  console.log(`  /cam/<ip>[:81]/<path> -> camera trong LAN (IP lấy từ cấu hình camera trên web)`);
  console.log(`  mọi đường dẫn khác    -> AI service ${AI_ORIGIN}`);
  console.log(`Mở ra internet: ngrok http ${PORT} --url=<domain>.ngrok-free.dev`);
});
