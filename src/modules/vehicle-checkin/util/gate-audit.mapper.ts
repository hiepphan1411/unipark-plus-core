import { GateAuditLog } from '../data-access/gate-audit-log.entity';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { GateAuditLogDto, GateOperator } from '../dto/gate-audit.dto';
import {
  GATE_AUDIT_ACTION_LABELS,
  GATE_OVERRIDE_REASON_LABELS,
  GateAuditAction,
  GateOverrideReason,
  OVERRIDE_IDENTITY_PROOF_LABELS,
  OverrideIdentityProof,
} from './gate-audit.constants';

export function toGateAuditLogDto(row: GateAuditLog): GateAuditLogDto {
  const action = row.action as GateAuditAction;
  return {
    id: String(row.id),
    chainSeq: Number(row.chainSeq),
    action,
    actionLabel: GATE_AUDIT_ACTION_LABELS[action] ?? row.action,
    direction: row.direction === 'entry' ? 'entry' : 'exit',
    sessionId: row.sessionId,
    plate: row.plate,
    cardUid: row.cardUid,
    ownerUserId: row.ownerUserId,
    operatorUserId: row.operatorUserId,
    operatorName: row.operatorName,
    operatorRole: row.operatorRole,
    reason: row.reason,
    reasonLabel: row.reason
      ? (GATE_OVERRIDE_REASON_LABELS[row.reason as GateOverrideReason] ??
        row.reason)
      : null,
    identityProof: row.identityProof,
    identityProofLabel: row.identityProof
      ? (OVERRIDE_IDENTITY_PROOF_LABELS[
          row.identityProof as OverrideIdentityProof
        ] ?? row.identityProof)
      : null,
    note: row.note,
    ipAddress: row.ipAddress,
    occurredAt: new Date(row.occurredAt).toISOString(),
    rowHash: row.rowHash,
  };
}

/** Người thao tác lấy từ JWT + IP thật (sau Caddy thì nằm ở x-forwarded-for). */
export function toGateOperator(
  user: RequestUser,
  ip: string | undefined,
  forwardedFor?: string,
): GateOperator {
  return {
    userId: user.userId,
    role: user.role,
    ipAddress: forwardedFor?.split(',')[0]?.trim() || ip || null,
  };
}
