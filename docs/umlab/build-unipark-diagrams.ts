// Sinh bộ sơ đồ phân tích UniPark+ cho UMLab (định dạng `umlab`, docs/spec/json-format.md của UMLab-tool):
//   - Use Case tổng quát (clone sơ đồ Visual Paradigm UseCase_UniPark_Plus.jpg + chức năng có trong code nhưng thiếu)
//   - Đặc tả + Activity + Sequence cho: Đăng nhập, Đăng ký tài khoản, Check-in bãi xe (có tài khoản)
// Nội dung đặc tả bám theo code thật (unipark-plus-core / unipark-plus-mobile), không theo mẫu UC03 của tool.
//
// Chạy (trong thư mục UMLab-tool để dùng node_modules của nó):
//   npx vite-node ../diagrams/umlab/build-unipark-diagrams.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activityDiagram,
  layoutActivity,
  layoutSequence,
  normSpec,
  parseImport,
  referencedModel,
  sequenceDiagram,
  stringifyFile,
  toDiagramFile,
  toProjectFile,
  uid,
  type ActEdge,
  type ActivityGraph,
  type ActNode,
  type ActNodeKind,
  type Connector,
  type DiagramRecord,
  type Folder,
  type ModelElement,
  type ProjectBundle,
  type SeqGenItem,
  type SeqGenLifeline,
  type SeqLifelineKind,
  type SequenceGraph,
  type SeqMsgKind,
  type Step,
  type View,
} from '../../UMLab-tool/packages/core/src/index';

const OUT = dirname(fileURLToPath(import.meta.url));
const NOW = '2026-10-17T00:00:00.000Z';

// =====================================================================================================================
// Mô hình chung: actor + use case (id cố định để các tệp sơ đồ lẻ "Dùng lại" được phần tử của nhau)
// =====================================================================================================================

const model: ModelElement[] = [];
const byId = new Map<string, ModelElement>();
const add = (m: ModelElement) => {
  model.push(m);
  byId.set(m.id, m);
  return m.id;
};

const ACT = {
  sv: add({
    id: 'm_act_sinhvien',
    kind: 'uml.actor',
    name: 'Sinh viên / Giảng viên',
    data: { type: 'user', isBusiness: false, description: 'Người gửi xe có tài khoản UniPark+ (app di động).' },
  }),
  bv: add({
    id: 'm_act_baove',
    kind: 'uml.actor',
    name: 'Bảo vệ',
    data: { type: 'user', isBusiness: false, description: 'Nhân viên trực cổng, dùng Web giám sát.' },
  }),
  qtv: add({
    id: 'm_act_quantri',
    kind: 'uml.actor',
    name: 'Quản trị viên',
    data: { type: 'user', isBusiness: false, description: 'Quản lý hệ thống trên Web quản trị.' },
  }),
  ai: add({
    id: 'm_act_aivision',
    kind: 'uml.actor',
    name: 'Hệ thống AI Vision',
    data: { type: 'system', isBusiness: false, description: 'Dịch vụ nhận diện biển số và phát hiện vi phạm.' },
  }),
  gate: add({
    id: 'm_act_thietbicong',
    kind: 'uml.actor',
    name: 'Thiết bị cổng (IoT)',
    data: {
      type: 'device',
      isBusiness: false,
      description: 'ESP32 + đầu đọc RFID MFRC522 + barrier + cảm biến siêu âm, giao tiếp MQTT.',
    },
  }),
};

let ucNo = 0;
const ucModel = (key: string, name: string, rank: 'high' | 'medium' | 'low' = 'medium', extPoints: string[] = []) =>
  add({
    id: `m_uc_${key}`,
    kind: 'uml.usecase',
    name,
    data: {
      code: 'UC' + String(++ucNo).padStart(2, '0'),
      description: '',
      rank,
      status: 'approved',
      isBusiness: false,
      extensionPoints: extPoints.map((n, i) => ({ id: `ep_${key}_${i + 1}`, name: n })),
      specDiagramId: null,
    },
  });

// =====================================================================================================================
// 1. USE CASE TỔNG QUÁT
// =====================================================================================================================

const SYS = { x: 200, y: 20, w: 1420, h: 1850 };
const UC_W = 180;
const UC_H = 58;

const ucViews: View[] = [];
const ucConns: Connector[] = [];
let z = 0;
const sysModel = add({ id: 'm_sys_unipark', kind: 'uml.subject', name: 'UniPark_Plus System', data: {} });
const sysView = 'v_uc_system';
ucViews.push({
  id: sysView,
  shape: 'uc.system',
  modelId: sysModel,
  ...SYS,
  z: -1,
  parentId: null,
  props: {},
  style: {},
});

const ucView = new Map<string, string>(); // model id → view id
/** Use case mới so với sơ đồ gốc (để báo cáo ở README). */
const added: string[] = [];
function uc(
  key: string,
  name: string,
  x: number,
  y: number,
  o: { w?: number; h?: number; isNew?: boolean; rank?: 'high' | 'medium' | 'low' } = {},
): string {
  const id = ucModel(key, name, o.rank);
  const v = `v_uc_${key}`;
  ucView.set(id, v);
  if (o.isNew) added.push(name);
  ucViews.push({
    id: v,
    shape: 'uc.usecase',
    modelId: id,
    x,
    y,
    w: o.w ?? UC_W,
    h: o.h ?? UC_H,
    z: z++,
    parentId: sysView,
    props: { showExtensionPoints: false, showCode: false },
    style: {},
  });
  return id;
}
function actorView(actorId: string, x: number, y: number): string {
  const v = `v_${actorId}`;
  ucView.set(actorId, v);
  ucViews.push({
    id: v,
    shape: 'uc.actor',
    modelId: actorId,
    x,
    y,
    w: 46,
    h: 96,
    z: z++,
    parentId: null,
    props: { display: 'stick' },
    style: {},
  });
  return v;
}
function link(kind: 'uc.association' | 'uc.include' | 'uc.extend', from: string, to: string) {
  ucConns.push({
    id: `c_uc_${ucConns.length + 1}`,
    kind,
    modelId: null,
    source: { viewId: ucView.get(from)! },
    target: { viewId: ucView.get(to)! },
    routing: 'smart',
    waypoints: [],
    labels: [],
    props: {},
    style: {},
    z: 1000 + ucConns.length,
  });
}
const assoc = (actor: string, ...ucs: string[]) => ucs.forEach((u) => link('uc.association', actor, u));
const include = (base: string, ...incs: string[]) => incs.forEach((i) => link('uc.include', base, i));
/** extension → base */
const extend = (base: string, ...exts: string[]) => exts.forEach((e) => link('uc.extend', e, base));

// ---- trung tâm ----
const UC_LOGIN = uc('dangnhap', 'Đăng nhập', 720, 760, { w: 220, h: 80, rank: 'high' });
const UC_FORGOT = uc('quenmatkhau', 'Quên mật khẩu', 610, 905, { isNew: true });
const UC_NEWDEV = uc('xacthucthietbi', 'Xác thực thiết bị mới (OTP)', 840, 905, { isNew: true });

// ---- Sinh viên / Giảng viên (cột trái) ----
const UC_REGISTER = uc('dangkytaikhoan', 'Đăng ký tài khoản', 250, 45, { rank: 'high' });
const UC_CARD = uc('dangkythe', 'Đăng ký nhận thẻ định danh', 250, 130);
const UC_ACCOUNT = uc('qltaikhoan', 'Quản lý Tài khoản & Phương tiện', 250, 220);
const UC_PROFILE = uc('capnhathoso', 'Cập nhật hồ sơ cá nhân', 225, 305);
const UC_VEHICLE = uc('dangkyxe', 'Đăng ký / Chỉnh sửa phương tiện', 420, 305);
const UC_CHANGEPW = uc('doimatkhau', 'Đổi mật khẩu', 225, 380, { isNew: true });
const UC_DEVICES = uc('thietbitincay', 'Quản lý thiết bị tin cậy', 420, 380, { isNew: true });
const UC_REP = uc('xemuytin', 'Xem điểm uy tín & lịch sử', 250, 480);
const UC_REPDETAIL = uc('chitietuytin', 'Xem chi tiết sự kiện uy tín', 225, 565);
const UC_COMPLAIN = uc('khieunai', 'Phản hồi / Khiếu nại cảnh báo', 420, 565);
const UC_FINANCE = uc('qltaichinh', 'Quản lý tài chính', 250, 665);
const UC_MONTHLY = uc('muagoithang', 'Mua gói tháng', 225, 750);
const UC_TOPUP = uc('naptien', 'Nạp tiền vào ví điện tử', 420, 750);
const UC_CANCEL = uc('huygoi', 'Huỷ gói tháng & hoàn tiền', 225, 825, { isNew: true });
const UC_DEBT = uc('thanhtoanno', 'Thanh toán nợ phí gửi xe', 420, 825, { isNew: true });
const UC_HISTORY = uc('lichsuguixe', 'Xem lịch sử gửi xe', 250, 925, { isNew: true });
const UC_NOTIFY = uc('xemthongbao', 'Xem thông báo', 250, 1005, { isNew: true });
const UC_CHECKIN = uc('checkin', 'Check-in bãi xe', 250, 1110, { rank: 'high' });
const UC_VERIFY = uc('xacthucthe', 'Xác thực thẻ RFID hoặc quét QR động', 475, 1150, { w: 200, h: 62 });
const UC_RENEW = uc('giahan', 'Đăng ký gia hạn gửi xe', 225, 1195);
const UC_CHECKOUT = uc('checkout', 'Check-out bãi xe', 250, 1285, { rank: 'high' });
const UC_PAY = uc('thanhtoan', 'Thanh toán', 475, 1285);

// ---- Bảo vệ (cột trái, phía dưới) ----
const UC_MONITOR = uc('giamsatbai', 'Giám sát bãi xe', 250, 1420);
const UC_LIVE = uc('xemcamera', 'Xem camera (Live view)', 225, 1505);
const UC_SLOTS = uc('trangthaiday', 'Xem trạng thái các dãy', 420, 1505);
const UC_OWNER = uc('tracuuchuxe', 'Tra cứu chủ xe theo biển số', 615, 1505, { isNew: true });
const UC_MANUAL = uc('xulythucong', 'Xử lý thủ công', 250, 1640);
const UC_CONFIRMIN = uc('xacnhanxevao', 'Xác nhận xe vào', 225, 1730);
const UC_TICKET = uc('invegiay', 'In vé giấy', 420, 1730);
const UC_WALKIN = uc('khachvanglai', 'Xử lý xe khách vãng lai', 615, 1730, { isNew: true });
const UC_HANDLECMP = uc('xulykhieunai', 'Xử lý khiếu nại vi phạm', 660, 1395, { isNew: true });

// ---- vi phạm (giữa, phía dưới) ----
const UC_VIOLATION = uc('xulycanhbao', 'Xử lý cảnh báo vi phạm', 850, 1640);
const UC_EVIDENCE = uc('xemminhchung', 'Xem ảnh/video minh chứng', 1080, 1560);
const UC_FALSE = uc('baonham', 'Đánh dấu báo nhầm', 1080, 1645);
const UC_VALID = uc('vipham', 'Đánh dấu vi phạm hợp lệ', 1080, 1730);
const UC_ALERT = uc('taocanhbao', 'Tạo cảnh báo vi phạm', 1300, 1470);

// ---- Quản trị viên (cột phải) ----
const UC_PRICING = uc('dichvu', 'Quản lý dịch vụ & bảng giá', 1180, 40);
const UC_ADDPKG = uc('themgoi', 'Thêm gói dịch vụ', 1080, 125);
const UC_EDITPRICE = uc('suabanggia', 'Chỉnh sửa bảng giá', 1290, 125);
const UC_CAMERA = uc('camera', 'Quản lý cấu hình Camera', 1180, 220);
const UC_CAMROLE = uc('vaitrocamera', 'Gán vai trò camera', 985, 305);
const UC_ROI = uc('roi', 'Cấu hình vùng ô hợp lệ (ROI)', 1180, 305);
const UC_THRESHOLD = uc('nguong', 'Cấu hình ngưỡng phát hiện vi phạm', 1375, 305, { w: 200 });
const UC_REPBOOK = uc('souytin', 'Quản lý sổ uy tín', 1180, 405);
const UC_REPSEARCH = uc('tracuuuytin', 'Tra cứu lịch sử uy tín', 1290, 480);
const UC_REPORT = uc('baocao', 'Xem báo cáo thống kê', 1180, 580);
const UC_EXPORT = uc('xuatbaocao', 'Xuất báo cáo', 960, 520);
const UC_STAT_AI = uc('tkai', 'Thống kê hiệu suất AI', 985, 665);
const UC_STAT_VIO = uc('tkvipham', 'Thống kê tỷ lệ vi phạm', 1180, 665);
const UC_STAT_REV = uc('tkdoanhthu', 'Thống kê doanh thu', 1375, 665);
const UC_USERS = uc('nguoidung', 'Quản lý người dùng', 1180, 790);
const UC_USERLIST = uc('dsnguoidung', 'Xem danh sách người dùng', 985, 875);
const UC_LOCK = uc('khoataikhoan', 'Khoá / Mở tài khoản', 1180, 875);
const UC_USEREDIT = uc('themsuataikhoan', 'Thêm / sửa tài khoản', 1375, 875, { isNew: true });
const UC_LOGS = uc('nhatky', 'Giám sát nhật ký', 1180, 975);
const UC_RFID = uc('qlthe', 'Cấp / thu hồi thẻ RFID', 1180, 1060, { isNew: true });
const UC_ADMINVEH = uc('qlphuongtien', 'Quản lý phương tiện', 1180, 1145, { isNew: true });
const UC_SHIFTS = uc('catruc', 'Quản lý ca trực bảo vệ', 1180, 1230, { isNew: true });
const UC_TRANS = uc('giaodich', 'Tra cứu giao dịch & phiên gửi xe', 1180, 1315, { isNew: true });
const UC_BROADCAST = uc('guithongbao', 'Gửi thông báo hệ thống', 1400, 1145, { isNew: true });
const UC_SETTINGS = uc('thamso', 'Cấu hình tham số hệ thống', 1400, 1230, { isNew: true });

// ---- actor ----
actorView(ACT.sv, 40, 520);
actorView(ACT.gate, 40, 1170);
actorView(ACT.bv, 40, 1560);
actorView(ACT.qtv, 1700, 640);
actorView(ACT.ai, 1700, 1420);

// ---- quan hệ ----
assoc(
  ACT.sv,
  UC_REGISTER,
  UC_CARD,
  UC_ACCOUNT,
  UC_REP,
  UC_FINANCE,
  UC_HISTORY,
  UC_NOTIFY,
  UC_CHECKIN,
  UC_CHECKOUT,
);
assoc(ACT.gate, UC_CHECKIN, UC_CHECKOUT);
assoc(ACT.bv, UC_MONITOR, UC_MANUAL, UC_VIOLATION, UC_HANDLECMP);
assoc(
  ACT.qtv,
  UC_PRICING,
  UC_CAMERA,
  UC_REPBOOK,
  UC_REPORT,
  UC_USERS,
  UC_LOGS,
  UC_RFID,
  UC_ADMINVEH,
  UC_SHIFTS,
  UC_TRANS,
  UC_BROADCAST,
  UC_SETTINGS,
);
assoc(ACT.ai, UC_ALERT);

// mọi chức năng cần phiên đăng nhập (giống sơ đồ gốc); check-in/out diễn ra ở cổng bằng thẻ nên không include
for (const base of [
  UC_CARD,
  UC_ACCOUNT,
  UC_REP,
  UC_FINANCE,
  UC_HISTORY,
  UC_NOTIFY,
  UC_MONITOR,
  UC_MANUAL,
  UC_HANDLECMP,
  UC_VIOLATION,
  UC_PRICING,
  UC_CAMERA,
  UC_REPBOOK,
  UC_REPORT,
  UC_USERS,
  UC_LOGS,
  UC_RFID,
  UC_ADMINVEH,
  UC_SHIFTS,
  UC_TRANS,
  UC_BROADCAST,
  UC_SETTINGS,
])
  include(base, UC_LOGIN);
extend(UC_LOGIN, UC_FORGOT, UC_NEWDEV);
extend(UC_ACCOUNT, UC_PROFILE, UC_VEHICLE, UC_CHANGEPW, UC_DEVICES);
extend(UC_REP, UC_REPDETAIL, UC_COMPLAIN);
extend(UC_FINANCE, UC_MONTHLY, UC_TOPUP, UC_CANCEL, UC_DEBT);
include(UC_CHECKIN, UC_VERIFY);
extend(UC_CHECKIN, UC_RENEW);
include(UC_CHECKOUT, UC_VERIFY, UC_PAY);
extend(UC_MONITOR, UC_LIVE, UC_SLOTS, UC_OWNER);
extend(UC_MANUAL, UC_CONFIRMIN, UC_TICKET, UC_WALKIN);
extend(UC_VIOLATION, UC_EVIDENCE, UC_FALSE, UC_VALID);
// như sơ đồ gốc: xử lý cảnh báo là phần mở rộng sau khi AI tạo cảnh báo
link('uc.extend', UC_VIOLATION, UC_ALERT);
extend(UC_PRICING, UC_ADDPKG, UC_EDITPRICE);
extend(UC_CAMERA, UC_CAMROLE, UC_ROI, UC_THRESHOLD);
extend(UC_REPBOOK, UC_REPSEARCH);
extend(UC_REPORT, UC_EXPORT, UC_STAT_AI, UC_STAT_VIO, UC_STAT_REV);
extend(UC_USERS, UC_USERLIST, UC_LOCK, UC_USEREDIT);

const useCaseDiagram: DiagramRecord = {
  id: 'dg_usecase_tongquat',
  type: 'usecase',
  name: 'Use Case tổng quát UniPark+',
  folderId: 'f_01_usecase',
  order: 0,
  createdAt: NOW,
  updatedAt: NOW,
  generatedFrom: null,
  canvas: { background: '#FFFFFF', grid: true },
  views: ucViews,
  connectors: ucConns,
  data: null,
};

// =====================================================================================================================
// 2. ĐẶC TẢ (usecase-spec)
// =====================================================================================================================

type Perf = string | 'HT';
let stepSeq = 0;
const st = (who: Perf, text: string, extra: Partial<Step> = {}): Step => ({
  id: `st_${++stepSeq}`,
  no: 0,
  performer: who === 'HT' ? { kind: 'system' } : { kind: 'actor', actorId: who },
  text,
  ...extra,
});
const flow = (
  code: string,
  name: string,
  branchAt: number,
  condition: string,
  steps: Step[],
  end: { kind: 'returnTo'; stepNo: number } | { kind: 'endSuccess' } | { kind: 'endFailure' },
) => ({ id: `fl_${code}_${++stepSeq}`, code, name, branchAt, condition, steps, end });
const coded = (pre: string, xs: string[]) =>
  xs.map((text, i) => ({ code: `${pre}${String(i + 1).padStart(2, '0')}`, text }));

const SV = ACT.sv;

const specLogin = normSpec({
  useCaseId: UC_LOGIN,
  version: 1,
  primaryActors: [SV],
  secondaryActors: [],
  description:
    'Sinh viên / Giảng viên đăng nhập ứng dụng UniPark+ bằng email và mật khẩu. Thiết bị chưa có trong danh sách ' +
    'tin cậy phải xác thực thêm mã OTP gửi qua email. Bảo vệ và Quản trị viên đăng nhập Web quản trị bằng cùng API.',
  priority: 'Cao',
  trigger: 'Người dùng mở ứng dụng khi chưa có phiên đăng nhập, hoặc phiên cũ đã hết hạn / bị thu hồi.',
  preconditions: [
    'Người dùng đã có tài khoản và đã xác thực email.',
    'Thiết bị có kết nối Internet tới máy chủ UniPark+.',
  ],
  postconditions: {
    success: [
      'Người dùng được cấp access token và refresh token, phiên lưu an toàn trên thiết bị (SecureStore).',
      'Thiết bị được ghi nhận / cập nhật trong danh sách thiết bị tin cậy.',
    ],
    failure: ['Không cấp token; người dùng ở lại màn hình đăng nhập với thông báo lỗi.'],
  },
  mainFlow: [
    st(SV, 'Mở ứng dụng UniPark+ và chọn Đăng nhập.'),
    st('HT', 'Hiển thị màn hình đăng nhập (email, mật khẩu).'),
    st(SV, 'Nhập email, mật khẩu và nhấn "Đăng nhập".'),
    st('HT', 'Kiểm tra dữ liệu nhập: không để trống, email đúng định dạng.'),
    st('HT', 'Gửi yêu cầu đăng nhập kèm mã định danh thiết bị (deviceFingerprint) tới máy chủ.'),
    st('HT', 'Tìm tài khoản theo email và đối chiếu mật khẩu với mật khẩu đã băm (bcrypt).'),
    st('HT', 'Kiểm tra trạng thái tài khoản: không bị khoá / xoá và email đã xác thực.'),
    st('HT', 'Kiểm tra thiết bị có trong danh sách thiết bị tin cậy của tài khoản.'),
    st('HT', 'Cập nhật thời điểm dùng gần nhất của thiết bị, cấp access token và refresh token (JWT).'),
    st('HT', 'Lưu phiên đăng nhập trên thiết bị và chuyển đến màn hình Trang chủ.'),
  ],
  alternativeFlows: [
    flow(
      'A1',
      'Dữ liệu nhập không hợp lệ',
      4,
      'Bỏ trống email / mật khẩu hoặc email sai định dạng',
      [st('HT', 'Hiển thị thông báo "Vui lòng nhập email và mật khẩu" hoặc "Email không đúng định dạng".')],
      { kind: 'returnTo', stepNo: 3 },
    ),
    flow(
      'A2',
      'Sai email hoặc mật khẩu',
      6,
      'Không tìm thấy email hoặc mật khẩu không khớp',
      [st('HT', 'Thông báo "Email hoặc mật khẩu không đúng".')],
      { kind: 'returnTo', stepNo: 3 },
    ),
    flow(
      'A3',
      'Thiết bị mới',
      8,
      'Thiết bị chưa có trong danh sách tin cậy',
      [
        st('HT', 'Sinh mã OTP 6 chữ số (hiệu lực 10 phút), gửi tới email và tạo phiên chờ xác thực (loginSessionId).'),
        st('HT', 'Hiển thị màn hình nhập mã OTP.'),
        st(SV, 'Nhập mã OTP nhận được qua email.'),
        st(
          'HT',
          'Xác thực OTP, ghi nhận thiết bị tin cậy, cấp access / refresh token và gửi email cảnh báo đăng nhập từ thiết bị mới.',
        ),
      ],
      { kind: 'returnTo', stepNo: 10 },
    ),
  ],
  exceptionFlows: [
    flow(
      'E1',
      'Tài khoản bị khoá hoặc chưa xác thực email',
      7,
      'Tài khoản bị khoá / xoá, hoặc email chưa xác thực',
      [
        st(
          'HT',
          'Thông báo "Tài khoản đã bị khoá" (ACCOUNT_LOCKED) hoặc đề nghị xác thực email (EMAIL_NOT_VERIFIED); không cấp token.',
        ),
      ],
      { kind: 'endFailure' },
    ),
    flow(
      'E2',
      'Mất kết nối máy chủ',
      5,
      'Không gửi được yêu cầu (mất mạng, máy chủ không phản hồi)',
      [st('HT', 'Thông báo "Đăng nhập thất bại. Kiểm tra lại tài khoản hoặc địa chỉ máy chủ."')],
      { kind: 'endFailure' },
    ),
  ],
  businessRules: coded('BR', [
    'Đăng nhập bằng email đã đăng ký và mật khẩu; mật khẩu chỉ lưu dạng băm bcrypt.',
    'Mã định danh thiết bị (deviceFingerprint) do ứng dụng sinh một lần và lưu lại; thiết bị chưa tin cậy phải xác thực OTP qua email.',
    'OTP gồm 6 chữ số, hiệu lực 10 phút; nhập sai 5 lần thì mã bị khoá, phải đăng nhập lại để nhận mã mới.',
    'Tài khoản bị khoá, bị xoá hoặc chưa xác thực email không được cấp token.',
    'Đổi mật khẩu, khoá tài khoản hoặc đổi vai trò làm mọi phiên cũ hết hiệu lực (tăng tokenVersion).',
    'Tài khoản Quản trị viên và tài khoản khởi tạo không có hộp thư không yêu cầu OTP thiết bị.',
  ]),
  nonFunctional: coded('NFR', [
    'Xác thực OTP thiết bị mới giới hạn 5 lần / 15 phút / IP.',
    'Mọi trao đổi qua HTTPS; token lưu trong SecureStore của thiết bị, không lưu mật khẩu.',
    'Thời gian phản hồi đăng nhập dưới 2 giây trong điều kiện mạng bình thường.',
  ]),
  includes: [],
  extends: [UC_FORGOT, UC_NEWDEV],
  frequency: 'Mỗi lần mở ứng dụng khi chưa có phiên hợp lệ.',
  notes: 'Quên mật khẩu và Xác thực thiết bị mới (OTP) là use case mở rộng của Đăng nhập.',
  screens: [
    { id: 'sc_login', name: 'Màn hình đăng nhập' },
    { id: 'sc_login_otp', name: 'Màn hình nhập OTP' },
  ],
  entities: [
    { id: 'en_user', name: 'User' },
    { id: 'en_trusted', name: 'TrustedDevice' },
    { id: 'en_otp', name: 'OtpCode' },
    { id: 'en_loginsession', name: 'LoginSession' },
  ],
});

const specRegister = normSpec({
  useCaseId: UC_REGISTER,
  version: 1,
  primaryActors: [SV],
  secondaryActors: [],
  description:
    'Sinh viên / Giảng viên tự tạo tài khoản trên ứng dụng: khai thông tin cá nhân, xác thực email bằng OTP, đặt mật ' +
    'khẩu; sau đó có thể khai báo phương tiện và xem các gói dịch vụ trước khi vào ứng dụng.',
  priority: 'Cao',
  trigger: 'Người dùng chọn "Tạo tài khoản" trên màn hình đăng nhập.',
  preconditions: ['Người dùng chưa có tài khoản UniPark+ đã xác thực với email này.', 'Thiết bị có kết nối Internet.'],
  postconditions: {
    success: [
      'Tài khoản được tạo (vai trò Sinh viên), email đã xác thực, mật khẩu đã băm.',
      'Thiết bị hiện tại được ghi nhận tin cậy; người dùng đăng nhập vào Trang chủ.',
      'Phương tiện (nếu khai báo) được lưu vào tài khoản.',
    ],
    failure: ['Không tạo tài khoản hoàn chỉnh; hồ sơ chưa xác thực (nếu có) được phép khai lại.'],
  },
  mainFlow: [
    st(SV, 'Chọn "Tạo tài khoản" trên màn hình đăng nhập.'),
    st('HT', 'Hiển thị form thông tin cá nhân.'),
    st(SV, 'Nhập họ tên, email, giới tính, ngày sinh, số điện thoại (tuỳ chọn) và nhấn "Tiếp tục".'),
    st('HT', 'Kiểm tra dữ liệu: đủ trường bắt buộc, email đúng định dạng, ngày sinh hợp lệ.'),
    st('HT', 'Kiểm tra email chưa được đăng ký và lưu hồ sơ ở trạng thái chưa xác thực.'),
    st('HT', 'Sinh mã OTP, gửi tới email và hiển thị màn hình nhập OTP (email đã che bớt).'),
    st(SV, 'Nhập mã OTP 6 chữ số.'),
    st('HT', 'Xác thực OTP, đánh dấu email đã xác thực và cấp vé đăng ký tạm (hiệu lực 15 phút).'),
    st('HT', 'Hiển thị màn hình đặt mật khẩu.'),
    st(SV, 'Nhập mật khẩu và xác nhận mật khẩu.'),
    st('HT', 'Lưu mật khẩu (bcrypt), ghi nhận thiết bị tin cậy và cấp access / refresh token.'),
    st('HT', 'Hiển thị bước khai báo phương tiện.'),
    st(SV, 'Khai báo phương tiện: biển số, loại xe, hãng xe.', { includeUseCaseId: UC_VEHICLE }),
    st('HT', 'Kiểm tra biển số chưa thuộc tài khoản khác và lưu phương tiện.'),
    st('HT', 'Hiển thị danh sách gói dịch vụ đang mở bán.'),
    st(SV, 'Xem gói dịch vụ và chọn "Vào ứng dụng".'),
    st('HT', 'Kích hoạt phiên đăng nhập và chuyển đến màn hình Trang chủ.'),
  ],
  alternativeFlows: [
    flow(
      'A1',
      'Dữ liệu không hợp lệ',
      4,
      'Thiếu trường bắt buộc, email sai định dạng hoặc ngày sinh không hợp lệ',
      [st('HT', 'Hiển thị lỗi ngay tại trường nhập sai.')],
      { kind: 'returnTo', stepNo: 3 },
    ),
    flow(
      'A2',
      'Email có hồ sơ chưa xác thực',
      5,
      'Email đã có hồ sơ nhưng chưa xác thực (bỏ dở lần trước)',
      [st('HT', 'Cập nhật lại thông tin vào hồ sơ cũ thay vì báo trùng email.')],
      { kind: 'returnTo', stepNo: 6 },
    ),
    flow(
      'A3',
      'OTP sai hoặc hết hạn',
      8,
      'Mã OTP không đúng hoặc đã hết hạn',
      [
        st('HT', 'Thông báo "Mã OTP không đúng hoặc đã hết hạn".'),
        st(SV, 'Nhập lại mã, hoặc chọn "Gửi lại mã" sau thời gian chờ để nhận OTP mới.'),
      ],
      { kind: 'returnTo', stepNo: 8 },
    ),
    flow(
      'A4',
      'Mật khẩu không hợp lệ',
      10,
      'Mật khẩu dưới 8 ký tự hoặc xác nhận mật khẩu không khớp',
      [st('HT', 'Báo lỗi tại ô mật khẩu.')],
      { kind: 'returnTo', stepNo: 10 },
    ),
    flow(
      'A5',
      'Bỏ qua khai báo phương tiện',
      12,
      'Người dùng chọn "Bỏ qua"',
      [st(SV, 'Chọn "Bỏ qua" (khai báo xe sau trong mục Tài khoản & Phương tiện).')],
      { kind: 'returnTo', stepNo: 15 },
    ),
    flow(
      'A6',
      'Biển số đã được đăng ký',
      14,
      'Biển số đã thuộc một tài khoản khác',
      [st('HT', 'Thông báo "Biển số này đã được đăng ký cho một tài khoản khác".')],
      { kind: 'returnTo', stepNo: 13 },
    ),
  ],
  exceptionFlows: [
    flow(
      'E1',
      'Email đã được đăng ký',
      5,
      'Email đã thuộc một tài khoản đã xác thực',
      [st('HT', 'Thông báo "Email đã được đăng ký", gợi ý đăng nhập hoặc dùng Quên mật khẩu.')],
      { kind: 'endFailure' },
    ),
    flow(
      'E2',
      'Phiên đăng ký hết hạn',
      11,
      'Vé đăng ký quá 15 phút hoặc đã dùng',
      [st('HT', 'Thông báo "Phiên đăng ký đã hết hạn, vui lòng đăng ký lại".')],
      { kind: 'endFailure' },
    ),
  ],
  businessRules: coded('BR', [
    'Tài khoản tự đăng ký có vai trò Sinh viên; vai trò Giảng viên / Bảo vệ / Quản trị do Quản trị viên cấp.',
    'Mỗi email chỉ gắn một tài khoản; hồ sơ chưa xác thực email được phép khai lại từ đầu.',
    'OTP gồm 6 chữ số, hiệu lực 10 phút, sai tối đa 5 lần.',
    'Vé đăng ký (registrationToken) hiệu lực 15 phút và chỉ dùng một lần.',
    'Mật khẩu tối thiểu 8 ký tự, lưu dạng băm bcrypt.',
    'Điểm uy tín khởi tạo lấy theo tham số hệ thống reputation.initialPoints.',
    'Biển số xe là duy nhất trong toàn hệ thống.',
  ]),
  nonFunctional: coded('NFR', [
    'Gửi / xác thực OTP đăng ký giới hạn 5 lần / 15 phút / IP.',
    'Email OTP được gửi trong vòng 30 giây.',
    'Phiên chỉ được kích hoạt ở bước cuối để không cắt ngang bước khai báo xe / xem gói.',
  ]),
  includes: [],
  extends: [],
  frequency: 'Một lần cho mỗi người dùng.',
  screens: [
    { id: 'sc_reg', name: 'Màn hình đăng ký' },
    { id: 'sc_reg_otp', name: 'Màn hình nhập OTP' },
    { id: 'sc_reg_pw', name: 'Màn hình đặt mật khẩu' },
    { id: 'sc_reg_vehicle', name: 'Màn hình khai báo phương tiện' },
    { id: 'sc_reg_offer', name: 'Màn hình gói dịch vụ' },
  ],
  entities: [
    { id: 'en_r_user', name: 'User' },
    { id: 'en_r_otp', name: 'OtpCode' },
    { id: 'en_r_regtoken', name: 'RegistrationToken' },
    { id: 'en_r_trusted', name: 'TrustedDevice' },
    { id: 'en_r_vehicle', name: 'Vehicle' },
    { id: 'en_r_package', name: 'ServicePackage' },
  ],
});

const GATE = ACT.gate;
const AI = ACT.ai;
const BV = ACT.bv;
const specCheckin = normSpec({
  useCaseId: UC_CHECKIN,
  version: 1,
  primaryActors: [SV],
  secondaryActors: [GATE, AI, BV],
  description:
    'Sinh viên / Giảng viên đưa xe vào bãi bằng thẻ RFID đã gán cho tài khoản. Hệ thống xác thực thẻ, chụp ảnh và ' +
    'nhờ AI nhận diện biển số, đối chiếu với xe đã đăng ký rồi tạo phiên gửi xe và mở barrier. Phí gửi xe được tính ' +
    'khi check-out.',
  priority: 'Cao',
  trigger: 'Người dùng quẹt thẻ RFID tại đầu đọc của cổng vào.',
  preconditions: [
    'Tài khoản đang hoạt động, đã được gán thẻ RFID còn hiệu lực.',
    'Tài khoản đã đăng ký ít nhất một phương tiện.',
    'Thiết bị cổng, camera cổng vào và dịch vụ AI đang hoạt động.',
  ],
  postconditions: {
    success: [
      'Phiên gửi xe ở trạng thái CHECKED_IN (giờ vào, biển số, ảnh vào) được tạo; số chỗ trống được cập nhật.',
      'Barrier mở cho xe vào rồi đóng lại; người dùng nhận thông báo "Xe đã vào bãi".',
    ],
    failure: ['Không tạo phiên gửi xe; barrier giữ đóng và thiết bị cổng báo từ chối.'],
  },
  mainFlow: [
    st(SV, 'Dừng xe trước cổng vào và quẹt thẻ RFID vào đầu đọc.'),
    st(GATE, 'Đọc UID thẻ và gửi sự kiện quẹt thẻ tới hệ thống qua MQTT.'),
    st('HT', 'Xác thực thẻ RFID (tồn tại, đang hoạt động) và lấy thông tin chủ thẻ.'),
    st('HT', 'Kiểm tra thẻ và tài khoản không có phiên gửi xe đang mở.'),
    st('HT', 'Lấy danh sách phương tiện đã đăng ký của chủ thẻ.'),
    st('HT', 'Chụp ảnh từ camera cổng vào.'),
    st(AI, 'Nhận diện biển số trên ảnh, trả về biển số và độ tin cậy.'),
    st('HT', 'Kiểm tra độ tin cậy đạt ngưỡng và đối chiếu biển số (đã chuẩn hoá) với phương tiện đã đăng ký.'),
    st('HT', 'Tạo phiên gửi xe (giờ vào, biển số, ảnh vào) và cập nhật số chỗ trống.'),
    st('HT', 'Gửi lệnh mở barrier, cập nhật màn hình giám sát và gửi thông báo "Xe đã vào bãi".'),
    st(GATE, 'Mở barrier.'),
    st(SV, 'Đưa xe vào bãi.'),
    st(GATE, 'Đóng barrier khi cảm biến xác nhận xe đã qua hết và báo trạng thái về hệ thống.'),
    st('HT', 'Ghi nhận thời điểm barrier đóng, hoàn tất lượt vào.'),
  ],
  alternativeFlows: [
    flow(
      'A1',
      'Nhận diện thất bại (dưới 3 lần)',
      8,
      'Độ tin cậy thấp hoặc biển số không khớp xe đã đăng ký, chưa quá 3 lần liên tiếp',
      [
        st('HT', 'Ghi nhận lần thất bại, hiển thị ảnh và kết quả lên màn hình giám sát, gửi lệnh từ chối tới thiết bị cổng.'),
        st(GATE, 'Báo hiệu từ chối, barrier giữ đóng.'),
        st(SV, 'Chỉnh lại vị trí xe và quẹt lại thẻ.'),
      ],
      { kind: 'returnTo', stepNo: 2 },
    ),
    flow(
      'A2',
      'Nhận diện thất bại lần thứ 3',
      8,
      'Thất bại liên tiếp 3 lần với cùng một thẻ',
      [
        st('HT', 'Bật yêu cầu xử lý thủ công (kèm ảnh, chủ thẻ) trên màn hình giám sát của Bảo vệ.'),
        st(BV, 'Kiểm tra xe, đối chiếu biển số và xác nhận cho xe vào.', { includeUseCaseId: UC_CONFIRMIN }),
        st('HT', 'Tạo phiên gửi xe theo xác nhận của Bảo vệ.'),
      ],
      { kind: 'returnTo', stepNo: 10 },
    ),
  ],
  exceptionFlows: [
    flow(
      'E1',
      'Thẻ không hợp lệ',
      3,
      'Thẻ không tồn tại hoặc đã bị vô hiệu hoá',
      [
        st('HT', 'Từ chối (CARD_NOT_FOUND), gửi lệnh từ chối tới thiết bị cổng.'),
        st(GATE, 'Báo hiệu từ chối, barrier giữ đóng.'),
      ],
      { kind: 'endFailure' },
    ),
    flow(
      'E2',
      'Đã có xe trong bãi',
      4,
      'Thẻ hoặc tài khoản đang có phiên gửi xe chưa check-out',
      [
        st('HT', 'Từ chối (ALREADY_PARKED), hiển thị phiên đang mở trên màn hình giám sát.'),
        st(GATE, 'Báo hiệu từ chối, barrier giữ đóng.'),
      ],
      { kind: 'endFailure' },
    ),
    flow(
      'E3',
      'Chưa đăng ký phương tiện',
      5,
      'Chủ thẻ chưa đăng ký phương tiện nào',
      [
        st('HT', 'Từ chối (NO_REGISTERED_VEHICLE), gửi lệnh từ chối tới thiết bị cổng.'),
        st(GATE, 'Báo hiệu từ chối, barrier giữ đóng.'),
      ],
      { kind: 'endFailure' },
    ),
    flow(
      'E4',
      'Camera lỗi',
      6,
      'Chưa cấu hình hoặc không chụp được ảnh từ camera cổng vào',
      [
        st('HT', 'Từ chối (CAMERA_ERROR), báo lỗi trên màn hình giám sát để Bảo vệ xử lý thủ công.'),
        st(GATE, 'Báo hiệu từ chối, barrier giữ đóng.'),
      ],
      { kind: 'endFailure' },
    ),
  ],
  businessRules: coded('BR', [
    'Mỗi thẻ RFID và mỗi tài khoản chỉ có tối đa 1 phiên gửi xe đang mở.',
    'Biển số được chuẩn hoá (bỏ khoảng trắng, dấu phân cách) trước khi so khớp; xe phải thuộc chủ thẻ.',
    'Kết quả AI chỉ được chấp nhận khi độ tin cậy ≥ ngưỡng cấu hình trong tham số hệ thống.',
    'Thất bại nhận diện 3 lần liên tiếp với cùng một thẻ thì chuyển Bảo vệ xử lý thủ công.',
    'Không thu phí ở cổng vào; phí gửi xe được tính khi check-out theo gói tháng / bảng giá.',
    'Barrier chỉ đóng khi cảm biến siêu âm xác nhận xe đã qua hết.',
    'Mỗi làn xử lý một lượt tại một thời điểm; lượt quẹt khác trong lúc làn bận bị từ chối.',
  ]),
  nonFunctional: coded('NFR', [
    'Toàn bộ lượt check-in (quẹt thẻ → mở barrier) hoàn tất trong khoảng 3–5 giây.',
    'Thiết bị cổng giao tiếp với hệ thống qua MQTT; màn hình giám sát cập nhật thời gian thực qua WebSocket.',
    'Ảnh vào được lưu làm minh chứng cho phiên gửi xe.',
  ]),
  includes: [UC_VERIFY],
  extends: [UC_RENEW],
  frequency: 'Mỗi lượt xe vào bãi (cao điểm đầu giờ học).',
  screens: [
    { id: 'sc_ci_gate', name: 'Thiết bị cổng vào' },
    { id: 'sc_ci_monitor', name: 'Màn hình giám sát (Bảo vệ)' },
  ],
  entities: [
    { id: 'en_ci_card', name: 'RfidCard' },
    { id: 'en_ci_session', name: 'ParkingSession' },
    { id: 'en_ci_vehicle', name: 'Vehicle' },
  ],
});

// =====================================================================================================================
// 3. ACTIVITY (dựng tay để guard rõ nghĩa, rồi dùng bố cục + dựng hình của UMLab)
// =====================================================================================================================

class Act {
  nodes: ActNode[] = [];
  edges: ActEdge[] = [];
  constructor(readonly lanes: ActivityGraph['lanes']) {}
  private n(kind: ActNodeKind, lane: string, name = '', extra: Partial<ActNode> = {}) {
    const id = `n${this.nodes.length + 1}`;
    this.nodes.push({ id, kind, name, laneId: lane, ...extra });
    return id;
  }
  start = (lane: string) => this.n('initial', lane);
  end = (lane: string) => this.n('final', lane);
  flowEnd = (lane: string) => this.n('flowFinal', lane);
  act = (lane: string, name: string) => this.n('action', lane, name);
  call = (lane: string, name: string, useCaseId: string) => this.n('callBehavior', lane, name, { includeUseCaseId: useCaseId });
  dec = (lane: string) => this.n('decision', lane);
  merge = (lane: string) => this.n('merge', lane);
  /** Nối tuần tự a → b → c… */
  seq = (...ids: string[]) => {
    for (let i = 1; i < ids.length; i++) this.to(ids[i - 1], ids[i]);
  };
  to = (from: string, to: string, guard?: string) =>
    this.edges.push({ id: `e${this.edges.length + 1}`, from, to, ...(guard ? { guard: `[${guard}]` } : {}) });
  graph = (): ActivityGraph => ({ lanes: this.lanes, nodes: this.nodes, edges: this.edges });
}
const lane = (id: string, name: string, actorId?: string) => ({ id, name, ...(actorId ? { actorId } : {}) });

function activityLogin(): ActivityGraph {
  const L = 'l_sv';
  const H = 'l_ht';
  const a = new Act([lane(L, 'Sinh viên / Giảng viên', SV), lane(H, 'Hệ thống UniPark+')]);
  const s = a.start(L);
  const open = a.act(L, 'Mở ứng dụng, chọn Đăng nhập');
  const show = a.act(H, 'Hiển thị màn hình đăng nhập');
  const mInput = a.merge(L);
  const input = a.act(L, 'Nhập email, mật khẩu, nhấn Đăng nhập');
  const check = a.act(H, 'Kiểm tra dữ liệu nhập');
  const d1 = a.dec(H);
  const errInput = a.act(H, 'Thông báo nhập thiếu / email sai định dạng');
  const auth = a.act(H, 'Tìm tài khoản theo email, đối chiếu mật khẩu (bcrypt)');
  const d2 = a.dec(H);
  const errCred = a.act(H, 'Thông báo sai email hoặc mật khẩu');
  const status = a.act(H, 'Kiểm tra trạng thái tài khoản');
  const d3 = a.dec(H);
  const errLock = a.act(H, 'Thông báo tài khoản bị khoá / chưa xác thực email');
  const ff1 = a.flowEnd(H);
  const device = a.act(H, 'Kiểm tra thiết bị tin cậy');
  const d4 = a.dec(H);
  const trusted = a.act(H, 'Cập nhật lần dùng thiết bị, cấp access & refresh token');
  const otpSend = a.act(H, 'Sinh OTP, gửi email, tạo phiên chờ xác thực');
  const mOtp = a.merge(L);
  const otpInput = a.act(L, 'Nhập mã OTP');
  const otpVerify = a.act(H, 'Xác thực mã OTP');
  const d5 = a.dec(H);
  const otpWrong = a.act(H, 'Thông báo mã OTP không đúng');
  const otpLocked = a.act(H, 'Thông báo OTP hết hạn / bị khoá, yêu cầu đăng nhập lại');
  const ff2 = a.flowEnd(H);
  const newDev = a.act(H, 'Ghi nhận thiết bị tin cậy, cấp token, gửi email cảnh báo');
  const mDone = a.merge(H);
  const save = a.act(H, 'Lưu phiên đăng nhập, chuyển đến Trang chủ');
  const e = a.end(H);

  a.seq(s, open, show, mInput, input, check, d1);
  a.to(d1, errInput, 'không hợp lệ');
  a.to(errInput, mInput);
  a.to(d1, auth, 'hợp lệ');
  a.to(auth, d2);
  a.to(d2, errCred, 'sai email hoặc mật khẩu');
  a.to(errCred, mInput);
  a.to(d2, status, 'đúng');
  a.to(status, d3);
  a.to(d3, errLock, 'bị khoá hoặc chưa xác thực email');
  a.to(errLock, ff1);
  a.to(d3, device, 'đang hoạt động');
  a.to(device, d4);
  a.to(d4, trusted, 'thiết bị đã tin cậy');
  a.to(trusted, mDone);
  a.to(d4, otpSend, 'thiết bị mới');
  a.seq(otpSend, mOtp, otpInput, otpVerify, d5);
  a.to(d5, otpWrong, 'sai, còn lượt nhập');
  a.to(otpWrong, mOtp);
  a.to(d5, otpLocked, 'hết hạn hoặc sai quá 5 lần');
  a.to(otpLocked, ff2);
  a.to(d5, newDev, 'đúng');
  a.to(newDev, mDone);
  a.seq(mDone, save, e);
  return a.graph();
}

function activityRegister(): ActivityGraph {
  const L = 'l_sv';
  const H = 'l_ht';
  const a = new Act([lane(L, 'Sinh viên / Giảng viên', SV), lane(H, 'Hệ thống UniPark+')]);
  const s = a.start(L);
  const choose = a.act(L, 'Chọn Tạo tài khoản');
  const form = a.act(H, 'Hiển thị form thông tin cá nhân');
  const mInfo = a.merge(L);
  const info = a.act(L, 'Nhập họ tên, email, giới tính, ngày sinh, SĐT');
  const check = a.act(H, 'Kiểm tra dữ liệu nhập');
  const d1 = a.dec(H);
  const errInfo = a.act(H, 'Hiển thị lỗi tại trường nhập sai');
  const email = a.act(H, 'Kiểm tra email trong hệ thống');
  const d2 = a.dec(H);
  const dup = a.act(H, 'Thông báo email đã được đăng ký');
  const ff1 = a.flowEnd(H);
  const saveProfile = a.act(H, 'Lưu / cập nhật hồ sơ chưa xác thực');
  const sendOtp = a.act(H, 'Sinh OTP, gửi email, hiển thị màn hình OTP');
  const mOtp = a.merge(L);
  const otp = a.act(L, 'Nhập mã OTP (hoặc Gửi lại mã)');
  const verify = a.act(H, 'Xác thực OTP');
  const d3 = a.dec(H);
  const otpErr = a.act(H, 'Thông báo mã OTP không đúng / hết hạn');
  const verified = a.act(H, 'Đánh dấu email đã xác thực, cấp vé đăng ký 15 phút');
  const showPw = a.act(H, 'Hiển thị màn hình đặt mật khẩu');
  const mPw = a.merge(L);
  const pw = a.act(L, 'Nhập mật khẩu và xác nhận mật khẩu');
  const d4 = a.dec(H);
  const pwErr = a.act(H, 'Báo lỗi mật khẩu');
  const ticket = a.act(H, 'Kiểm tra vé đăng ký');
  const d5 = a.dec(H);
  const expired = a.act(H, 'Thông báo phiên đăng ký hết hạn');
  const ff2 = a.flowEnd(H);
  const complete = a.act(H, 'Lưu mật khẩu (bcrypt), ghi nhận thiết bị tin cậy, cấp token');
  const showVeh = a.act(H, 'Hiển thị bước khai báo phương tiện');
  const d6 = a.dec(L);
  const mVeh = a.merge(L);
  const veh = a.call(L, 'Khai báo phương tiện (biển số, loại xe, hãng)', UC_VEHICLE);
  const saveVeh = a.act(H, 'Kiểm tra biển số và lưu phương tiện');
  const d7 = a.dec(H);
  const vehErr = a.act(H, 'Thông báo biển số đã được đăng ký');
  const mPkg = a.merge(H);
  const pkgs = a.act(H, 'Hiển thị gói dịch vụ đang mở bán');
  const enter = a.act(L, 'Xem gói, chọn Vào ứng dụng');
  const activate = a.act(H, 'Kích hoạt phiên đăng nhập, chuyển đến Trang chủ');
  const e = a.end(H);

  a.seq(s, choose, form, mInfo, info, check, d1);
  a.to(d1, errInfo, 'không hợp lệ');
  a.to(errInfo, mInfo);
  a.to(d1, email, 'hợp lệ');
  a.to(email, d2);
  a.to(d2, dup, 'đã thuộc tài khoản đã xác thực');
  a.to(dup, ff1);
  a.to(d2, saveProfile, 'chưa có / chưa xác thực');
  a.seq(saveProfile, sendOtp, mOtp, otp, verify, d3);
  a.to(d3, otpErr, 'sai hoặc hết hạn');
  a.to(otpErr, mOtp);
  a.to(d3, verified, 'đúng');
  a.seq(verified, showPw, mPw, pw, d4);
  a.to(d4, pwErr, 'dưới 8 ký tự hoặc không khớp');
  a.to(pwErr, mPw);
  a.to(d4, ticket, 'hợp lệ');
  a.to(ticket, d5);
  a.to(d5, expired, 'hết hạn');
  a.to(expired, ff2);
  a.to(d5, complete, 'còn hạn');
  a.seq(complete, showVeh, d6);
  a.to(d6, mVeh, 'khai báo xe');
  a.seq(mVeh, veh, saveVeh, d7);
  a.to(d7, vehErr, 'biển số thuộc tài khoản khác');
  a.to(vehErr, mVeh);
  a.to(d7, mPkg, 'hợp lệ');
  a.to(d6, mPkg, 'bỏ qua');
  a.seq(mPkg, pkgs, enter, activate, e);
  return a.graph();
}

function activityCheckin(): ActivityGraph {
  const L = 'l_sv';
  const G = 'l_gate';
  const H = 'l_ht';
  const A = 'l_ai';
  const B = 'l_bv';
  const a = new Act([
    lane(L, 'Sinh viên / Giảng viên', SV),
    lane(G, 'Thiết bị cổng (IoT)', GATE),
    lane(H, 'Hệ thống UniPark+'),
    lane(A, 'Hệ thống AI Vision', AI),
    lane(B, 'Bảo vệ', BV),
  ]);
  const s = a.start(L);
  const mSwipe = a.merge(L);
  const swipe = a.act(L, 'Quẹt thẻ RFID tại cổng vào');
  const read = a.act(G, 'Đọc UID thẻ, gửi sự kiện quẹt thẻ (MQTT)');
  const card = a.act(H, 'Xác thực thẻ RFID, lấy thông tin chủ thẻ');
  const d1 = a.dec(H);
  const sess = a.act(H, 'Kiểm tra phiên gửi xe đang mở');
  const d2 = a.dec(H);
  const vehicles = a.act(H, 'Lấy danh sách xe đã đăng ký');
  const d3 = a.dec(H);
  const capture = a.act(H, 'Chụp ảnh camera cổng vào');
  const d4 = a.dec(H);
  const recognize = a.act(A, 'Nhận diện biển số, trả về biển số + độ tin cậy');
  const match = a.act(H, 'Kiểm tra độ tin cậy, đối chiếu biển số với xe đã đăng ký');
  const d5 = a.dec(H);
  const fail = a.act(H, 'Ghi nhận lần thất bại, hiển thị ảnh lên màn hình giám sát');
  const deny2 = a.act(G, 'Báo hiệu từ chối, yêu cầu quẹt lại');
  const emergency = a.act(H, 'Bật yêu cầu xử lý thủ công trên màn hình giám sát');
  const guard = a.call(B, 'Xác nhận xe vào', UC_CONFIRMIN);
  const manual = a.act(H, 'Tạo phiên gửi xe theo xác nhận của Bảo vệ');
  const open = a.act(H, 'Tạo phiên gửi xe, cập nhật số chỗ trống');
  const mOpen = a.merge(H);
  const cmd = a.act(H, 'Gửi lệnh mở barrier, cập nhật màn hình giám sát, thông báo "Xe đã vào bãi"');
  const barrier = a.act(G, 'Mở barrier');
  const drive = a.act(L, 'Đưa xe vào bãi');
  const close = a.act(G, 'Đóng barrier khi cảm biến xác nhận xe đã qua, báo trạng thái');
  const done = a.act(H, 'Ghi nhận barrier đã đóng, hoàn tất lượt vào');
  const e = a.end(H);
  const mDeny = a.merge(H);
  const deny = a.act(H, 'Gửi lệnh từ chối kèm mã lỗi tới thiết bị cổng');
  const denyGate = a.act(G, 'Báo hiệu từ chối, giữ barrier đóng');
  const ff = a.flowEnd(G);

  a.seq(s, mSwipe, swipe, read, card, d1);
  a.to(d1, mDeny, 'thẻ không tồn tại / bị vô hiệu hoá');
  a.to(d1, sess, 'thẻ hợp lệ');
  a.to(sess, d2);
  a.to(d2, mDeny, 'đã có phiên đang mở');
  a.to(d2, vehicles, 'không có phiên mở');
  a.to(vehicles, d3);
  a.to(d3, mDeny, 'chưa đăng ký xe');
  a.to(d3, capture, 'có xe');
  a.to(capture, d4);
  a.to(d4, mDeny, 'camera lỗi');
  a.to(d4, recognize, 'chụp được ảnh');
  a.seq(recognize, match, d5);
  a.to(d5, fail, 'không đạt, dưới 3 lần');
  a.seq(fail, deny2);
  a.to(deny2, mSwipe);
  a.to(d5, emergency, 'không đạt lần thứ 3');
  a.seq(emergency, guard, manual, mOpen);
  a.to(d5, open, 'đạt ngưỡng và khớp xe');
  a.to(open, mOpen);
  a.seq(mOpen, cmd, barrier, drive, close, done, e);
  a.seq(mDeny, deny, denyGate, ff);
  return a.graph();
}

// =====================================================================================================================
// 4. SEQUENCE (actor → boundary → control → entity, đặt tên message theo hàm thật trong code)
// =====================================================================================================================

class Seq {
  lifelines: SeqGenLifeline[] = [];
  private stack: SeqGenItem[][] = [[]];
  ll(kind: SeqLifelineKind, name: string, actorId?: string) {
    const l: SeqGenLifeline = { id: `ll_${this.lifelines.length + 1}`, kind, name, ...(actorId ? { actorId } : {}) };
    this.lifelines.push(l);
    return l.id;
  }
  private get cur() {
    return this.stack[this.stack.length - 1];
  }
  private m(kind: SeqMsgKind, from: string, to: string, name: string) {
    this.cur.push({ type: 'msg', msg: { id: `msg_${uid('x')}`, kind, from, to, name } });
  }
  call = (from: string, to: string, name: string) => this.m('sync', from, to, name);
  async = (from: string, to: string, name: string) => this.m('async', from, to, name);
  reply = (from: string, to: string, name: string) => this.m('reply', from, to, name);
  self = (on: string, name: string) => this.m('self', on, on, name);
  create = (from: string, to: string, name: string) => this.m('create', from, to, name);
  destroy = (from: string, to: string, name: string) => this.m('destroy', from, to, name);
  ref = (name: string, useCaseId: string, covers: string[]) =>
    this.cur.push({ type: 'ref', id: `ref_${uid('x')}`, name, useCaseId, covers });
  /** Fragment: mỗi operand là [guard, nội dung]. */
  frag(operator: 'alt' | 'opt' | 'loop' | 'break', ...operands: [string, () => void][]) {
    const ops = operands.map(([guard, body]) => {
      this.stack.push([]);
      body();
      return { guard, items: this.stack.pop()! };
    });
    this.cur.push({ type: 'fragment', id: `frag_${uid('x')}`, operator, operands: ops });
  }
  graph = (): SequenceGraph => ({ lifelines: this.lifelines, items: this.stack[0] });
}

function sequenceLogin(): SequenceGraph {
  const q = new Seq();
  const u = q.ll('actor', 'Sinh viên / Giảng viên', SV);
  const ui = q.ll('boundary', 'LoginScreen');
  const c = q.ll('control', 'AuthController');
  const user = q.ll('entity', 'User');
  const dev = q.ll('entity', 'TrustedDevice');
  const otp = q.ll('entity', 'OtpCode');
  const ses = q.ll('entity', 'LoginSession');
  const mail = q.ll('lifeline', 'Email Service (SMTP)');

  q.call(u, ui, 'nhapThongTin(email, matKhau)');
  q.self(ui, 'kiemTraDuLieu()');
  q.frag('break', [
    'dữ liệu không hợp lệ',
    () => q.reply(ui, u, 'hienThiLoi("Email không đúng định dạng")'),
  ]);
  q.call(ui, c, 'login(email, password, deviceFingerprint)');
  q.call(c, user, 'findByEmail(email)');
  q.reply(user, c, 'user');
  q.self(c, 'bcrypt.compare(password, pwdHash)');
  q.frag('break', [
    'sai email hoặc mật khẩu',
    () => {
      q.reply(c, ui, '401 INVALID_CREDENTIALS');
      q.reply(ui, u, 'hienThiLoi("Email hoặc mật khẩu không đúng")');
    },
  ]);
  q.frag('break', [
    'tài khoản bị khoá hoặc chưa xác thực email',
    () => {
      q.reply(c, ui, '403 ACCOUNT_LOCKED / EMAIL_NOT_VERIFIED');
      q.reply(ui, u, 'hienThiThongBao()');
    },
  ]);
  q.call(c, dev, 'findByUserAndFingerprint(userId, fingerprint)');
  q.reply(dev, c, 'trustedDevice');
  q.frag(
    'alt',
    [
      'thiết bị đã tin cậy',
      () => {
        q.call(c, dev, 'touchLastUsedAt(deviceId)');
        q.self(c, 'issueTokenPair(user)');
        q.reply(c, ui, 'SUCCESS, accessToken, refreshToken');
      },
    ],
    [
      'thiết bị mới',
      () => {
        q.call(c, otp, 'generate(userId, NEW_DEVICE_LOGIN)');
        q.reply(otp, c, 'maOtp');
        q.async(c, mail, 'sendNewDeviceLoginOtp(email, maOtp)');
        q.create(c, ses, 'create(userId, fingerprint, deviceName)');
        q.reply(ses, c, 'loginSessionId');
        q.reply(c, ui, 'NEW_DEVICE_OTP_REQUIRED, loginSessionId');
        q.reply(ui, u, 'hienThiManHinhOTP()');
        q.call(u, ui, 'nhapOTP(maOtp)');
        q.call(ui, c, 'verifyDeviceOtp(loginSessionId, otp)');
        q.call(c, ses, 'get(loginSessionId)');
        q.reply(ses, c, 'session');
        q.call(c, otp, 'verify(userId, NEW_DEVICE_LOGIN, otp)');
        q.reply(otp, c, 'ketQua');
        q.frag('break', [
          'OTP sai / hết hạn / bị khoá',
          () => {
            q.reply(c, ui, '401 INVALID_OTP / OTP_LOCKED');
            q.reply(ui, u, 'hienThiLoi("Mã OTP không đúng hoặc đã hết hạn")');
          },
        ]);
        q.call(c, dev, 'create(userId, fingerprint, deviceName)');
        q.destroy(c, ses, 'delete(loginSessionId)');
        q.self(c, 'issueTokenPair(user)');
        q.async(c, mail, 'sendNewDeviceLoginAlert(email, thietBi)');
        q.reply(c, ui, 'accessToken, refreshToken');
      },
    ],
  );
  q.self(ui, 'luuPhien(token) → SecureStore');
  q.reply(ui, u, 'chuyenDenTrangChu()');
  return q.graph();
}

function sequenceRegister(): SequenceGraph {
  const q = new Seq();
  const u = q.ll('actor', 'Sinh viên / Giảng viên', SV);
  const ui = q.ll('boundary', 'RegisterScreen');
  const c = q.ll('control', 'AuthController');
  const pay = q.ll('control', 'PaymentController');
  const user = q.ll('entity', 'User');
  const otp = q.ll('entity', 'OtpCode');
  const tk = q.ll('entity', 'RegistrationToken');
  const dev = q.ll('entity', 'TrustedDevice');
  const pkg = q.ll('entity', 'ServicePackage');
  const mail = q.ll('lifeline', 'Email Service (SMTP)');

  q.call(u, ui, 'chonTaoTaiKhoan()');
  q.reply(ui, u, 'hienThiFormThongTin()');
  q.call(u, ui, 'nhapThongTin(hoTen, email, gioiTinh, ngaySinh, sdt)');
  q.self(ui, 'kiemTraDuLieu()');
  q.frag('break', ['dữ liệu không hợp lệ', () => q.reply(ui, u, 'hienThiLoi(truongSai)')]);
  q.call(ui, c, 'startRegistration(email, hoTen, gioiTinh, ngaySinh, sdt)');
  q.call(c, user, 'findByEmailInsensitive(email)');
  q.reply(user, c, 'user');
  q.frag('break', [
    'email đã thuộc tài khoản đã xác thực',
    () => {
      q.reply(c, ui, '409 EMAIL_ALREADY_REGISTERED');
      q.reply(ui, u, 'hienThiLoi("Email đã được đăng ký")');
    },
  ]);
  q.call(c, user, 'save(hoSo, emailVerified = false)');
  q.call(c, otp, 'generate(userId, EMAIL_VERIFICATION)');
  q.reply(otp, c, 'maOtp');
  q.async(c, mail, 'sendEmailVerificationOtp(email, maOtp)');
  q.reply(c, ui, 'maskedEmail, expiresInMinutes');
  q.reply(ui, u, 'hienThiManHinhOTP(maskedEmail)');

  q.call(u, ui, 'nhapOTP(maOtp)');
  q.call(ui, c, 'verifyRegistrationOtp(email, otp)');
  q.call(c, otp, 'verify(userId, EMAIL_VERIFICATION, otp)');
  q.reply(otp, c, 'ketQua');
  q.frag('break', [
    'OTP sai hoặc hết hạn',
    () => {
      q.reply(c, ui, '401 INVALID_OTP');
      q.reply(ui, u, 'hienThiLoi("Mã OTP không đúng hoặc đã hết hạn")');
    },
  ]);
  q.call(c, user, 'save(emailVerified = true)');
  q.create(c, tk, 'createRegistrationToken(userId)');
  q.reply(tk, c, 'registrationToken');
  q.reply(c, ui, 'registrationToken');
  q.reply(ui, u, 'hienThiManHinhDatMatKhau()');

  q.call(u, ui, 'nhapMatKhau(matKhau, xacNhan)');
  q.self(ui, 'kiemTraMatKhau()');
  q.frag('break', ['dưới 8 ký tự hoặc không khớp', () => q.reply(ui, u, 'hienThiLoi("Mật khẩu không hợp lệ")')]);
  q.call(ui, c, 'completeRegistration(registrationToken, password, deviceFingerprint)');
  q.call(c, tk, 'getRegistrationToken(registrationToken)');
  q.reply(tk, c, 'userId');
  q.frag('break', [
    'vé đăng ký hết hạn',
    () => {
      q.reply(c, ui, '401 REGISTRATION_SESSION_EXPIRED');
      q.reply(ui, u, 'hienThiLoi("Phiên đăng ký đã hết hạn")');
    },
  ]);
  q.call(c, user, 'save(pwdHash = bcrypt(password))');
  q.call(c, dev, 'create(userId, fingerprint, deviceName)');
  q.destroy(c, tk, 'deleteRegistrationToken(registrationToken)');
  q.self(c, 'issueTokenPair(user)');
  q.reply(c, ui, 'SUCCESS, user, accessToken, refreshToken');
  q.self(ui, 'applySession(session, kichHoat = false)');
  q.reply(ui, u, 'hienThiBuocKhaiBaoXe()');
  q.frag('opt', [
    'người dùng khai báo phương tiện',
    () => q.ref('Đăng ký / Chỉnh sửa phương tiện', UC_VEHICLE, [u, ui]),
  ]);
  q.call(ui, pay, 'listPackages()');
  q.call(pay, pkg, 'findActive()');
  q.reply(pkg, pay, 'danhSachGoi');
  q.reply(pay, ui, 'danhSachGoi');
  q.reply(ui, u, 'hienThiGoiDichVu(danhSachGoi)');
  q.call(u, ui, 'vaoUngDung()');
  q.self(ui, 'activateSession()');
  q.reply(ui, u, 'chuyenDenTrangChu()');
  return q.graph();
}

function sequenceCheckin(): SequenceGraph {
  const q = new Seq();
  const u = q.ll('actor', 'Sinh viên / Giảng viên', SV);
  const gate = q.ll('boundary', 'Thiết bị cổng vào');
  const mon = q.ll('boundary', 'Màn hình giám sát');
  const gel = q.ll('control', 'GateEventListener');
  const svc = q.ll('control', 'VehicleCheckinService');
  const card = q.ll('entity', 'RfidCard');
  const ses = q.ll('entity', 'ParkingSession');
  const veh = q.ll('entity', 'Vehicle');
  const cam = q.ll('lifeline', 'Camera cổng vào');
  const ai = q.ll('lifeline', 'AI Service', AI);

  q.call(u, gate, 'quetThe(theRFID)');
  q.async(gate, gel, 'MQTT entry/rfid {cardUid}');
  q.call(gel, svc, 'handleRfidScanned(cardUid)');
  q.call(svc, card, 'findActiveCardByUid(cardUid)');
  q.reply(card, svc, 'card');
  q.frag('break', [
    'thẻ không tồn tại / bị vô hiệu hoá',
    () => {
      q.async(svc, gate, 'MQTT DENY {CARD_NOT_FOUND}');
      q.reply(gate, u, 'báo hiệu từ chối');
    },
  ]);
  q.call(svc, ses, 'findBlockingSession(cardUid, userId)');
  q.reply(ses, svc, 'phienDangMo');
  q.frag('break', [
    'đã có phiên đang mở',
    () => {
      q.async(svc, mon, 'broadcastEntryAttempt(ALREADY_PARKED)');
      q.async(svc, gate, 'MQTT DENY {ALREADY_PARKED}');
      q.reply(gate, u, 'báo hiệu từ chối');
    },
  ]);
  q.call(svc, veh, 'findVehiclesByUserId(userId)');
  q.reply(veh, svc, 'danhSachXe');
  q.frag('break', [
    'chưa đăng ký phương tiện',
    () => {
      q.async(svc, gate, 'MQTT DENY {NO_REGISTERED_VEHICLE}');
      q.reply(gate, u, 'báo hiệu từ chối');
    },
  ]);
  q.call(svc, cam, 'capturePhoto()');
  q.reply(cam, svc, 'anh');
  q.call(svc, ai, 'recognizePlate(anh)');
  q.reply(ai, svc, 'plate_text, confidence, annotated_image');
  q.self(svc, 'normalizePlate() + doiChieuXeDaDangKy()');
  q.frag(
    'alt',
    [
      'độ tin cậy < ngưỡng hoặc biển số không khớp',
      () => {
        q.self(svc, 'registerFailure(cardUid) → attemptCount');
        q.async(svc, mon, 'broadcastEntryAttempt(AI_LOW_CONFIDENCE | PLATE_MISMATCH, anh)');
        q.async(svc, gate, 'MQTT DENY');
        q.reply(gate, u, 'báo hiệu từ chối, quẹt lại');
        q.frag('opt', [
          'attemptCount ≥ 3',
          () => q.ref('Xác nhận xe vào (Bảo vệ xử lý thủ công)', UC_CONFIRMIN, [mon, svc]),
        ]);
      },
    ],
    [
      'else',
      () => {
        q.create(svc, ses, 'openSession(vehicleId, userId, plate, entryImage)');
        q.reply(ses, svc, 'session (CHECKED_IN)');
        q.async(svc, gate, 'MQTT OPEN {sessionId, plate}');
        q.async(svc, mon, 'broadcastEntryAttempt(MATCHED, session)');
        q.self(svc, 'notifySessionStarted("Xe đã vào bãi")');
        q.reply(gate, u, 'mở barrier');
        q.call(u, gate, 'diChuyenXeQuaCong()');
        q.async(gate, gel, 'MQTT entry/barrier-status {sessionId, CLOSED}');
        q.call(gel, ses, 'updateEntryConfirmedAt(sessionId, thoiDiem)');
        q.async(gel, mon, 'broadcastBarrierClosed(sessionId)');
      },
    ],
  );
  return q.graph();
}

// =====================================================================================================================
// 5. Ghép project + tệp lẻ
// =====================================================================================================================

const folders: Folder[] = [
  { id: 'f_01_usecase', parentId: null, name: '01. Use Case', order: 0 },
  { id: 'f_02_dangnhap', parentId: null, name: '02. Đăng nhập', order: 1 },
  { id: 'f_03_dangky', parentId: null, name: '03. Đăng ký tài khoản', order: 2 },
  { id: 'f_04_checkin', parentId: null, name: '04. Check-in bãi xe', order: 3 },
];

const diagrams: DiagramRecord[] = [useCaseDiagram];
const files: { file: string; diagram: DiagramRecord }[] = [{ file: '01-usecase-tong-quat', diagram: useCaseDiagram }];

function feature(
  slug: string,
  folderId: string,
  ucId: string,
  spec: ReturnType<typeof normSpec>,
  act: ActivityGraph,
  seq: SequenceGraph,
  no: string,
) {
  const uc = byId.get(ucId)!;
  const label = `${uc.data.code as string} ${uc.name}`;
  const specId = `dg_spec_${slug}`;
  uc.data.specDiagramId = specId;
  const base = { folderId, createdAt: NOW, updatedAt: NOW, generatedFrom: null };
  const specD: DiagramRecord = {
    ...base,
    id: specId,
    type: 'usecase-spec',
    name: `Đặc tả ${label}`,
    order: 0,
    canvas: { background: '#FFFFFF', grid: false },
    views: [],
    connectors: [],
    data: spec,
  };
  const a = activityDiagram(act, layoutActivity(act), {});
  const actD: DiagramRecord = {
    ...base,
    id: `dg_act_${slug}`,
    type: 'activity',
    name: `Activity - ${label}`,
    order: 1,
    canvas: { background: '#FFFFFF', grid: true },
    views: a.views,
    connectors: a.connectors,
    data: null,
  };
  a.model.forEach(add);
  const s = sequenceDiagram(seq, layoutSequence(seq), {});
  const seqD: DiagramRecord = {
    ...base,
    id: `dg_seq_${slug}`,
    type: 'sequence',
    name: `Sequence - ${label}`,
    order: 2,
    canvas: { background: '#FFFFFF', grid: true, numbering: true },
    views: s.views,
    connectors: s.connectors,
    data: null,
  };
  s.model.forEach(add);
  diagrams.push(specD, actD, seqD);
  files.push(
    { file: `${no}a-dac-ta-${slug}`, diagram: specD },
    { file: `${no}b-activity-${slug}`, diagram: actD },
    { file: `${no}c-sequence-${slug}`, diagram: seqD },
  );
}

feature('dang-nhap', 'f_02_dangnhap', UC_LOGIN, specLogin, activityLogin(), sequenceLogin(), '02');
feature('dang-ky-tai-khoan', 'f_03_dangky', UC_REGISTER, specRegister, activityRegister(), sequenceRegister(), '03');
feature('check-in', 'f_04_checkin', UC_CHECKIN, specCheckin, activityCheckin(), sequenceCheckin(), '04');

const bundle: ProjectBundle = {
  project: {
    id: 'p_unipark_phantich',
    name: 'UniPark+ — Phân tích thiết kế',
    description: 'Use case tổng quát; đặc tả, activity, sequence cho Đăng nhập, Đăng ký tài khoản, Check-in bãi xe.',
    color: '#2E62E6',
    icon: 'car',
  },
  folders,
  diagrams,
  model,
  meta: {},
};

mkdirSync(OUT, { recursive: true });
const write = (name: string, value: unknown) => {
  const text = stringifyFile(value);
  // kiểm tra bằng đúng bộ đọc của UMLab trước khi ghi
  const parsed = parseImport(text);
  writeFileSync(join(OUT, name), text, 'utf8');
  return parsed.kind;
};

console.log(write('UniPark-Plus-Phan-tich.umlab-project.json', toProjectFile(bundle, NOW)), 'project');
for (const f of files)
  console.log(
    write(`${f.file}.umlab.json`, toDiagramFile(f.diagram, referencedModel(f.diagram, model), NOW)),
    f.file,
  );
console.log(`Use case: ${ucViews.filter((v) => v.shape === 'uc.usecase').length}, mới bổ sung: ${added.length}`);
console.log('Bổ sung:', added.join('; '));
