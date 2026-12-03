import {
  axialMean,
  axialSignedDiff,
  intersectionArea,
  iou,
  type Vec2,
} from './geometry.util';
import { buildCells, isValidGrid } from './grid.util';
import { solveAssignment } from './hungarian.util';
import {
  plateSimilarity,
  rankCandidates,
  timeScore,
  votePlate,
  weightedLevenshtein,
} from './identify.util';
import {
  DEFAULT_MONITOR_RULES,
  TrackState,
  ViolationReason,
} from './parking-monitor.constants';
import {
  adjustLevel,
  aggregateSamples,
  evaluatePdi,
  type DeviationMetrics,
} from './pdi.util';
import {
  type Detection,
  EMPTY_TRACK_STATE,
  type ZoneTrackState,
  updateTracks,
} from './tracker.util';

const rules = { ...DEFAULT_MONITOR_RULES, settleSeconds: 20 };

function rect(cx: number, cy: number, w: number, h: number): Vec2[] {
  return [
    [cx - w / 2, cy - h / 2],
    [cx + w / 2, cy - h / 2],
    [cx + w / 2, cy + h / 2],
    [cx - w / 2, cy + h / 2],
  ];
}

function metrics(
  dTheta: number,
  extra: Partial<DeviationMetrics> = {},
): DeviationMetrics {
  return {
    dTheta,
    signedDev: dTheta,
    lateral: 0,
    outside: 0,
    neighbor: 0,
    aisle: 0,
    noParking: false,
    ...extra,
  };
}

function detection(
  cx: number,
  dTheta: number,
  heading = 90 + dTheta,
): Detection {
  const m = metrics(dTheta);
  const pdi = evaluatePdi(m, rules);
  return {
    footprint: rect(cx, 100, 70, 190),
    center: [cx, 100],
    headingDeg: heading,
    cellIndex: Math.floor(cx / 75),
    row: 0,
    col: Math.floor(cx / 75),
    bboxNorm: [0, 0, 0.1, 0.1],
    reliable: true,
    metrics: m,
    ...pdi,
  };
}

describe('geometry', () => {
  it('góc trục 179° và 1° chỉ lệch 2°', () => {
    expect(axialSignedDiff(179, 1)).toBeCloseTo(-2);
    expect(axialSignedDiff(120, 90)).toBeCloseTo(30);
  });

  it('trung bình góc trục qua mốc 0/180', () => {
    const { meanDeg, resultant } = axialMean([178, 2, 179, 1]);
    expect(Math.min(meanDeg, 180 - meanDeg)).toBeLessThan(1);
    expect(resultant).toBeGreaterThan(0.99);
  });

  it('diện tích giao và IoU của 2 hình chữ nhật', () => {
    const a = rect(0, 0, 10, 10);
    const b = rect(5, 0, 10, 10);
    expect(intersectionArea(a, b)).toBeCloseTo(50);
    expect(iou(a, b)).toBeCloseTo(50 / 150);
    expect(iou(a, rect(100, 100, 5, 5))).toBe(0);
  });
});

describe('grid', () => {
  it('lưới 2x15 có lối đi giữa 2 hàng', () => {
    const cells = buildCells(1125, 440, {
      rows: 2,
      cols: 15,
      rowGapCm: 40,
      rowHeadingsDeg: [90, 90],
      disabledCells: [16],
    });
    expect(cells).toHaveLength(30);
    expect(cells[15].polygon[0]).toEqual([0, 240]);
    expect(cells[16].disabled).toBe(true);
    expect(cells[14].polygon[1][0]).toBeCloseTo(1125);
  });

  it('từ chối lưới quá lớn', () => {
    const grid = {
      rows: 0,
      cols: 15,
      rowGapCm: 0,
      rowHeadingsDeg: [],
      disabledCells: [],
    };
    expect(isValidGrid(grid, 100, 100)).toBe(false);
  });
});

describe('hungarian', () => {
  it('ghép tổng chi phí nhỏ nhất', () => {
    const result = solveAssignment([
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ]);
    expect(result).toEqual([1, 0, 2]);
  });

  it('ma trận chữ nhật và ngưỡng chi phí', () => {
    expect(solveAssignment([[0.1], [0.2]])).toEqual([0, -1]);
    expect(solveAssignment([[5, Infinity]], 1)).toEqual([-1]);
  });
});

describe('PDI', () => {
  it('chia mức theo ngưỡng góc 15°', () => {
    expect(evaluatePdi(metrics(10), rules).level).toBe(0);
    expect(evaluatePdi(metrics(20), rules).level).toBe(1);
    expect(evaluatePdi(metrics(30), rules)).toMatchObject({
      level: 2,
      reason: ViolationReason.ANGLE,
    });
    expect(evaluatePdi(metrics(45), rules).level).toBe(3);
  });

  it('lấn lối đi và chiếm 2 ô là mức 3', () => {
    expect(evaluatePdi(metrics(0, { aisle: 0.3 }), rules)).toMatchObject({
      level: 3,
      reason: ViolationReason.AISLE,
    });
    expect(evaluatePdi(metrics(0, { neighbor: 0.5 }), rules).reason).toBe(
      ViolationReason.TWO_SLOTS,
    );
  });

  it('chốt mức bằng trung vị, không để 1 mẫu nhiễu đẩy mức', () => {
    const samples = [20, 22, 21, 60].map((d) => evaluatePdi(metrics(d), rules));
    expect(aggregateSamples(samples, rules).level).toBe(1);
  });

  it('bị ép thì giảm, tái phạm thì tăng', () => {
    expect(adjustLevel(1, { forced: true, repeatOffender: false })).toBe(0);
    expect(adjustLevel(2, { forced: false, repeatOffender: true })).toBe(3);
    expect(adjustLevel(3, { forced: false, repeatOffender: true })).toBe(3);
  });
});

describe('tracker', () => {
  const options = { vehicleLengthCm: 190, cellWidthCm: 75, paused: false };

  function run(
    frames: Detection[][],
    stepMs = 10000,
    paused = false,
  ): { state: ZoneTrackState; events: string[] } {
    let state = EMPTY_TRACK_STATE;
    const events: string[] = [];
    frames.forEach((dets, i) => {
      const r = updateTracks(state, dets, i * stepMs, rules, {
        ...options,
        paused,
      });
      state = r.state;
      events.push(...r.events.map((e) => `${i}:${e.type}`));
    });
    return { state, events };
  }

  it('xe đậu đúng không sinh sự kiện', () => {
    const { state, events } = run(
      Array.from({ length: 8 }, () => [detection(37, 3)]),
    );
    expect(events).toEqual([]);
    expect(state.tracks[0].state).toBe(TrackState.PARKED_OK);
  });

  it('xác nhận vi phạm sau thời gian ổn định và đủ m/n mẫu', () => {
    const { events } = run(
      Array.from({ length: 8 }, () => [detection(37, 30)]),
    );
    // ổn định từ mốc 0, đủ 20 giây ở khung 2, đủ 4 mẫu lệch ở khung 3
    expect(events).toEqual(['3:CONFIRMED']);
  });

  it('không mở vi phạm khi vùng đang tạm dừng (nghi camera xê dịch)', () => {
    const { events } = run(
      Array.from({ length: 8 }, () => [detection(37, 30)]),
      10000,
      true,
    );
    expect(events).toEqual([]);
  });

  it('người dùng tự chỉnh lại thì báo COMPLIANT', () => {
    const frames = [
      ...Array.from({ length: 4 }, () => [detection(37, 30)]),
      ...Array.from({ length: 5 }, () => [detection(37, 2)]),
    ];
    const { events } = run(frames);
    expect(events).toEqual(['3:CONFIRMED', '7:COMPLIANT']);
  });

  it('xe rời đi quá số lần mất dấu thì báo GONE', () => {
    const frames = [[detection(37, 30)], [], [], [], []];
    const { state, events } = run(frames);
    expect(events).toEqual(['4:GONE']);
    expect(state.tracks).toHaveLength(0);
  });

  it('2 xe ở 2 ô được theo dõi tách biệt', () => {
    const { state } = run(
      Array.from({ length: 3 }, () => [detection(37, 2), detection(187, 2)]),
    );
    expect(state.tracks.map((t) => t.col)).toEqual([0, 2]);
  });
});

describe('định danh chủ xe', () => {
  it('ký tự dễ nhầm tính chi phí thấp', () => {
    expect(weightedLevenshtein('59B1', '5981')).toBeCloseTo(0.3);
    expect(plateSimilarity('59-B1 234.56', '59B123456')).toBe(1);
  });

  it('bỏ phiếu giữa nhiều lần chụp', () => {
    expect(
      votePlate([
        { text: '59B1-23456', confidence: 0.9 },
        { text: '5981-23456', confidence: 0.6 },
        { text: '59B123456', confidence: 0.8 },
      ]).text,
    ).toBe('59B123456');
  });

  it('xếp hạng ứng viên theo OCR và thời điểm vào cổng', () => {
    const seen = Date.parse('2026-10-24T08:10:00Z');
    const ranked = rankCandidates(
      '59B123456',
      [
        {
          sessionId: 'a',
          vehicleId: 1,
          userId: 1,
          plate: '30A99999',
          entryTime: new Date('2026-10-24T08:08:00Z'),
        },
        {
          sessionId: 'b',
          vehicleId: 2,
          userId: 2,
          plate: '59B1-234.56',
          entryTime: new Date('2026-10-24T07:00:00Z'),
        },
      ],
      seen,
    );
    expect(ranked[0].sessionId).toBe('b');
    expect(ranked[0].score).toBeGreaterThan(0.75);
  });

  describe('g(Δt) - điểm thời gian (R2-07)', () => {
    const entry = new Date('2026-10-24T08:00:00Z');
    const at = (min: number) => entry.getTime() + min * 60000;

    it('giảm tuyến tính từ 1 rồi giữ mức sàn 0.2 từ phút 24', () => {
      expect(timeScore(entry, at(0))).toBeCloseTo(1);
      expect(timeScore(entry, at(15))).toBeCloseTo(0.5);
      expect(timeScore(entry, at(24))).toBeCloseTo(0.2);
      expect(timeScore(entry, at(90))).toBeCloseTo(0.2);
    });

    it('liên tục - không còn bước nhảy 0.5 → 0.2 tại phút 15', () => {
      const before = timeScore(entry, at(15 - 1 / 60));
      const after = timeScore(entry, at(15 + 1 / 60));
      expect(Math.abs(before - after)).toBeLessThan(0.01);
      for (let m = -1; m < 60; m += 0.25) {
        const d = Math.abs(
          timeScore(entry, at(m + 0.25)) - timeScore(entry, at(m)),
        );
        expect(d).toBeLessThanOrEqual(0.25 / 30 + 1e-9);
      }
    });

    it('xuất hiện trước lúc vào cổng hơn 1 phút → 0', () => {
      expect(timeScore(entry, at(-1.5))).toBe(0);
      expect(timeScore(entry, at(-0.5))).toBeCloseTo(1);
    });

    it('không đọc được biển → điểm = 0.5·g ≤ 0.5, không bao giờ tự định danh (< 0.75)', () => {
      const ranked = rankCandidates(
        null,
        [
          {
            sessionId: 'a',
            vehicleId: 1,
            userId: 1,
            plate: '59B1-234.56',
            entryTime: entry,
          },
        ],
        at(0),
      );
      expect(ranked[0].score).toBeCloseTo(0.5);
      expect(ranked[0].score).toBeLessThan(0.75);
    });
  });
});
