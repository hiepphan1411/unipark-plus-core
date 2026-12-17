import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Nhật ký mọi lượt cổng mở mà không qua luồng tự động thẻ/điện thoại + AI khớp biển: bảo vệ nhập
 * tay, nút khẩn cấp, barrier mở không có lệnh máy chủ. Append-only (trigger chặn UPDATE/DELETE/
 * TRUNCATE, migration 038) và nối chuỗi băm như sổ uy tín - sửa hay xoá một dòng là lộ.
 */
@Entity('gate_audit_logs')
@Index('UQ_gate_audit_logs_chain_seq', ['chainSeq'], { unique: true })
@Index('IDX_gate_audit_logs_session', ['sessionId'])
@Index('IDX_gate_audit_logs_occurred', ['occurredAt'])
export class GateAuditLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'chain_seq', type: 'bigint' })
  chainSeq!: string;

  @Column({ name: 'prev_hash', type: 'char', length: 64 })
  prevHash!: string;

  @Column({ name: 'row_hash', type: 'char', length: 64 })
  rowHash!: string;

  @Column({ type: 'varchar', length: 40 })
  action!: string;

  @Column({ type: 'varchar', length: 10 })
  direction!: string;

  @Column({ name: 'session_id', type: 'uuid', nullable: true })
  sessionId!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  plate!: string | null;

  @Column({ name: 'card_uid', type: 'varchar', length: 64, nullable: true })
  cardUid!: string | null;

  @Column({ name: 'owner_user_id', type: 'int', nullable: true })
  ownerUserId!: number | null;

  /** null = không biết ai bấm (nút vật lý ở chốt bảo vệ) */
  @Column({ name: 'operator_user_id', type: 'int', nullable: true })
  operatorUserId!: number | null;

  /** Tên lúc ghi - đổi tên tài khoản sau này không làm sai nhật ký và không lệch băm */
  @Column({
    name: 'operator_name',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  operatorName!: string | null;

  @Column({
    name: 'operator_role',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  operatorRole!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  reason!: string | null;

  @Column({
    name: 'identity_proof',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  identityProof!: string | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'ip_address', type: 'varchar', length: 64, nullable: true })
  ipAddress!: string | null;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;
}
