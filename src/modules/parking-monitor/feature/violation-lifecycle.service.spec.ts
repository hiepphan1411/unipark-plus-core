import { mqttTopicMatches } from '../../../mqtt/mqtt.service';
import type { NotificationService } from '../../notification/feature/notification.service';
import type { ReputationService } from '../../reputation/feature/reputation.service';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import type { ParkingViolation } from '../data-access/parking-violation.entity';
import type { ParkingViolationRepository } from '../data-access/parking-violation.repository';
import { buildCells } from '../util/grid.util';
import {
  DEFAULT_MONITOR_RULES,
  ParkingViolationStatus,
  ReviewAction,
  TrackState,
  ViolationReason,
} from '../util/parking-monitor.constants';
import type { Track, TrackSample } from '../util/tracker.util';
import type { OwnerIdentifierService } from './owner-identifier.service';
import type { ParkingMonitorGateway } from './parking-monitor.gateway';
import type { AiAnalysis } from './surveillance-clients.service';
import {
  ViolationLifecycleService,
  type ZoneRunContext,
} from './violation-lifecycle.service';
import { detectRowMisalignment } from './zone-monitor.service';

const rules = { ...DEFAULT_MONITOR_RULES };
const grid = {
  rows: 1,
  cols: 4,
  rowGapCm: 0,
  rowHeadingsDeg: [90],
  disabledCells: [],
};
const zone = {
  id: 'zone-1',
  code: 'Z1',
  name: 'Dãy A',
  cameraId: 'cam-1',
  lengthCm: 300,
  depthCm: 200,
  grid,
  area: { name: 'Nhà xe A' },
} as unknown as MonitorZone;

function sample(t: number, dTheta: number, level: 0 | 1 | 2 | 3): TrackSample {
  return {
    t,
    headingDeg: 90 + dTheta,
    dTheta,
    signedDev: dTheta,
    pdi: dTheta / 15,
    level,
    reason: level ? ViolationReason.ANGLE : null,
    reliable: true,
  };
}

function track(
  id: string,
  col: number,
  samples: TrackSample[],
  extra: Partial<Track> = {},
): Track {
  const x = col * 75 + 37.5;
  return {
    id,
    cellIndex: col,
    row: 0,
    col,
    center: [x, 100],
    footprint: [
      [x - 30, 10],
      [x + 30, 10],
      [x + 30, 190],
      [x - 30, 190],
    ],
    headingDeg: 120,
    bboxNorm: [0.1, 0.1, 0.2, 0.3],
    firstSeenAt: 0,
    lastSeenAt: 0,
    stationarySince: 0,
    missed: 0,
    state: TrackState.CONFIRMED,
    samples,
    violationId: null,
    ...extra,
  };
}

function analysis(): AiAnalysis {
  return {
    success: true,
    message: null,
    detector_used: 'background',
    image_size: [800, 600],
    vehicles: [],
    rows: [],
    brightness: 0.5,
    overlay_image: 'data:image/jpeg;base64,OVERLAY',
    birdseye_image: null,
    processing_time_ms: 10,
  };
}

function violation(extra: Partial<ParkingViolation> = {}): ParkingViolation {
  return {
    id: 'v-1',
    zoneId: zone.id,
    trackId: 't1',
    gridRow: 0,
    gridCol: 1,
    status: ParkingViolationStatus.WARNED,
    reason: ViolationReason.ANGLE,
    level: 2,
    metrics: { detected: null, final: null },
    userId: 7,
    parkingSessionId: 'sess-1',
    plateText: '59B123456',
    forcedByViolationId: null,
    detectedAt: new Date(0),
    warnedAt: new Date(0),
    deadlineAt: new Date(300_000),
    ...extra,
  } as ParkingViolation;
}

describe('ViolationLifecycleService', () => {
  let repo: jest.Mocked<
    Pick<
      ParkingViolationRepository,
      | 'findOpenByZone'
      | 'save'
      | 'countByUserSince'
      | 'hasPenaltyForSession'
      | 'create'
      | 'findById'
      | 'userExists'
      | 'claimReview'
      | 'releaseReview'
    >
  >;
  let reputation: jest.Mocked<
    Pick<ReputationService, 'recordSystemViolation' | 'ghiNhanSuKien'>
  >;
  let notifications: jest.Mocked<Pick<NotificationService, 'send'>>;
  let identifier: jest.Mocked<Pick<OwnerIdentifierService, 'identify'>>;
  let gateway: jest.Mocked<Pick<ParkingMonitorGateway, 'emitViolation'>>;
  let parameters: { getBoolean: jest.Mock };
  let service: ViolationLifecycleService;

  beforeEach(() => {
    repo = {
      findOpenByZone: jest.fn(),
      save: jest.fn((v: ParkingViolation) => Promise.resolve(v)),
      countByUserSince: jest.fn().mockResolvedValue(0),
      hasPenaltyForSession: jest.fn().mockResolvedValue(false),
      create: jest.fn((v: Partial<ParkingViolation>) =>
        Promise.resolve({ id: 'v-new', ...v } as ParkingViolation),
      ),
      findById: jest.fn(),
      userExists: jest.fn().mockResolvedValue(true),
      claimReview: jest.fn().mockResolvedValue(true),
      releaseReview: jest.fn().mockResolvedValue(undefined),
    };
    reputation = {
      recordSystemViolation: jest
        .fn()
        .mockResolvedValue({ eventId: 'ev-1', complaintId: 'cp-1' }),
      ghiNhanSuKien: jest.fn(),
    };
    notifications = { send: jest.fn().mockResolvedValue(undefined) };
    identifier = { identify: jest.fn() };
    gateway = { emitViolation: jest.fn() };
    parameters = { getBoolean: jest.fn().mockResolvedValue(true) };
    service = new ViolationLifecycleService(
      repo as unknown as ParkingViolationRepository,
      identifier as unknown as OwnerIdentifierService,
      reputation as unknown as ReputationService,
      notifications as unknown as NotificationService,
      gateway as unknown as ParkingMonitorGateway,
      parameters as never,
    );
  });

  function ctx(tracks: Track[], now = 310_000): ZoneRunContext {
    return {
      zone,
      rules,
      cells: buildCells(300, 200, grid),
      tracks,
      analysis: analysis(),
      captured: Buffer.from('img'),
      lowLight: false,
      now,
    };
  }

  it('hết ân hạn vẫn lệch → trừ điểm theo PDI trung vị và tạo phiếu duyệt', async () => {
    const t = track(
      't1',
      1,
      [sample(10_000, 30, 2), sample(200_000, 31, 2), sample(300_000, 29, 2)],
      {
        violationId: 'v-1',
      },
    );
    const v = violation();
    repo.findOpenByZone.mockResolvedValue([v]);

    await service.finalizeDue(ctx([t]));

    expect(reputation.recordSystemViolation).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        violationLevel: 2,
        cameraId: 'cam-1',
      }),
    );
    expect(v.status).toBe(ParkingViolationStatus.PENALIZED);
    expect(v.reputationEventId).toBe('ev-1');
    expect(v.metrics.final).toMatchObject({ level: 2, samples: 3 });
    expect(t.state).toBe(TrackState.CLOSED);
  });

  it('bị xe bên cạnh ép ở mức 1 → miễn trừ điểm', async () => {
    const t = track('t1', 1, [sample(10_000, 20, 1), sample(300_000, 21, 1)], {
      violationId: 'v-1',
    });
    const v = violation({ level: 1, forcedByViolationId: 'v-0' });
    repo.findOpenByZone.mockResolvedValue([v]);

    await service.finalizeDue(ctx([t]));

    expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
    expect(v.status).toBe(ParkingViolationStatus.DISMISSED);
  });

  it('chưa tới hạn thì không chốt', async () => {
    const t = track('t1', 1, [sample(10_000, 30, 2)], { violationId: 'v-1' });
    repo.findOpenByZone.mockResolvedValue([violation()]);

    await service.finalizeDue(ctx([t], 100_000));

    expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('lượt gửi xe đã bị trừ rồi thì không trừ lần 2', async () => {
    const t = track('t1', 1, [sample(300_000, 30, 2)], { violationId: 'v-1' });
    const v = violation();
    repo.findOpenByZone.mockResolvedValue([v]);
    repo.hasPenaltyForSession.mockResolvedValue(true);

    await service.finalizeDue(ctx([t]));

    expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
    expect(v.status).toBe(ParkingViolationStatus.DISMISSED);
  });

  it('xác nhận vi phạm, định danh chắc chắn → cảnh báo chủ xe kèm hạn chót', async () => {
    const t = track('t9', 2, [sample(50_000, 30, 2)]);
    identifier.identify.mockResolvedValue({
      plateText: '59B123456',
      plateConfidence: 0.9,
      plateImage: null,
      candidates: [],
      chosen: {
        sessionId: 'sess-9',
        vehicleId: 9,
        userId: 42,
        plate: '59B1-234.56',
        entryTime: new Date(0),
        score: 0.95,
        ocrScore: 1,
        timeScore: 0.8,
      },
      confidence: 0.95,
    });

    await service.handle({ type: 'CONFIRMED', track: t }, ctx([t], 60_000));

    const created = repo.create.mock.calls[0][0];
    expect(created.status).toBe(ParkingViolationStatus.WARNED);
    expect(created.userId).toBe(42);
    expect(created.deadlineAt?.getTime()).toBe(
      60_000 + rules.graceSeconds * 1000,
    );
    expect(t.violationId).toBe('v-new');
    expect(notifications.send).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 42,
        title: 'Xe của bạn đang đậu sai vị trí',
      }),
    );
  });

  it('không định danh được → chờ bảo vệ duyệt, không gửi cảnh báo', async () => {
    const t = track('t9', 2, [sample(50_000, 30, 2)]);
    identifier.identify.mockResolvedValue({
      plateText: null,
      plateConfidence: 0,
      plateImage: null,
      candidates: [],
      chosen: null,
      confidence: null,
    });

    await service.handle({ type: 'CONFIRMED', track: t }, ctx([t], 60_000));

    expect(repo.create.mock.calls[0][0].status).toBe(
      ParkingViolationStatus.PENDING_REVIEW,
    );
    expect(notifications.send).not.toHaveBeenCalled();
  });

  describe('review: bảo vệ gán chủ xe (R2-08 - không phạt khi chưa cảnh báo)', () => {
    const actor = { userId: 99 } as never;
    const NOW = 1_000_000;
    const GRACE_MS = rules.graceSeconds * 1000;

    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    function pendingAfterDeadline(): ParkingViolation {
      return violation({
        status: ParkingViolationStatus.PENDING_REVIEW,
        userId: null,
        warnedAt: null,
        deadlineAt: new Date(300_000),
        metrics: {
          detected: null,
          final: { pdi: 2.0, level: 2, samples: 3 },
        },
        zone,
      } as unknown as Partial<ParkingViolation>);
    }

    it('gán chủ xe sau hạn → chuyển WARNED với đủ ân hạn, KHÔNG trừ điểm ngay', async () => {
      const v = pendingAfterDeadline();
      repo.findById.mockResolvedValue(v);

      await service.review(
        'v-1',
        { action: ReviewAction.ASSIGN, userId: 7 },
        actor,
      );

      expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
      expect(reputation.ghiNhanSuKien).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.WARNED);
      expect(v.userId).toBe(7);
      expect(v.metrics.final).toBeNull();
      expect(v.warnedAt?.getTime()).toBe(NOW);
      expect(v.deadlineAt?.getTime()).toBe(NOW + GRACE_MS);
      expect(notifications.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          title: 'Xe của bạn đang đậu sai vị trí',
        }),
      );
    });

    it('sau khi được cảnh báo, chủ xe chỉnh lại trong ân hạn → không trừ điểm', async () => {
      const v = pendingAfterDeadline();
      repo.findById.mockResolvedValue(v);
      await service.review(
        'v-1',
        { action: ReviewAction.ASSIGN, userId: 7 },
        actor,
      );

      const t = track(
        't1',
        1,
        [sample(200_000, 30, 2), sample(NOW + 60_000, 2, 0)],
        { violationId: 'v-1' },
      );
      repo.findOpenByZone.mockResolvedValue([v]);
      await service.finalizeDue(ctx([t], NOW + GRACE_MS + 1));

      expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.RESOLVED_BY_USER);
    });

    it('hết ân hạn mới mà vẫn lệch → lúc đó mới trừ điểm (đi qua WARNED)', async () => {
      const v = pendingAfterDeadline();
      repo.findById.mockResolvedValue(v);
      await service.review(
        'v-1',
        { action: ReviewAction.ASSIGN, userId: 7 },
        actor,
      );

      const t = track(
        't1',
        1,
        [sample(NOW + 60_000, 30, 2), sample(NOW + 200_000, 31, 2)],
        { violationId: 'v-1' },
      );
      repo.findOpenByZone.mockResolvedValue([v]);
      await service.finalizeDue(ctx([t], NOW + GRACE_MS + 1));

      expect(reputation.recordSystemViolation).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 7, violationLevel: 2 }),
      );
      expect(v.status).toBe(ParkingViolationStatus.PENALIZED);
    });

    it('chưa hết ân hạn mới thì không chốt dù đã có kết quả chốt cũ', async () => {
      const v = pendingAfterDeadline();
      repo.findById.mockResolvedValue(v);
      await service.review(
        'v-1',
        { action: ReviewAction.ASSIGN, userId: 7 },
        actor,
      );
      const t = track('t1', 1, [sample(NOW + 60_000, 30, 2)], {
        violationId: 'v-1',
      });
      repo.findOpenByZone.mockResolvedValue([v]);

      await service.finalizeDue(ctx([t], NOW + GRACE_MS - 1));

      expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.WARNED);
    });
  });

  describe('tắt tự động trừ điểm', () => {
    const actor = { userId: 99 } as never;
    const finalized = (extra: Partial<ParkingViolation> = {}) =>
      violation({
        status: ParkingViolationStatus.PENDING_REVIEW,
        metrics: { detected: null, final: { pdi: 2, level: 2, samples: 3 } },
        reviewedBy: null,
        zone,
        ...extra,
      });

    beforeEach(() => {
      parameters.getBoolean.mockResolvedValue(false);
      reputation.ghiNhanSuKien.mockResolvedValue({ id: 'ev-9' } as never);
    });

    it('hết ân hạn vẫn lệch → chờ bảo vệ, chưa trừ điểm', async () => {
      const t = track('t1', 1, [sample(300_000, 30, 2)], {
        violationId: 'v-1',
      });
      const v = violation();
      repo.findOpenByZone.mockResolvedValue([v]);

      await service.finalizeDue(ctx([t]));

      expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.PENDING_REVIEW);
      expect(v.metrics.final).toMatchObject({ level: 2 });
      expect(notifications.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          title: 'Vi phạm đậu xe đang chờ bảo vệ xác nhận',
        }),
      );
    });

    it('chạy lại lần sau thì không chốt và không báo lặp', async () => {
      const t = track('t1', 1, [sample(300_000, 30, 2)], {
        violationId: 'v-1',
      });
      repo.findOpenByZone.mockResolvedValue([finalized()]);

      await service.finalizeDue(ctx([t], 400_000));

      expect(notifications.send).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('bảo vệ xác nhận → trừ điểm, ghi người xử lý', async () => {
      const v = finalized();
      repo.findById.mockResolvedValue(v);

      await service.review('v-1', { action: ReviewAction.PENALIZE }, actor);

      expect(reputation.ghiNhanSuKien).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 7, nguoiXuLy: 99 }),
      );
      expect(reputation.recordSystemViolation).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.PENALIZED);
      expect(v.reputationEventId).toBe('ev-9');
      expect(v.reviewedBy).toBe(99);
    });

    it('hai bảo vệ cùng xác nhận → chỉ trừ một lần', async () => {
      repo.findById.mockResolvedValue(finalized());
      repo.claimReview.mockResolvedValue(false);

      await expect(
        service.review('v-1', { action: ReviewAction.PENALIZE }, actor),
      ).rejects.toThrow('Bảo vệ khác vừa xử lý');
      expect(reputation.ghiNhanSuKien).not.toHaveBeenCalled();
    });

    it('trừ điểm lỗi → trả lại để bảo vệ thử lại được', async () => {
      repo.findById.mockResolvedValue(finalized());
      reputation.ghiNhanSuKien.mockRejectedValue(new Error('DB lỗi'));

      await expect(
        service.review('v-1', { action: ReviewAction.PENALIZE }, actor),
      ).rejects.toThrow('DB lỗi');
      expect(repo.releaseReview).toHaveBeenCalledWith('v-1');
    });

    it.each([
      ['còn đang cảnh báo', { status: ParkingViolationStatus.WARNED }],
      ['chưa rõ chủ xe', { userId: null }],
      ['chưa chốt kết quả', { metrics: { detected: null, final: null } }],
    ])('không cho trừ điểm khi %s', async (_, extra) => {
      repo.findById.mockResolvedValue(finalized(extra));

      await expect(
        service.review('v-1', { action: ReviewAction.PENALIZE }, actor),
      ).rejects.toThrow('chưa trừ điểm được');
      expect(repo.claimReview).not.toHaveBeenCalled();
    });

    it('bảo vệ bỏ qua → không trừ điểm, báo cho chủ xe', async () => {
      const v = finalized();
      repo.findById.mockResolvedValue(v);

      await service.review('v-1', { action: ReviewAction.DISMISS }, actor);

      expect(reputation.ghiNhanSuKien).not.toHaveBeenCalled();
      expect(v.status).toBe(ParkingViolationStatus.DISMISSED);
      expect(notifications.send).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Không bị trừ điểm uy tín' }),
      );
    });
  });

  it('xe bên trái đến trước, lấn sang ô → xe sau được coi là bị ép', () => {
    const left = track('t1', 0, [], {
      violationId: 'v-0',
      firstSeenAt: 0,
      footprint: [
        [20, 10],
        [110, 10],
        [110, 190],
        [20, 190],
      ],
    });
    const right = track('t2', 1, [], { firstSeenAt: 5_000 });
    expect(service.findForcer(right, ctx([left, right]))).toBe('v-0');
    expect(service.findForcer(left, ctx([left, right]))).toBeNull();
  });
});

describe('detectRowMisalignment', () => {
  it('cả hàng lệch cùng hướng, phân tán nhỏ → nghi camera/lưới sai', () => {
    const a = analysis();
    a.rows = [{ row: 0, count: 4, median_dev_deg: 24, mad_deg: 2 }];
    const detections = [22, 24, 25, 26].map((d) => ({
      row: 0,
      reliable: true,
      metrics: {
        dTheta: d,
        signedDev: d,
        lateral: 0,
        outside: 0,
        neighbor: 0,
        aisle: 0,
        noParking: false,
      },
    }));
    expect(detectRowMisalignment(a, detections as never, rules)).toContain(
      'Cả hàng 1',
    );
  });

  it('chỉ 1 xe lệch thì không phải lỗi camera', () => {
    const a = analysis();
    a.rows = [{ row: 0, count: 4, median_dev_deg: 3, mad_deg: 2 }];
    expect(detectRowMisalignment(a, [], rules)).toBeNull();
  });
});

describe('mqttTopicMatches', () => {
  it('khớp wildcard + và #', () => {
    expect(
      mqttTopicMatches(
        'unipark/surveillance/+/motion',
        'unipark/surveillance/CAM-GS-01/motion',
      ),
    ).toBe(true);
    expect(
      mqttTopicMatches(
        'unipark/surveillance/+/motion',
        'unipark/surveillance/CAM/heartbeat',
      ),
    ).toBe(false);
    expect(mqttTopicMatches('unipark/#', 'unipark/gate/entry/rfid')).toBe(true);
    expect(mqttTopicMatches('unipark/+', 'unipark/a/b')).toBe(false);
  });
});
