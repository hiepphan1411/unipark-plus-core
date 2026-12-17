import { createHash } from 'crypto';

export const GATE_AUDIT_GENESIS_HASH = createHash('sha256')
  .update('unipark-gate-audit-genesis')
  .digest('hex');

export interface HashableGateAudit {
  chainSeq: number;
  prevHash: string;
  action: string;
  direction: string;
  sessionId: string | null;
  plate: string | null;
  cardUid: string | null;
  ownerUserId: number | null;
  operatorUserId: number | null;
  operatorName: string | null;
  operatorRole: string | null;
  reason: string | null;
  identityProof: string | null;
  note: string | null;
  ipAddress: string | null;
  occurredAt: Date;
}

// Thứ tự trường cố định: đổi thứ tự là mọi dòng cũ lệch băm
export function canonicalGateAudit(row: HashableGateAudit): string {
  return JSON.stringify([
    row.chainSeq,
    row.prevHash,
    row.action,
    row.direction,
    row.sessionId ?? null,
    row.plate ?? null,
    row.cardUid ?? null,
    row.ownerUserId ?? null,
    row.operatorUserId ?? null,
    row.operatorName ?? null,
    row.operatorRole ?? null,
    row.reason ?? null,
    row.identityProof ?? null,
    row.note ?? null,
    row.ipAddress ?? null,
    new Date(row.occurredAt).toISOString(),
  ]);
}

export function computeGateAuditHash(row: HashableGateAudit): string {
  return createHash('sha256').update(canonicalGateAudit(row)).digest('hex');
}

export interface ChainedGateAudit extends HashableGateAudit {
  id: string;
  rowHash: string;
}

export interface GateAuditChainVerification {
  ok: boolean;
  checked: number;
  headSeq: number | null;
  headHash: string | null;
  brokenAt?: { id: string; chainSeq: number; reason: string };
}

export function verifyGateAuditChain(
  rows: readonly ChainedGateAudit[],
): GateAuditChainVerification {
  let expectedPrev = GATE_AUDIT_GENESIS_HASH;
  let expectedSeq = 1;
  for (const row of rows) {
    const fail = (reason: string): GateAuditChainVerification => ({
      ok: false,
      checked: expectedSeq - 1,
      headSeq: expectedSeq > 1 ? expectedSeq - 1 : null,
      headHash: expectedSeq > 1 ? expectedPrev : null,
      brokenAt: { id: row.id, chainSeq: Number(row.chainSeq), reason },
    });
    if (Number(row.chainSeq) !== expectedSeq) {
      return fail(`thiếu hoặc thừa dòng: mong đợi chain_seq ${expectedSeq}`);
    }
    if (row.prevHash !== expectedPrev) {
      return fail('prev_hash không khớp row_hash của dòng trước');
    }
    if (
      computeGateAuditHash({ ...row, chainSeq: Number(row.chainSeq) }) !==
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
