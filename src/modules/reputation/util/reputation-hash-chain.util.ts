import { createHash } from 'crypto';

export const GENESIS_HASH = createHash('sha256')
  .update('unipark-reputation-ledger-genesis')
  .digest('hex');

export interface HashableReputationEvent {
  chainSeq: number;
  prevHash: string;
  userId: number;
  cameraId: string | null;
  eventType: string;
  impactPoints: number;
  pointsBefore: number;
  pointsAfter: number;
  evidenceUrl: string | null;
  occurredAt: Date;
  handledBy: number | null;
  note: string | null;
  complaintId: string | null;
}

export function canonicalEvent(event: HashableReputationEvent): string {
  return JSON.stringify([
    event.chainSeq,
    event.prevHash,
    event.userId,
    event.cameraId ?? null,
    event.eventType,
    event.impactPoints,
    event.pointsBefore,
    event.pointsAfter,
    event.evidenceUrl ?? null,
    new Date(event.occurredAt).toISOString(),
    event.handledBy ?? null,
    event.note ?? null,
    event.complaintId ?? null,
  ]);
}

export function computeEventHash(event: HashableReputationEvent): string {
  return createHash('sha256').update(canonicalEvent(event)).digest('hex');
}

export interface ChainedRow extends HashableReputationEvent {
  id: string;
  rowHash: string;
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  headSeq: number | null;
  headHash: string | null;
  brokenAt?: { id: string; chainSeq: number; reason: string };
}

export function verifyChainRows(
  rows: readonly ChainedRow[],
): ChainVerification {
  let expectedPrev = GENESIS_HASH;
  let expectedSeq = 1;
  for (const row of rows) {
    const fail = (reason: string): ChainVerification => ({
      ok: false,
      checked: expectedSeq - 1,
      headSeq: expectedSeq > 1 ? expectedSeq - 1 : null,
      headHash: expectedSeq > 1 ? expectedPrev : null,
      brokenAt: { id: row.id, chainSeq: row.chainSeq, reason },
    });
    if (Number(row.chainSeq) !== expectedSeq) {
      return fail(`thiếu hoặc thừa dòng: mong đợi chain_seq ${expectedSeq}`);
    }
    if (row.prevHash !== expectedPrev) {
      return fail('prev_hash không khớp row_hash của dòng trước');
    }
    if (
      computeEventHash({ ...row, chainSeq: Number(row.chainSeq) }) !==
      row.rowHash
    ) {
      return fail('nội dung dòng không khớp row_hash');
    }
    expectedPrev = row.rowHash;
    expectedSeq += 1;
  }
  return {
    ok: true,
    checked: rows.length,
    headSeq: rows.length ? expectedSeq - 1 : null,
    headHash: rows.length ? expectedPrev : null,
  };
}
