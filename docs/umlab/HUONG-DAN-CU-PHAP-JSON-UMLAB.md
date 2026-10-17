# Hướng dẫn cú pháp JSON để vẽ sơ đồ trong UMLab

Tài liệu cho cả nhóm: viết (hoặc nhờ AI sinh) tệp JSON rồi **Nhập JSON** vào UMLab thay vì kéo thả từng hình.
Mọi ví dụ dưới đây lấy từ tệp thật đã import được (thư mục `diagrams/umlab/`).

---

## 0. Import vào UMLab

| Tệp | Cách nhập |
| --- | --- |
| `"kind": "project"` (nhiều sơ đồ) | Trang chủ → **Nhập project** → tạo project mới, tự sinh lại id, **giữ mọi liên kết** |
| `"kind": "diagram"` (một sơ đồ) | Mở project → chọn thư mục → **Nhập JSON** → tạo sơ đồ mới trong thư mục đó |
| Nhập vào đúng sơ đồ đang mở | Trong editor → **Nhập JSON** → chọn **Thay thế** hoặc **Gộp thêm** |

- Khi phần tử mô hình (actor, use case, class…) trùng id với phần tử đã có, app hỏi **Dùng lại** (nối vào phần tử cũ)
  hay **Tạo bản sao**. Muốn các sơ đồ dùng chung actor/use case → chọn **Dùng lại**.
- Tệp tối đa 10 MB. Sai cấu trúc → app báo tối đa 5 lỗi kèm đường dẫn, ví dụ `views[3].w: phải là số`.

---

## 1. Khung chung

### 1.1 Tệp một sơ đồ

```jsonc
{
  "format": "umlab",            // bắt buộc
  "schemaVersion": 1,
  "kind": "diagram",
  "exportedAt": "2026-10-17T00:00:00.000Z",
  "diagram": {
    "id": "dg_login_seq",
    "type": "sequence",         // usecase | usecase-spec | activity | sequence | class | erd | architecture | gantt
    "name": "Sequence - UC02 Đăng nhập",
    "canvas": { "background": "#FFFFFF", "grid": true },
    "views": [],                // các hình trên canvas
    "connectors": [],           // các đường nối
    "data": null                // chỉ dùng cho usecase-spec và gantt
  },
  "model": []                   // phần tử mô hình mà views/connectors tham chiếu
}
```

### 1.2 Tệp cả project

```jsonc
{
  "format": "umlab", "schemaVersion": 1, "kind": "project", "exportedAt": "…",
  "project": { "id": "p_1", "name": "UniPark+", "description": "", "color": "#2E62E6", "icon": "car" },
  "folders": [{ "id": "f_1", "parentId": null, "name": "01. Use Case", "order": 0 }],
  "diagrams": [
    { "id": "dg_1", "folderId": "f_1", "type": "usecase", "name": "…", "order": 0,
      "canvas": { "background": "#FFFFFF", "grid": true }, "views": [], "connectors": [], "data": null }
  ],
  "model": []                   // toàn bộ phần tử mô hình của project
}
```

### 1.3 View (một hình)

```jsonc
{
  "id": "v_uc_dangnhap",        // duy nhất trong sơ đồ
  "shape": "uc.usecase",        // loại hình (bảng ở từng mục bên dưới)
  "modelId": "m_uc_dangnhap",   // phần tử mô hình; null với hình không mang ngữ nghĩa
  "x": 720, "y": 760, "w": 220, "h": 80,   // toạ độ góc trên trái (px)
  "z": 3,                       // thứ tự vẽ: lớn hơn vẽ đè lên
  "parentId": "v_uc_system",    // hình chứa nó (System, swimlane, package…); null nếu không có
  "props": {},                  // thuộc tính riêng của hình
  "style": {}                   // tuỳ chọn: { "fill", "stroke", "strokeWidth", "fontSize", "dash", "radius" }
}
```

### 1.4 Connector (một đường nối)

```jsonc
{
  "id": "c_1",
  "kind": "uc.include",
  "modelId": null,
  "source": { "viewId": "v_uc_checkin" },          // có thể thêm "side": "right", "t": 0.5
  "target": { "viewId": "v_uc_dangnhap" },
  "routing": "smart",           // smart (né khối) | orthogonal | straight | curved | manual
  "waypoints": [],              // điểm gấp khi routing = manual
  "labels": [],
  "props": {},
  "style": {}
}
```

### 1.5 ModelElement (phần tử mô hình)

```jsonc
{ "id": "m_act_sinhvien", "kind": "uml.actor", "name": "Sinh viên / Giảng viên", "data": { /* theo kind */ } }
```

### 1.6 Luật đặt id (quan trọng)

- Mọi id là chuỗi, **duy nhất**, nên có tiền tố: `m_` (model), `v_` (view), `c_` (connector), `dg_` (sơ đồ), `f_` (thư mục).
- Khi import, UMLab **thay mọi chuỗi trùng id cũ** trong toàn tệp bằng id mới. Vì vậy đừng đặt id trùng với chữ
  thường gặp (`"name"`, `"1"`, `"user"`), hãy đặt kiểu `m_uc_dangnhap`.
- Kích thước `w`/`h` chỉ cần gần đúng: hình có `"autoSize": true` trong `props` tự giãn theo nội dung.

---

## 2. Use Case Diagram (`"type": "usecase"`)

| Shape | Model kind | `data` của model | `props` của view |
| --- | --- | --- | --- |
| `uc.system` | `uml.subject` | `{}` | `{}`. Là khung chứa: use case đặt `parentId` = id view System |
| `uc.usecase` | `uml.usecase` | `code` ("UC01"), `description`, `rank` (`high`/`medium`/`low`), `status` (`proposed`/`approved`/`done`), `isBusiness`, `extensionPoints: [{id,name}]`, `specDiagramId` (id sơ đồ đặc tả hoặc `null`) | `showCode`, `showExtensionPoints` |
| `uc.actor` | `uml.actor` | `type` (`user` = tác nhân chính / `system` / `device` = tác nhân phụ), `isBusiness`, `description` | `display`: `stick` (hình người) / `rect` / `icon` |
| `uc.collaboration` | `uml.collaboration` | `description` | |

| Connector | Ý nghĩa | Hướng `source → target` | `props` |
| --- | --- | --- | --- |
| `uc.association` | Actor ↔ use case | actor → use case | `{}` |
| `uc.include` | `«include»` | use case gốc → use case được include | `{}` |
| `uc.extend` | `«extend»` | use case **mở rộng** → use case **gốc** | `condition`, `extensionPoint` (id), `showNote` |
| `uc.generalization` | Kế thừa | con → cha | `{}` |
| `uc.dependency` / `uc.realization` | Phụ thuộc / hiện thực | | |

Kích thước gợi ý: use case 180×58, actor 46×96, System bao trùm toàn bộ use case.

```jsonc
"views": [
  { "id": "v_sys", "shape": "uc.system", "modelId": "m_sys", "x": 200, "y": 20, "w": 900, "h": 600, "z": -1, "parentId": null, "props": {}, "style": {} },
  { "id": "v_sv", "shape": "uc.actor", "modelId": "m_sv", "x": 40, "y": 200, "w": 46, "h": 96, "z": 1, "parentId": null, "props": { "display": "stick" }, "style": {} },
  { "id": "v_login", "shape": "uc.usecase", "modelId": "m_login", "x": 400, "y": 200, "w": 180, "h": 58, "z": 2, "parentId": "v_sys", "props": { "showCode": false }, "style": {} }
],
"connectors": [
  { "id": "c_1", "kind": "uc.association", "modelId": null, "source": { "viewId": "v_sv" }, "target": { "viewId": "v_login" }, "routing": "smart", "waypoints": [], "labels": [], "props": {}, "style": {} }
],
"model": [
  { "id": "m_sys", "kind": "uml.subject", "name": "UniPark_Plus System", "data": {} },
  { "id": "m_sv", "kind": "uml.actor", "name": "Sinh viên", "data": { "type": "user", "isBusiness": false, "description": "" } },
  { "id": "m_login", "kind": "uml.usecase", "name": "Đăng nhập", "data": { "code": "UC02", "description": "", "rank": "high", "status": "approved", "isBusiness": false, "extensionPoints": [], "specDiagramId": null } }
]
```

---

## 3. Đặc tả Use Case (`"type": "usecase-spec"`)

Không có canvas: `views` và `connectors` để `[]`, nội dung nằm trong `diagram.data`. `model` phải chứa use case và các
actor được nhắc tới (hoặc chúng đã có sẵn trong project và chọn **Dùng lại**).

```jsonc
"data": {
  "useCaseId": "m_login",                // id use case
  "version": 1,
  "primaryActors": ["m_sv"],             // id actor
  "secondaryActors": [],
  "description": "…",
  "priority": "Cao",                     // Cao | Trung bình | Thấp
  "trigger": "…",
  "preconditions": ["…"],
  "postconditions": { "success": ["…"], "failure": ["…"] },
  "mainFlow": [
    { "id": "st1", "no": 1, "performer": { "kind": "actor", "actorId": "m_sv" }, "text": "Nhập email, mật khẩu." },
    { "id": "st2", "no": 2, "performer": { "kind": "system" }, "text": "Kiểm tra dữ liệu nhập." }
  ],
  "alternativeFlows": [                  // A1, A2…
    { "id": "fa1", "code": "A1", "name": "Sai mật khẩu", "branchAt": 2, "condition": "Mật khẩu không khớp",
      "steps": [ { "id": "sa1", "no": 1, "performer": { "kind": "system" }, "text": "Báo lỗi." } ],
      "end": { "kind": "returnTo", "stepNo": 1 } }           // returnTo | endSuccess | endFailure
  ],
  "exceptionFlows": [],                  // E1, E2… cùng cấu trúc
  "businessRules": [{ "code": "BR01", "text": "…" }],
  "nonFunctional": [{ "code": "NFR01", "text": "…" }],
  "includes": [], "extends": [],         // id use case (app tự điền lại từ Use Case Diagram)
  "frequency": "…", "notes": "…",
  "screens": [{ "id": "sc1", "name": "Màn hình đăng nhập" }],   // gợi ý lifeline Boundary
  "entities": [{ "id": "en1", "name": "User" }]                // gợi ý lifeline Entity
}
```

Tuỳ chọn trên mỗi bước:

- `"includeUseCaseId": "m_xxx"`: bước "thực hiện use case khác". Khi sinh sơ đồ: Call Behavior trong activity, `ref`
  trong sequence.
- `"loop": { "until": "…" }`: bước lặp.
- `"interaction": { "target": "ui|controller|entity|external", "targetName": "User", "message": "findByEmail(email)", "kind": "sync|async|create|destroy", "returns": "user" }`:
  gợi ý cho nút **Sinh Sequence Diagram**.

Số bước `no` tự đánh lại khi import. Để liên kết use case với đặc tả: đặt `specDiagramId` của use case = id sơ đồ đặc
tả (chỉ giữ được khi nhập **project**).

---

## 4. Activity Diagram (`"type": "activity"`)

| Shape | Ký hiệu | Model / `props` | Kích thước gợi ý |
| --- | --- | --- | --- |
| `act.swimlaneV` | Swimlane dọc | không model; `props: { "header": 34, "lanes": [{ "id": "l_sv", "name": "Sinh viên", "size": 260, "represents": "m_sv" }] }` (`size` = bề rộng làn) | bao toàn bộ |
| `act.swimlaneH` | Swimlane ngang | như trên, `size` = chiều cao làn | |
| `act.initial` | Điểm bắt đầu (chấm đen) | không model | 26×26 |
| `act.final` | Activity Final (kết thúc) | không model | 28×28 |
| `act.flowFinal` | Flow Final (⊗, kết thúc nhánh) | không model | 28×28 |
| `act.action` | Hành động | model `uml.action`, `data: {}` | ~200×54 |
| `act.callBehavior` | Gọi activity / use case khác | model `uml.action`, `data: { "behavior": "", "useCaseId": "m_xxx" }` | |
| `act.decision` / `act.merge` | Thoi rẽ nhánh / gộp | không model | 36×36 |
| `act.fork` / `act.join` | Thanh song song | không model | |
| `act.object`, `act.dataStore`, `act.sendSignal`, `act.acceptEvent`, `act.acceptTime` | Object node, kho dữ liệu, tín hiệu | | |

- Mọi node trong swimlane: `parentId` = id view swimlane, `props: { "laneId": "l_sv", "autoSize": true }`. Node phải
  nằm trong khoảng x của làn đó.
- Đường nối: `act.controlFlow` (hoặc `act.objectFlow`), `routing: "orthogonal"`,
  `props: { "name": "", "guard": "thẻ hợp lệ", "weight": "" }`. Guard **không** gõ ngoặc vuông, app tự thêm `[ ]`.
- Quy tắc đúng chuẩn: có đúng 1 Initial; mỗi nhánh kết thúc ở Activity Final hoặc Flow Final; Decision có guard trên
  mọi nhánh ra; các nhánh quay lại đi qua Merge.

```jsonc
{ "id": "v_a1", "shape": "act.action", "modelId": "m_a1", "x": 68, "y": 172, "w": 200, "h": 54, "z": 2,
  "parentId": "v_swim", "props": { "laneId": "l_sv", "autoSize": true }, "style": {} }
{ "id": "c_5", "kind": "act.controlFlow", "modelId": null, "source": { "viewId": "v_d1" }, "target": { "viewId": "v_a2" },
  "routing": "orthogonal", "waypoints": [], "labels": [], "props": { "name": "", "guard": "hợp lệ", "weight": "" }, "style": {} }
```

---

## 5. Sequence Diagram (`"type": "sequence"`)

### Lifeline

| Shape | Ký hiệu | Model |
| --- | --- | --- |
| `seq.actor` | Actor (hình người) | `uml.actor` (dùng lại actor của Use Case) |
| `seq.boundary` | Boundary (giao diện) | `uml.lifeline`, `data: { "baseClassifier": "", "stereotype": "boundary" }` |
| `seq.control` | Control (xử lý) | `uml.lifeline`, `stereotype: "control"` |
| `seq.entity` | Entity (dữ liệu) | `uml.lifeline`, `stereotype: "entity"` (`baseClassifier` = id class nếu có) |
| `seq.lifeline` | Lifeline thường (hệ thống ngoài: Email, AI…) | `uml.lifeline`, `stereotype: ""` |

- View lifeline: `y` = mép trên đầu (thường 40), `h` = **chạy tới đáy sơ đồ**, `w` ≈ độ rộng tên + 16. Lifeline cách
  nhau ≥ 160px.
- Thứ tự trái → phải: Actor → Boundary → Control → Entity → hệ thống ngoài.

### Message (connector)

`source` và `target` có thêm `"y"`: toạ độ dọc của message trên lifeline, tăng dần theo thời gian (mỗi message cách
nhau ~36px; self message ~66px). Tên message đặt ở `props.name`.

| kind | Ký hiệu |
| --- | --- |
| `seq.sync` | Gọi đồng bộ: nét liền, mũi tên đặc |
| `seq.async` | Bất đồng bộ: nét liền, mũi tên mở |
| `seq.reply` | Trả về: nét đứt, mũi tên mở |
| `seq.self` | Tự gọi (`source.viewId` = `target.viewId`) |
| `seq.create` | Tạo đối tượng: đầu lifeline đích hạ xuống ngang message |
| `seq.destroy` | Huỷ (dấu ✕ cuối lifeline) |
| `seq.found` / `seq.lost` | Message từ / tới ngoài sơ đồ (`viewId: null` ở một đầu) |

```jsonc
{ "id": "c_1", "kind": "seq.sync", "modelId": null,
  "source": { "viewId": "v_actor", "y": 140 }, "target": { "viewId": "v_boundary", "y": 140 },
  "routing": "straight", "waypoints": [], "labels": [], "props": { "name": "nhapThongTin(email, matKhau)" }, "style": {} }
```

Đánh số 1, 1.1, 1.1.2… và activation bar **tự tính**. Tắt đánh số bằng `canvas.numbering: false`.

### Fragment, ref

```jsonc
{ "id": "v_f1", "shape": "seq.fragment", "modelId": null, "x": 46, "y": 750, "w": 1650, "h": 996, "z": 0, "parentId": null,
  "props": { "operator": "alt",   // alt | opt | loop | break | par | critical | neg | assert | strict | seq | ignore | consider
             "operands": [ { "guard": "thiết bị đã tin cậy", "y": 0 },     // y: vạch ngăn tính từ mép trên khung
                           { "guard": "thiết bị mới", "y": 158 } ],
             "min": "", "max": "" },                  // min/max cho loop
  "style": {} }

{ "id": "v_r1", "shape": "seq.ref", "modelId": null, "x": 40, "y": 900, "w": 400, "h": 40, "z": 0, "parentId": null,
  "props": { "name": "Đăng ký / Chỉnh sửa phương tiện", "refDiagramId": "", "arguments": "", "returnValue": "" }, "style": {} }
```

Fragment phủ ngang các lifeline liên quan và dọc theo các message bên trong; fragment ngoài nên có `z` nhỏ hơn (vẽ dưới).
Dùng `break` cho nhánh lỗi kết thúc kịch bản, `alt` cho rẽ nhánh có `else`, `opt` cho phần tuỳ chọn.

---

## 6. Class Diagram (`"type": "class"`)

| Shape | Model kind | Ghi chú |
| --- | --- | --- |
| `cls.class` | `uml.class` | `props: { "autoSize": true }` |
| `cls.enum` | `uml.enumeration` | giá trị nằm ở `data.literals` |
| `cls.interface`, `cls.datatype`, `cls.primitive`, `cls.signal` | tương ứng | |

`data` của class / enum:

```jsonc
{
  "stereotypes": ["entity"], "visibility": "+", "isAbstract": false, "isLeaf": false, "isActive": false,
  "templateParams": [], "documentation": "",
  "attributes": [
    { "id": "a1", "name": "soDu", "type": "Decimal", "visibility": "-", "multiplicity": "", "default": "0",
      "isStatic": false, "isDerived": false, "isReadOnly": false, "constraints": [], "stereotypes": [] }
  ],
  "operations": [
    { "id": "o1", "name": "napTien", "visibility": "+", "params": [{ "name": "soTien", "type": "Decimal", "direction": "in" }],
      "returnType": "Transaction", "isStatic": false, "isAbstract": false, "isQuery": false, "stereotypes": [] }
  ],
  "literals": [{ "id": "l1", "name": "STUDENT" }]      // chỉ dùng cho enumeration
}
```

- `visibility`: `+` public, `-` private, `#` protected, `~` package. `multiplicity`: `""`, `"0..1"`, `"0..*"`, `"1..*"`.
  `constraints`: ví dụ `["id"]`, `["unique"]`.
- Trong app có thể gõ nhanh một dòng: `- email : String [0..1] = "" {unique}` hoặc
  `+ napTien(soTien : Decimal) : Transaction`.

### Quan hệ

| Connector kind | Ký hiệu | Model |
| --- | --- | --- |
| `cls.association` | Liên kết | `uml.association` |
| `cls.aggregation` | Kết tập (◇ ở phía tổng thể) | `uml.association`, end đầu `aggregation: "shared"` |
| `cls.composition` | Hợp thành (◆ ở phía tổng thể) | `uml.association`, end đầu `aggregation: "composite"` |
| `cls.generalization` | Kế thừa (△ ở cha), `source` = con | `modelId: null` |
| `cls.realization` | Hiện thực interface | `modelId: null` |
| `cls.dependency`, `cls.usage`, `cls.abstraction` | Phụ thuộc (nét đứt) | |

```jsonc
// User ◆—1———1— Wallet   (source = view của User = phía tổng thể)
{ "id": "m_assoc_1", "kind": "uml.association", "name": "", "data": { "showDirection": false, "ends": [
  { "classId": "m_cls_User", "role": "", "multiplicity": "1", "navigable": "unspecified", "aggregation": "composite", "visibility": "", "isOrdered": false, "isUnique": false },
  { "classId": "m_cls_Wallet", "role": "vi", "multiplicity": "1", "navigable": "unspecified", "aggregation": "none", "visibility": "", "isOrdered": false, "isUnique": false }
] } }
```

`ends[0]` ứng với `source`, `ends[1]` ứng với `target`. `navigable`: `yes` / `no` / `unspecified`.

---

## 7. Sơ đồ cơ sở dữ liệu ERD (`"type": "erd"`)

`canvas` thêm `"dialect": "postgresql"` (hoặc `mysql`, `sqlserver`), dùng khi xuất DDL.

| Shape | Model kind |
| --- | --- |
| `erd.entity` (bảng) | `erd.entity` |
| `erd.view`, `erd.sequence`, `erd.procedures`, `erd.triggers`, `erd.resultset` | tương ứng |

Model bảng:

```jsonc
{ "id": "m_tbl_wallets", "kind": "erd.entity", "name": "wallets", "data": {
  "logicalName": "Wallet", "schema": "public", "comment": "",
  "columns": [
    { "id": "col_wallets_id", "name": "id", "type": "integer", "pk": true, "nullable": false, "unique": false, "autoIncrement": true },
    { "id": "col_wallets_user_id", "name": "user_id", "type": "integer", "pk": false, "nullable": false, "unique": true, "autoIncrement": false,
      "fk": { "relationshipId": "m_rel_wallets_user_id", "refEntityId": "m_tbl_users", "refColumnId": "col_users_id" } },
    { "id": "col_wallets_balance", "name": "balance", "type": "decimal", "precision": 15, "scale": 2, "pk": false, "nullable": false,
      "unique": false, "autoIncrement": false, "default": "'0.00'" }
  ],
  "indexes": [{ "id": "ix1", "name": "IDX_x", "columns": ["col_…"], "unique": false }],
  "uniqueConstraints": [], "checks": []
} }
```

- Tuỳ chọn trên cột: `length`, `precision`, `scale`, `default` (biểu thức SQL, chuỗi phải có nháy đơn: `"'active'"`),
  `comment`, `enumValues: ["A","B"]` (enum thật của PostgreSQL → `CREATE TYPE`).
- Kiểu dữ liệu PostgreSQL thường dùng: `integer`, `bigint`, `uuid`, `varchar`, `text`, `boolean`, `date`, `timestamp`,
  `timestamp with time zone`, `decimal`, `real`, `double precision`, `jsonb`; mảng: thêm `[]` (`real[]`).

Quan hệ (khoá ngoại):

```jsonc
{ "id": "m_rel_wallets_user_id", "kind": "erd.relationship", "name": "fk_wallets_user_id", "data": {
  "kind": "rel11",                                   // rel11 (1-1) | rel1n (1-n) | relnn (n-n)
  "identifying": false,                              // true: nét liền, khoá ngoại nằm trong khoá chính của bảng con
  "parent": { "entityId": "m_tbl_users", "cardinality": "one" },        // one | zeroOrOne
  "child":  { "entityId": "m_tbl_wallets", "cardinality": "zeroOrOne" }, // one | zeroOrOne | oneOrMany | zeroOrMany
  "fkColumns": [{ "childColumnId": "col_wallets_user_id", "parentColumnId": "col_users_id" }],
  "onDelete": "CASCADE", "onUpdate": "NO ACTION"     // NO ACTION | RESTRICT | CASCADE | SET NULL | SET DEFAULT
} }
```

Connector: `"kind": "erd.rel11" | "erd.rel1n" | "erd.relnn"`, `modelId` = id quan hệ, `source` = bảng **cha**,
`target` = bảng **con**. Cột FK ở bảng con phải có `fk` trỏ đúng quan hệ.

---

## 8. Sơ đồ kiến trúc (`"type": "architecture"`)

| Shape | Mô tả | `props` chính |
| --- | --- | --- |
| `arch.group` | Khung nhóm (container) | `title`, `titleSize`, `titleWeight` |
| `arch.card` | Thẻ thành phần | `title`, `subtitle`, `icons: [{ "k": "lucide:server", "c": "#3B5F94" }]`, `layout` (`left`/`top`), `iconSize`, `textAlign`, `shadow` |
| `arch.icon` | Icon rời | `icon` (ví dụ `"lucide:database"`), `color` |
| `common.textbox` | Chữ | |

Đường nối `arch.link`: `props: { "dash": false, "arrowStart": false, "arrowEnd": true, "radius": 8 }`, nhãn trong
`labels: [{ "role": "name", "text": "MQTT", "pos": 0.5 }]`. Hình nằm trong group đặt `parentId` = id group.

---

## 9. Gantt (`"type": "gantt"`)

Không có canvas; nội dung nằm trong `data`:

```jsonc
"data": {
  "title": "Tiến độ theo sprint", "reportDate": "2026-10-17", "scale": "week", "weekends": true, "board": "sprint",
  "columns": { "code": true, "name": true, "start": true, "end": true, "days": true, "owner": true, "status": true, "progress": true },
  "tasks": [
    { "id": "t1", "type": "task", "code": "S1", "name": "Phân tích yêu cầu", "start": "2026-09-01", "end": "2026-09-14",
      "goal": "", "deliverables": "", "owner": "Hiệp", "jira": "", "progress": 100, "status": "auto", "icon": "",
      "items": [{ "t": "Use case tổng quát", "done": true }] }
  ]
}
```

`status`: `auto` | `done` | `progress` | `risk` | `late` | `todo` | `paused`. `type: "milestone"` cho mốc (start = end).

---

## 10. Hình dùng chung (mọi sơ đồ canvas)

`common.note` (ghi chú), `common.anchor` (nối note với hình), `common.constraint`, `common.group`, `common.package`,
`common.textbox`, `common.rectangle`, `common.oval`, `common.polygon`, `common.line`, `common.image`, `common.callout`,
`common.userStory`, `common.diagramInfo`.

---

## 11. Nhờ AI sinh JSON

Gửi cho AI (ChatGPT / Claude…) tài liệu này kèm một tệp mẫu trong `diagrams/umlab/` cùng loại, rồi yêu cầu:

> Theo đúng định dạng UMLab trong tài liệu và tệp mẫu, sinh tệp `kind: diagram` loại `sequence` cho chức năng
> "Check-out bãi xe": lifeline Actor → Boundary → Control → Entity, message đặt tên theo hàm, nhánh lỗi dùng
> `break`. Id có tiền tố `m_`/`v_`/`c_`, không trùng nhau. Chỉ trả về JSON.

Sau đó nhập vào UMLab. Nếu báo lỗi, gửi lại nguyên văn lỗi cho AI để sửa.

**Kiểm tra nhanh trước khi nhập:**

- [ ] Có `"format": "umlab"`, `"kind"`, `"diagram.type"` đúng loại.
- [ ] Mọi `modelId`, `viewId`, `parentId`, `classId`, `entityId`, `actorId` đều trỏ tới id **có thật** trong tệp (hoặc
      trong project khi chọn **Dùng lại**).
- [ ] Activity có Initial và Final; Sequence có `y` tăng dần; ERD có `fk` khớp quan hệ.
