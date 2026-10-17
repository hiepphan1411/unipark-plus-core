// Sinh Class Diagram + ERD (PostgreSQL) UniPark+ cho UMLab.
//   - Class: bổ sung từ sơ đồ classDiagram.png của nhóm (giữ cách đặt tên thuộc tính tiếng Việt), sửa chỗ lệch với code.
//   - ERD: dựng từ chính các *.entity.ts của unipark-plus-core (tên bảng/cột thật, khoá ngoại theo @ManyToOne/@OneToOne).
// Chạy trong thư mục UMLab-tool:  npx vite-node ../diagrams/umlab/build-class-erd.ts
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  entityElement,
  parseAttribute,
  parseImport,
  parseOperation,
  referencedModel,
  relationshipElement,
  stringifyFile,
  toDiagramFile,
  type Connector,
  type DiagramRecord,
  type ErdColumn,
  type ErdEntity,
  type ErdRelationship,
  type FkAction,
  type ModelElement,
  type View,
} from '../../UMLab-tool/packages/core/src/index';

const OUT = dirname(fileURLToPath(import.meta.url));
const CORE = join(OUT, '../../unipark-plus-core/src/modules');
const NOW = '2026-10-17T00:00:00.000Z';

// =====================================================================================================================
// 1. CLASS DIAGRAM
// =====================================================================================================================

const clsModel: ModelElement[] = [];
const clsViews: View[] = [];
const clsConns: Connector[] = [];
const viewOf = new Map<string, string>();
let z = 0;

interface Box {
  id: string;
  rows: number;
  ops: number;
  isEnum: boolean;
}
const boxes: Box[] = [];

function klass(name: string, attrs: string[], ops: string[] = [], stereo: string[] = ['entity']): string {
  const id = `m_cls_${name}`;
  clsModel.push({
    id,
    kind: 'uml.class',
    name,
    data: {
      stereotypes: stereo,
      visibility: '+',
      isAbstract: false,
      isLeaf: false,
      isActive: false,
      templateParams: [],
      attributes: attrs.map((a, i) => ({ ...parseAttribute(a)!, id: `${id}_a${i + 1}` })),
      operations: ops.map((o, i) => ({ ...parseOperation(o)!, id: `${id}_o${i + 1}` })),
      literals: [],
      documentation: '',
    },
  });
  boxes.push({ id, rows: attrs.length, ops: ops.length, isEnum: false });
  return id;
}
function enumeration(name: string, literals: string[]): string {
  const id = `m_enum_${name}`;
  clsModel.push({
    id,
    kind: 'uml.enumeration',
    name,
    data: {
      stereotypes: [],
      visibility: '+',
      isAbstract: false,
      isLeaf: false,
      isActive: false,
      templateParams: [],
      attributes: [],
      operations: [],
      literals: literals.map((l, i) => ({ id: `${id}_l${i + 1}`, name: l })),
      documentation: '',
    },
  });
  boxes.push({ id, rows: literals.length, ops: 0, isEnum: true });
  return id;
}

type Ends = [{ multiplicity: string; role?: string }, { multiplicity: string; role?: string; navigable?: 'yes' }];
function rel(kind: 'cls.association' | 'cls.composition' | 'cls.aggregation', whole: string, part: string, ends: Ends) {
  const agg = kind === 'cls.composition' ? 'composite' : kind === 'cls.aggregation' ? 'shared' : 'none';
  const end = (classId: string, a: string, o: Ends[number]) => ({
    classId,
    role: o.role ?? '',
    multiplicity: o.multiplicity,
    navigable: 'navigable' in o && o.navigable ? o.navigable : 'unspecified',
    aggregation: a,
    visibility: '',
    isOrdered: false,
    isUnique: false,
  });
  const id = `m_assoc_${clsConns.length + 1}`;
  clsModel.push({
    id,
    kind: 'uml.association',
    name: '',
    data: { showDirection: false, ends: [end(whole, agg, ends[0]), end(part, 'none', ends[1])] },
  });
  clsConns.push({
    id: `c_cls_${clsConns.length + 1}`,
    kind,
    modelId: id,
    source: { viewId: `v_${whole}` },
    target: { viewId: `v_${part}` },
    routing: 'smart',
    waypoints: [],
    labels: [],
    props: {},
    style: {},
    z: 500 + clsConns.length,
  });
}

// ---- enum (giá trị đúng theo *.constants.ts) ----
const E = {
  role: enumeration('UserRole', ['STUDENT', 'LECTURER', 'SECURITY', 'ADMIN']),
  status: enumeration('UserStatus', ['ACTIVE', 'LOCKED']),
  gender: enumeration('Gender', ['MALE', 'FEMALE', 'OTHER']),
  camera: enumeration('CameraType', ['ENTRY_GATE', 'EXIT_GATE', 'SURVEILLANCE', 'FACE']),
  checkin: enumeration('CheckinStatus', ['CHECKED_IN', 'AWAITING_PAYMENT', 'CHECKED_OUT']),
  checkoutPay: enumeration('CheckoutPaymentMethod', ['ACTIVE_PACKAGE', 'WALLET_DEDUCTED', 'WALLET_DEBT', 'SEPAY_PENDING']),
  txType: enumeration('TransactionType', ['TOPUP', 'PARKING_FEE', 'PACKAGE_PURCHASE', 'REFUND']),
  txStatus: enumeration('TransactionStatus', ['PENDING', 'SUCCESS', 'FAILED']),
  payMethod: enumeration('PaymentMethod', ['WALLET', 'CASH', 'BANK_TRANSFER']),
  target: enumeration('PackageTargetRole', ['ALL', 'STUDENT', 'LECTURER']),
  repType: enumeration('ReputationEventType', [
    'VIOLATION_MINOR',
    'VIOLATION_MODERATE',
    'VIOLATION_SEVERE',
    'FRAUD_SUSPECTED',
    'CHECKIN_CLEAN',
    'COMPLAINT_ACCEPTED',
  ]),
  cmpStatus: enumeration('ComplaintStatus', ['PENDING', 'ACCEPTED', 'REJECTED', 'ESCALATED']),
  cmpSource: enumeration('ComplaintSource', ['USER', 'SYSTEM_REVIEW']),
  notiType: enumeration('NotificationType', [
    'CHECKIN_SUCCESS',
    'CHECKOUT_SUCCESS',
    'VIOLATION_DETECTED',
    'VIOLATION_COMPLAINT_RESOLVED',
    'PAYMENT_TOPUP_SUCCESS',
    'PAYMENT_BALANCE_LOW',
    'PACKAGE_EXPIRING',
    'PACKAGE_EXPIRED',
    'PACKAGE_RENEWED',
    'NEW_DEVICE_LOGIN',
    'SYSTEM_ANNOUNCEMENT',
  ]),
  platform: enumeration('DevicePlatform', ['ANDROID', 'IOS', 'WEB']),
  otp: enumeration('OtpPurpose', ['EMAIL_VERIFICATION', 'PASSWORD_RESET', 'NEW_DEVICE_LOGIN']),
  shift: enumeration('ShiftKind', ['REGULAR', 'EXTRA']),
  cardAction: enumeration('RfidCardAction', ['ASSIGN', 'REVOKE']),
};

// ---- class ----
const C = {
  user: klass(
    'User',
    [
      '- id : int {id}',
      '- userIdNumber : String [0..1]',
      '- email : String {unique}',
      '- passwordHash : String',
      '- hoTen : String [0..1]',
      '- soDienThoai : String [0..1]',
      '- gioiTinh : Gender [0..1]',
      '- ngaySinh : Date [0..1]',
      '- role : UserRole = STUDENT',
      '- status : UserStatus = ACTIVE',
      '- diemUyTin : int = 100',
      '- emailVerified : boolean = false',
      '- isDelete : boolean = false',
      '- tokenVersion : int = 0',
      '- createdAt : DateTime',
      '- updatedAt : DateTime',
    ],
    ['+ dangNhap(email : String, matKhau : String) : TokenPair', '+ doiMatKhau(matKhauCu : String, matKhauMoi : String) : void'],
  ),
  wallet: klass(
    'Wallet',
    ['- id : int {id}', '- soDu : Decimal = 0', '- createdAt : DateTime', '- updatedAt : DateTime'],
    ['+ napTien(soTien : Decimal) : Transaction', '+ truTien(soTien : Decimal) : Transaction'],
  ),
  tx: klass('Transaction', [
    '- id : int {id}',
    '- amount : Decimal',
    '- type : TransactionType = PARKING_FEE',
    '- status : TransactionStatus = PENDING',
    '- method : PaymentMethod [0..1]',
    '- referenceCode : String [0..1] {unique}',
    '- sepayTransactionId : long [0..1] {unique}',
    '- sepayRawPayload : Json [0..1]',
    '- createdAt : DateTime',
  ]),
  vehicle: klass(
    'Vehicle',
    [
      '- id : int {id}',
      '- bienSo : String {unique}',
      '- loaiXe : String [0..1]',
      '- hangXe : String [0..1]',
      '- isDefault : boolean = false',
      '- isDelete : boolean = false',
      '- createdAt : DateTime',
    ],
    ['+ datMacDinh() : void'],
  ),
  card: klass('RfidCard', ['- id : UUID {id}', '- maThe : String {unique}', '- isActive : boolean = true', '- createdAt : DateTime']),
  cardHistory: klass('RfidCardHistory', [
    '- id : UUID {id}',
    '- maThe : String',
    '- hanhDong : RfidCardAction',
    '- ghiChu : String [0..1]',
    '- createdAt : DateTime',
  ]),
  session: klass(
    'ParkingSession',
    [
      '- id : UUID {id}',
      '- bienSoVao : String',
      '- bienSoRa : String [0..1]',
      '- thoiGianVao : DateTime',
      '- thoiGianRa : DateTime [0..1]',
      '- phiThu : Decimal [0..1]',
      '- trangThai : CheckinStatus = CHECKED_IN',
      '- maThe : String [0..1]',
      '- anhVao : String [0..1]',
      '- anhRa : String [0..1]',
      '- phuongThucThanhToan : CheckoutPaymentMethod [0..1]',
      '- maThamChieuThanhToan : String [0..1] {unique}',
      '- soPhutGui : int [0..1]',
      '- phatQuaDem : int [0..1]',
      '- xacNhanVaoLuc : DateTime [0..1]',
      '- xacNhanRaLuc : DateTime [0..1]',
      '- anhKhuonMatVao : String [0..1]',
      '- vectorKhuonMat : float [0..*]',
      '- diemKhopKhuonMat : float [0..1]',
    ],
    ['+ tinhPhi(bangGia : PricingRule) : Decimal', '+ dong(bienSoRa : String, anhRa : String) : void'],
  ),
  pkg: klass('ServicePackage', [
    '- id : int {id}',
    '- tenGoi : String',
    '- gia : Decimal',
    '- soNgay : int',
    '- isActive : boolean = true',
    '- doiTuong : PackageTargetRole = ALL',
    '- moTa : String [0..1]',
  ]),
  userPkg: klass(
    'UserPackage',
    [
      '- id : int {id}',
      '- ngayMua : DateTime',
      '- batDau : DateTime [0..1]',
      '- hetHan : DateTime',
      '- tuGiaHan : boolean = true',
      '- daXuLyGiaHanLuc : DateTime [0..1]',
    ],
    ['+ conHieuLuc() : boolean'],
  ),
  pricing: klass('PricingRule', [
    '- id : int {id}',
    '- loaiXe : String',
    '- giaCoBan : Decimal = 0',
    '- phatQuaDem : Decimal = 15000',
    '- soGioToiDa : int = 4',
    '- phiQuaGio : Decimal = 0',
    '- giaBanDem : Decimal = 0',
    '- gioBatDauDem : int = 22',
    '- gioKetThucDem : int = 6',
  ]),
  camera: klass(
    'CameraConfig',
    [
      '- id : UUID {id}',
      '- maCamera : String {unique}',
      '- type : CameraType = ENTRY_GATE',
      '- gateId : String [0..1]',
      '- vungROI : String [0..1]',
      '- nguongGocLech : float [0..1]',
      '- ipCamera : String [0..1]',
      '- streamUrl : String [0..1]',
    ],
    ['+ chupAnh() : byte[]'],
  ),
  gate: klass('Gate', ['- id : UUID {id}', '- maCong : String {unique}', '- tenCong : String', '- isActive : boolean = true']),
  rep: klass('ReputationEvent', [
    '- id : UUID {id}',
    '- loaiSuKien : ReputationEventType',
    '- diemAnhHuong : int',
    '- diemTruocKhi : int',
    '- diemSauKhi : int',
    '- anhMinhChung : String [0..1]',
    '- thoiGian : DateTime',
    '- ghiChu : String [0..1]',
  ]),
  complaint: klass('ReputationComplaint', [
    '- id : UUID {id}',
    '- nguon : ComplaintSource = USER',
    '- lyDoKhieuNai : String',
    '- anhDinhKem : String [0..1]',
    '- trangThai : ComplaintStatus = PENDING',
    '- ketQua : String [0..1]',
    '- thoiGianGui : DateTime',
    '- thoiGianXuLy : DateTime [0..1]',
  ]),
  noti: klass('Notification', [
    '- id : UUID {id}',
    '- tieuDe : String',
    '- noiDung : String',
    '- loai : NotificationType',
    '- duLieu : Json [0..1]',
    '- daDoc : boolean = false',
    '- createdAt : DateTime',
  ]),
  fcm: klass('UserFcmToken', [
    '- id : UUID {id}',
    '- fcmToken : String {unique}',
    '- tenThietBi : String [0..1]',
    '- nenTang : DevicePlatform',
    '- lanDungCuoi : DateTime',
  ]),
  trusted: klass('TrustedDevice', [
    '- id : int {id}',
    '- deviceFingerprint : String',
    '- tenThietBi : String [0..1]',
    '- lanDungCuoi : DateTime',
    '- createdAt : DateTime',
  ]),
  otp: klass(
    'OtpCode',
    [
      '- id : int {id}',
      '- codeHash : String',
      '- mucDich : OtpPurpose',
      '- hetHan : DateTime',
      '- soLanSai : int = 0',
      '- daDung : boolean = false',
    ],
    ['+ conHieuLuc() : boolean'],
  ),
  shift: klass('GuardShift', [
    '- id : UUID {id}',
    '- ngayTruc : Date',
    '- gioBatDau : String',
    '- gioKetThuc : String',
    '- viTri : String [0..1]',
    '- loaiCa : ShiftKind = REGULAR',
    '- ghiChu : String [0..1]',
  ]),
  param: klass('SystemParameter', [
    '- id : int {id}',
    '- tag : String',
    '- value : String',
    '- dataType : String',
    '- defaultValue : String',
    '- module : String [0..1]',
    '- isVisible : boolean = true',
  ]),
};

// ---- quan hệ (bội số / kiểu theo onDelete + nullable thật của khoá ngoại) ----
rel('cls.composition', C.user, C.wallet, [{ multiplicity: '1' }, { multiplicity: '1', role: 'vi' }]);
rel('cls.composition', C.wallet, C.tx, [{ multiplicity: '1' }, { multiplicity: '0..*', role: 'giaoDich' }]);
rel('cls.aggregation', C.user, C.vehicle, [{ multiplicity: '0..1', role: 'chuXe' }, { multiplicity: '0..*' }]);
rel('cls.composition', C.user, C.card, [{ multiplicity: '1', role: 'chuThe' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.cardHistory, [{ multiplicity: '0..1', role: 'chuThe' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.cardHistory, [{ multiplicity: '0..1', role: 'nguoiThaoTac' }, { multiplicity: '0..*' }]);
rel('cls.composition', C.vehicle, C.session, [{ multiplicity: '1' }, { multiplicity: '0..*' }]);
rel('cls.aggregation', C.pkg, C.session, [{ multiplicity: '0..1' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.session, [{ multiplicity: '0..1', role: 'nguoiGui' }, { multiplicity: '0..*' }]);
rel('cls.association', C.session, C.tx, [{ multiplicity: '0..1' }, { multiplicity: '0..1', role: 'giaoDichThanhToan', navigable: 'yes' }]);
rel('cls.composition', C.user, C.userPkg, [{ multiplicity: '1' }, { multiplicity: '0..*', role: 'goiDaMua' }]);
rel('cls.composition', C.pkg, C.userPkg, [{ multiplicity: '1' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.rep, [{ multiplicity: '1', role: 'nguoiViPham' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.rep, [{ multiplicity: '0..1', role: 'nguoiXuLy' }, { multiplicity: '0..*' }]);
rel('cls.aggregation', C.camera, C.rep, [{ multiplicity: '0..1' }, { multiplicity: '0..*' }]);
rel('cls.association', C.rep, C.complaint, [{ multiplicity: '1', role: 'suKienGoc' }, { multiplicity: '0..*' }]);
rel('cls.association', C.complaint, C.rep, [{ multiplicity: '0..1', role: 'khieuNai' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.complaint, [{ multiplicity: '1', role: 'nguoiGui' }, { multiplicity: '0..*' }]);
rel('cls.association', C.user, C.complaint, [{ multiplicity: '0..1', role: 'nguoiXuLy' }, { multiplicity: '0..*' }]);
rel('cls.association', C.gate, C.camera, [{ multiplicity: '0..1' }, { multiplicity: '0..1', role: 'cameraVao', navigable: 'yes' }]);
rel('cls.association', C.gate, C.camera, [{ multiplicity: '0..1' }, { multiplicity: '0..1', role: 'cameraRa', navigable: 'yes' }]);
rel('cls.composition', C.user, C.noti, [{ multiplicity: '1' }, { multiplicity: '0..*' }]);
rel('cls.composition', C.user, C.fcm, [{ multiplicity: '1' }, { multiplicity: '0..*' }]);
rel('cls.composition', C.user, C.trusted, [{ multiplicity: '1' }, { multiplicity: '0..*', role: 'thietBiTinCay' }]);
rel('cls.composition', C.user, C.otp, [{ multiplicity: '1' }, { multiplicity: '0..*' }]);
rel('cls.composition', C.user, C.shift, [{ multiplicity: '1', role: 'baoVe' }, { multiplicity: '0..*', role: 'caTruc' }]);

// ---- bố cục: mỗi cột một cụm nghiệp vụ ----
const COL_W = 300;
const GAP_X = 70;
const GAP_Y = 50;
const columns: string[][] = [
  [C.camera, C.gate, E.camera, C.param],
  [C.rep, C.complaint, E.repType, E.cmpStatus, E.cmpSource],
  [C.noti, C.fcm, E.notiType, E.platform, C.shift, E.shift],
  [C.user, E.role, E.status, E.gender],
  [C.trusted, C.otp, E.otp, C.card, C.cardHistory, E.cardAction],
  [C.wallet, C.tx, E.txType, E.txStatus, E.payMethod],
  [C.vehicle, C.session, E.checkin, E.checkoutPay],
  [C.pkg, C.userPkg, E.target, C.pricing],
];
const boxH = (b: Box) =>
  Math.round(12 + 17.5 + 15.5 + (6 + Math.max(1, b.rows) * 18 + 2) + (b.isEnum ? 0 : 6 + Math.max(1, b.ops) * 18 + 2));
columns.forEach((col, i) => {
  let y = 40;
  for (const id of col) {
    const b = boxes.find((x) => x.id === id)!;
    const h = boxH(b);
    const v = `v_${id}`;
    viewOf.set(id, v);
    clsViews.push({
      id: v,
      shape: b.isEnum ? 'cls.enum' : 'cls.class',
      modelId: id,
      x: 40 + i * (COL_W + GAP_X),
      y,
      w: COL_W,
      h,
      z: z++,
      parentId: null,
      props: { autoSize: true },
      style: {},
    });
    y += h + GAP_Y;
  }
});
if (boxes.some((b) => !viewOf.has(b.id))) throw new Error('Có class chưa được xếp vị trí');

const classDiagram: DiagramRecord = {
  id: 'dg_class_unipark',
  type: 'class',
  name: 'Class Diagram UniPark+',
  folderId: null,
  order: 0,
  createdAt: NOW,
  updatedAt: NOW,
  generatedFrom: null,
  canvas: { background: '#FFFFFF', grid: true },
  views: clsViews,
  connectors: clsConns,
  data: null,
};

// =====================================================================================================================
// 2. ERD — đọc decorator TypeORM
// =====================================================================================================================

interface RawCol {
  prop: string;
  tsType: string;
  deco: string;
}
interface RawEntity {
  cls: string;
  table: string;
  indexes: string[];
  cols: RawCol[];
}

const CONST: Record<string, string> = {
  WALLET_MONEY_COLUMN_PRECISION: '15',
  WALLET_MONEY_COLUMN_SCALE: '2',
  NOTIFICATION_TITLE_MAX_LENGTH: '200',
};

function readEntities(): RawEntity[] {
  const files = execSync(`find "${CORE}" -name "*.entity.ts"`, { encoding: 'utf8' }).trim().split('\n');
  return files.map((f) => {
    const src = readFileSync(f, 'utf8');
    const cls = /export class (\w+)/.exec(src)![1];
    const table = /@Entity\(\s*'([^']+)'/.exec(src)![1];
    const body = src.slice(src.indexOf(`export class ${cls}`));
    const cols: RawCol[] = [];
    const re = /((?:\s*@\w+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*)+)\s*(\w+)[!?]?:\s*([^;]+);/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) cols.push({ prop: m[2], tsType: m[3].trim(), deco: m[1].replace(/\s+/g, ' ').trim() });
    const indexes = [...src.matchAll(/@Index\(((?:[^()]|\([^()]*\))*)\)/g)].map((x) => x[1].replace(/\s+/g, ' '));
    return { cls, table, indexes, cols };
  });
}

// giá trị enum thật (để ghi chú cột varchar / tạo enum PostgreSQL)
const ENUMS: Record<string, string[]> = {
  UserRole: ['student', 'lecturer', 'security', 'admin'],
  UserStatus: ['active', 'locked'],
  Gender: ['male', 'female', 'other'],
  CameraType: ['entry_gate', 'exit_gate', 'surveillance', 'face'],
  CheckinStatus: ['checked_in', 'checked_out', 'awaiting_payment'],
  CheckoutPaymentMethod: ['ACTIVE_PACKAGE', 'WALLET_DEDUCTED', 'WALLET_DEBT', 'SEPAY_PENDING'],
  TransactionType: ['TOPUP', 'PARKING_FEE', 'PACKAGE_PURCHASE', 'REFUND'],
  TransactionStatus: ['PENDING', 'SUCCESS', 'FAILED'],
  PaymentMethod: ['wallet', 'cash', 'bank_transfer'],
  PackageTargetRole: ['all', 'student', 'lecturer'],
  ReputationEventType: [
    'VIOLATION_MINOR',
    'VIOLATION_MODERATE',
    'VIOLATION_SEVERE',
    'FRAUD_SUSPECTED',
    'CHECKIN_CLEAN',
    'COMPLAINT_ACCEPTED',
  ],
  ComplaintStatus: ['PENDING', 'ACCEPTED', 'REJECTED', 'ESCALATED'],
  ComplaintSource: ['USER', 'SYSTEM_REVIEW'],
  NotificationType: [
    'CHECKIN_SUCCESS',
    'CHECKOUT_SUCCESS',
    'VIOLATION_DETECTED',
    'VIOLATION_COMPLAINT_RESOLVED',
    'PAYMENT_TOPUP_SUCCESS',
    'PAYMENT_BALANCE_LOW',
    'PACKAGE_EXPIRING',
    'PACKAGE_EXPIRED',
    'PACKAGE_RENEWED',
    'NEW_DEVICE_LOGIN',
    'SYSTEM_ANNOUNCEMENT',
  ],
  DevicePlatform: ['ANDROID', 'IOS', 'WEB'],
  OtpPurpose: ['EMAIL_VERIFICATION', 'PASSWORD_RESET', 'NEW_DEVICE_LOGIN'],
  ShiftKind: ['REGULAR', 'EXTRA'],
  RfidCardAction: ['ASSIGN', 'REVOKE'],
  GuestVisitStatus: [],
};

/** Tham chiếu chỉ ở mức ứng dụng (không có ràng buộc FK trong DB). */
const LOGICAL: Record<string, string> = {
  'otp_codes.userId': 'users.id',
  'trusted_devices.userId': 'users.id',
  'transactions.user_id': 'users.id',
  'parking_sessions.user_id': 'users.id',
  'parking_sessions.payment_transaction_id': 'transactions.id',
  'parking_sessions.card_uid': 'rfid_cards.card_uid',
  'rfid_card_history.card_uid': 'rfid_cards.card_uid',
  'camera_configs.gate_id': 'gates (mã cổng)',
  'guard_shifts.created_by': 'users.id',
  'system_parameters.created_by': 'users.id',
  'system_parameters.updated_by': 'users.id',
  'system_parameters.deleted_by': 'users.id',
  'system_settings.updated_by': 'users.id',
  'system_logs.userId': 'users.id',
};

const opt = (deco: string, key: string) => {
  const m = new RegExp(`${key}:\\s*('([^']*)'|"([^"]*)"|[\\w.]+(?:\\.[\\w]+)?)`).exec(deco);
  if (!m) return undefined;
  return m[2] ?? m[3] ?? m[1];
};

const raw = readEntities();
const tableOfClass = new Map(raw.map((r) => [r.cls, r.table]));
const entities: ErdEntity[] = [];
const rels: ErdRelationship[] = [];
const colId = (t: string, c: string) => `col_${t}_${c}`;
const entId = (t: string) => `m_tbl_${t}`;

for (const r of raw) {
  const columns: ErdColumn[] = [];
  for (const c of r.cols) {
    const d = c.deco;
    const isPkGen = d.includes('@PrimaryGeneratedColumn');
    const isPk = isPkGen || d.includes('@PrimaryColumn');
    const isCol = isPk || /@(Column|CreateDateColumn|UpdateDateColumn)\(/.test(d);
    if (!isCol) continue;
    const name = opt(d, 'name') ?? c.prop;
    const firstArg = /@Column\(\s*'(\w+)'/.exec(d)?.[1];
    let type = opt(d, 'type') ?? firstArg;
    if (isPkGen) type = d.includes("('uuid')") ? 'uuid' : 'integer';
    if (!type) {
      if (/CreateDateColumn|UpdateDateColumn/.test(d)) type = 'timestamp';
      else if (c.tsType.startsWith('number')) type = 'integer';
      else if (c.tsType.startsWith('boolean')) type = 'boolean';
      else if (c.tsType.startsWith('Date')) type = 'timestamp';
      else type = 'varchar';
    }
    type = type === 'int' ? 'integer' : type === 'timestamptz' ? 'timestamp with time zone' : type === 'float' ? 'double precision' : type;
    const num = (k: string) => {
      const v = opt(d, k);
      if (v === undefined) return undefined;
      return Number(CONST[v] ?? v);
    };
    const enumType = c.tsType.split('|')[0].trim();
    const enumVals = ENUMS[enumType];
    const isPgEnum = opt(d, 'type') === 'enum';
    let def = opt(d, 'default');
    if (def !== undefined) {
      const ev = /^(\w+)\.(\w+)$/.exec(def);
      if (ev && ENUMS[ev[1]]) {
        const keys = Object.keys(
          Object.fromEntries(ENUMS[ev[1]].map((v) => [v.toUpperCase(), v])),
        );
        const hit = ENUMS[ev[1]].find((v) => v.toUpperCase() === ev[2]) ?? keys[0];
        def = `'${hit}'`;
      } else if (/^'/.test(opt(d, 'default') ?? '') || /now\(\)/.test(def)) def = def === 'now()' ? 'now()' : `'${def}'`;
    }
    if (/CreateDateColumn|UpdateDateColumn/.test(d)) def = 'now()';
    const comments: string[] = [];
    if (enumVals?.length && !isPgEnum) comments.push(`Giá trị: ${enumVals.join(', ')}`);
    const logical = LOGICAL[`${r.table}.${name}`];
    if (logical) comments.push(`Tham chiếu ${logical} (không có ràng buộc FK)`);
    if (r.table === 'parking_sessions' && name === 'package_id')
      comments.push('Lưu ý: kiểu uuid trong entity, còn service_packages.id là integer');
    const col: ErdColumn = {
      id: colId(r.table, name),
      name,
      type: isPgEnum ? opt(d, 'enumName') ?? `${r.table}_${name}` : type,
      pk: isPk,
      nullable: !isPk && /nullable:\s*true/.test(d),
      unique: !isPk && /unique:\s*true/.test(d),
      autoIncrement: isPkGen && type === 'integer',
    };
    const len = num('length');
    if (len !== undefined) col.length = len;
    const p = num('precision');
    if (p !== undefined) col.precision = p;
    const s = num('scale');
    if (s !== undefined) col.scale = s;
    if (def !== undefined && !isPk) col.default = def;
    if (isPkGen && type === 'uuid') col.default = 'gen_random_uuid()';
    if (isPgEnum && enumVals?.length) col.enumValues = enumVals;
    if (/array:\s*true/.test(d)) col.type = `${col.type}[]`;
    if (comments.length) col.comment = comments.join('. ');
    columns.push(col);
  }
  // index (theo @Index)
  const indexes = r.indexes.map((ix, i) => {
    const nameM = /^'([^']+)'/.exec(ix.trim());
    const cols = [...(/\[([^\]]*)\]/.exec(ix)?.[1].matchAll(/'(\w+)'/g) ?? [])].map((x) => x[1]);
    const ids = cols.map((prop) => {
      const rc = r.cols.find((c) => c.prop === prop)!;
      return colId(r.table, opt(rc.deco, 'name') ?? prop);
    });
    return {
      id: `ix_${r.table}_${i + 1}`,
      name: nameM?.[1] ?? `IDX_${r.table}_${cols.join('_')}`,
      columns: ids,
      unique: /unique:\s*true/.test(ix),
    };
  });
  entities.push({
    id: entId(r.table),
    name: r.table,
    logicalName: r.cls.replace(/Entity$/, ''),
    schema: 'public',
    comment: '',
    columns,
    indexes,
    uniqueConstraints: [],
    checks: [],
  });
}

// khoá ngoại thật: @ManyToOne / @OneToOne có @JoinColumn
for (const r of raw) {
  const child = entities.find((e) => e.name === r.table)!;
  for (const c of r.cols) {
    const m = /@(ManyToOne|OneToOne)\(\s*\(\)\s*=>\s*(\w+)/.exec(c.deco);
    const join = /@JoinColumn\(\{\s*name:\s*'([^']+)'/.exec(c.deco)?.[1];
    if (!m || !join) continue;
    const parentTable = tableOfClass.get(m[2])!;
    const parent = entities.find((e) => e.name === parentTable)!;
    const pk = parent.columns.find((x) => x.pk)!;
    const fkCol = child.columns.find((x) => x.name === join)!;
    const id = `m_rel_${r.table}_${join}`;
    const onDelete = (opt(c.deco, 'onDelete') ?? 'NO ACTION') as FkAction;
    rels.push({
      id,
      name: `fk_${r.table}_${join}`,
      kind: m[1] === 'OneToOne' ? 'rel11' : 'rel1n',
      identifying: false,
      parent: { entityId: parent.id, cardinality: fkCol.nullable ? 'zeroOrOne' : 'one' },
      child: { entityId: child.id, cardinality: m[1] === 'OneToOne' ? 'zeroOrOne' : 'zeroOrMany' },
      fkColumns: [{ childColumnId: fkCol.id, parentColumnId: pk.id }],
      onDelete,
      onUpdate: 'NO ACTION',
    });
    fkCol.fk = { relationshipId: id, refEntityId: parent.id, refColumnId: pk.id };
  }
}

// bố cục ERD theo cụm
const ERD_COLS: string[][] = [
  ['system_parameters', 'system_settings', 'system_logs', 'incidents', 'guest_visits'],
  ['camera_configs', 'gates', 'guard_shifts'],
  ['reputation_events', 'reputation_complaints'],
  ['users', 'otp_codes', 'trusted_devices'],
  ['notifications', 'user_fcm_tokens', 'rfid_cards', 'rfid_card_history'],
  ['wallets', 'transactions'],
  ['vehicles', 'parking_sessions'],
  ['service_packages', 'user_packages', 'pricing_rules'],
];
const erdViews: View[] = [];
const erdView = new Map<string, string>();
const entW = (e: ErdEntity) =>
  Math.max(260, ...e.columns.map((c) => Math.round((c.name.length + c.type.length + 6) * 7.2) + 60));
const entH = (e: ErdEntity) => 44 + e.columns.length * 22 + 10;
let ex = 40;
ERD_COLS.forEach((col) => {
  let y = 40;
  const w = Math.max(...col.map((t) => entW(entities.find((e) => e.name === t)!)));
  for (const t of col) {
    const e = entities.find((x) => x.name === t);
    if (!e) throw new Error(`Thiếu bảng ${t}`);
    const v = `v_${e.id}`;
    erdView.set(e.id, v);
    erdViews.push({ id: v, shape: 'erd.entity', modelId: e.id, x: ex, y, w, h: entH(e), z: z++, parentId: null, props: { autoSize: true }, style: {} });
    y += entH(e) + 60;
  }
  ex += w + 90;
});
const missing = entities.filter((e) => !erdView.has(e.id)).map((e) => e.name);
if (missing.length) throw new Error('Bảng chưa xếp: ' + missing.join(', '));

const erdConns: Connector[] = rels.map((r, i) => ({
  id: `c_erd_${i + 1}`,
  kind: `erd.${r.kind}`,
  modelId: r.id,
  source: { viewId: erdView.get(r.parent.entityId)! },
  target: { viewId: erdView.get(r.child.entityId)! },
  routing: 'smart',
  waypoints: [],
  labels: [],
  props: {},
  style: {},
  z: 900 + i,
}));
const erdModel: ModelElement[] = [...entities.map(entityElement), ...rels.map(relationshipElement)];
const erdDiagram: DiagramRecord = {
  id: 'dg_erd_unipark',
  type: 'erd',
  name: 'ERD UniPark+ (PostgreSQL)',
  folderId: null,
  order: 1,
  createdAt: NOW,
  updatedAt: NOW,
  generatedFrom: null,
  canvas: { background: '#FFFFFF', grid: true, dialect: 'postgresql' },
  views: erdViews,
  connectors: erdConns,
  data: null,
};

// =====================================================================================================================
const write = (name: string, d: DiagramRecord, model: ModelElement[]) => {
  const text = stringifyFile(toDiagramFile(d, referencedModel(d, model), NOW));
  parseImport(text);
  writeFileSync(join(OUT, name), text, 'utf8');
};
write('05-class-diagram.umlab.json', classDiagram, clsModel);
write('06-erd-database.umlab.json', erdDiagram, erdModel);
console.log(
  `Class: ${boxes.filter((b) => !b.isEnum).length} class + ${boxes.filter((b) => b.isEnum).length} enum, ${clsConns.length} quan hệ`,
);
console.log(`ERD: ${entities.length} bảng, ${entities.reduce((s, e) => s + e.columns.length, 0)} cột, ${rels.length} khoá ngoại`);
console.log(rels.map((r) => r.name).join(', '));
