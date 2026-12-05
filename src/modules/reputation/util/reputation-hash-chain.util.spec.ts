import {
  ChainedRow,
  GENESIS_HASH,
  computeEventHash,
  verifyChainRows,
} from './reputation-hash-chain.util';

const base = {
  userId: 7,
  cameraId: null,
  eventType: 'VIOLATION_MODERATE',
  impactPoints: -7,
  pointsBefore: 100,
  pointsAfter: 93,
  evidenceUrl: 'https://cdn/e1.jpg',
  handledBy: null,
  note: 'chiếm 2 ô | "lệch"',
  complaintId: null,
};

function buildChain(n: number): ChainedRow[] {
  const rows: ChainedRow[] = [];
  let prev = GENESIS_HASH;
  for (let i = 1; i <= n; i += 1) {
    const content = {
      ...base,
      pointsBefore: 100 - (i - 1) * 7,
      pointsAfter: 100 - i * 7,
      chainSeq: i,
      prevHash: prev,
      occurredAt: new Date(Date.UTC(2026, 11, 1, 8, i)),
    };
    const rowHash = computeEventHash(content);
    rows.push({ ...content, id: `e${i}`, rowHash });
    prev = rowHash;
  }
  return rows;
}

describe('chuỗi băm sổ uy tín', () => {
  it('mã băm xác định, đổi 1 trường bất kỳ là đổi mã', () => {
    const e = {
      ...base,
      chainSeq: 1,
      prevHash: GENESIS_HASH,
      occurredAt: new Date(0),
    };
    expect(computeEventHash(e)).toBe(computeEventHash({ ...e }));
    expect(computeEventHash(e)).toMatch(/^[0-9a-f]{64}$/);
    for (const changed of [
      { impactPoints: -3 },
      { pointsAfter: 97 },
      { userId: 8 },
      { note: 'chiếm 2 ô' },
      { occurredAt: new Date(1) },
      { prevHash: '0'.repeat(64) },
    ]) {
      expect(computeEventHash({ ...e, ...changed })).not.toBe(
        computeEventHash(e),
      );
    }
  });

  it('chuỗi nguyên vẹn: ok, trả mã đầu chuỗi', () => {
    const rows = buildChain(5);
    expect(verifyChainRows(rows)).toEqual({
      ok: true,
      checked: 5,
      headSeq: 5,
      headHash: rows[4].rowHash,
    });
  });

  it('sổ rỗng: ok, chưa có đầu chuỗi', () => {
    expect(verifyChainRows([])).toEqual({
      ok: true,
      checked: 0,
      headSeq: null,
      headHash: null,
    });
  });

  it('sửa điểm của 1 dòng (trigger bị tắt) -> phát hiện đúng dòng', () => {
    const rows = buildChain(5);
    rows[2] = {
      ...rows[2],
      impactPoints: -3,
      pointsAfter: rows[2].pointsBefore - 3,
    };
    const r = verifyChainRows(rows);
    expect(r.ok).toBe(false);
    expect(r.brokenAt).toMatchObject({ id: 'e3', chainSeq: 3 });
    expect(r.checked).toBe(2);
  });

  it('xoá 1 dòng giữa chuỗi -> phát hiện khoảng trống chain_seq', () => {
    const rows = buildChain(5);
    rows.splice(1, 1);
    const r = verifyChainRows(rows);
    expect(r.ok).toBe(false);
    expect(r.brokenAt?.id).toBe('e3');
    expect(r.brokenAt?.reason).toContain('chain_seq 2');
  });

  it('sửa dòng rồi tính lại row_hash của chính nó -> dòng sau lộ prev_hash sai', () => {
    const rows = buildChain(4);
    const forged = { ...rows[1], note: 'đã sửa' };
    forged.rowHash = computeEventHash(forged);
    rows[1] = forged;
    const r = verifyChainRows(rows);
    expect(r.ok).toBe(false);
    expect(r.brokenAt?.id).toBe('e3');
  });

  it('viết lại cả chuỗi vẫn hợp lệ nội bộ -> chỉ phát hiện được nhờ mã đầu chuỗi đã ghi ra ngoài', () => {
    const original = verifyChainRows(buildChain(3));
    const rewritten = buildChain(3).map((r) => ({ ...r }));
    let prev = GENESIS_HASH;
    for (const row of rewritten) {
      row.note = 'giả';
      row.prevHash = prev;
      row.rowHash = computeEventHash(row);
      prev = row.rowHash;
    }
    const r = verifyChainRows(rewritten);
    expect(r.ok).toBe(true);
    expect(r.headHash).not.toBe(original.headHash);
  });
});
