import { ConflictException, Injectable } from '@nestjs/common';
import { plateKey, plateKeySql } from '../util/plate-normalizer.util';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  EntityManager,
  FindOptionsWhere,
  In,
  IsNull,
  LessThan,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { Vehicle } from './vehicle.entity';
import { ParkingSession } from './parking-session.entity';
import { RfidCard } from './rfid-card.entity';
import { CameraConfig } from './camera-config.entity';
import { Gate } from './gate.entity';
import Decimal from 'decimal.js';
import { Transaction } from '../../payment/data-access/transaction.entity';
import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../../payment/util/payment.constants';
import {
  CheckinStatus,
  CameraType,
  CheckoutPaymentMethod,
  MASKED_PLATE_SUFFIX,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';

@Injectable()
export class VehicleCheckinRepository {
  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @InjectRepository(ParkingSession)
    private readonly parkingSessionRepository: Repository<ParkingSession>,
    @InjectRepository(RfidCard)
    private readonly rfidCardRepository: Repository<RfidCard>,
    @InjectRepository(CameraConfig)
    private readonly cameraConfigRepository: Repository<CameraConfig>,
    @InjectRepository(Gate)
    private readonly gateRepository: Repository<Gate>,
  ) {}

  confirmGuestPayment(
    referenceCode: string,
    transferAmount: number,
    sepayTransactionId: string,
    sepayRawPayload: Record<string, unknown>,
  ): Promise<ParkingSession | null> {
    return this.settleGuestSession(
      { paymentReferenceCode: referenceCode },
      (session) =>
        new Decimal(session.feeCharged!).equals(transferAmount)
          ? {
              method: PaymentMethod.BANK_TRANSFER,
              referenceCode,
              sepayTransactionId,
              sepayRawPayload,
            }
          : null,
    );
  }

  confirmGuestCashPayment(sessionId: string): Promise<ParkingSession | null> {
    return this.settleGuestSession({ id: sessionId }, () => ({
      method: PaymentMethod.CASH,
    }));
  }

  private settleGuestSession(
    where: FindOptionsWhere<ParkingSession>,
    payment: (session: ParkingSession) => Partial<Transaction> | null,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.manager.transaction(
      async (manager) => {
        const session = await manager.findOne(ParkingSession, {
          where,
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !session ||
          session.status !== CheckinStatus.AWAITING_PAYMENT ||
          session.paymentTransactionId != null ||
          session.feeCharged == null
        )
          return null;
        const details = payment(session);
        if (!details) return null;

        const transaction = await manager.save(
          Transaction,
          manager.create(Transaction, {
            walletId: null,
            userId: session.userId ?? null,
            amount: new Decimal(session.feeCharged).toFixed(2),
            type: TransactionType.PARKING_FEE,
            status: TransactionStatus.SUCCESS,
            ...details,
          }),
        );
        session.paymentTransactionId = transaction.id;
        session.status = CheckinStatus.CHECKED_OUT;
        return manager.save(ParkingSession, session);
      },
    );
  }

  async findLastGuestPaymentMethod(
    normalizedPlate: string,
  ): Promise<PaymentMethod | null> {
    const row = await this.parkingSessionRepository
      .createQueryBuilder('session')
      .innerJoin(Transaction, 'tx', 'tx.id = session.paymentTransactionId')
      .select('tx.method', 'method')
      .where('session.userId IS NULL')
      .andWhere('session.status = :status', {
        status: CheckinStatus.CHECKED_OUT,
      })
      .andWhere(`${plateKeySql('session.entryPlate')} = :normalizedPlate`, {
        normalizedPlate: plateKey(normalizedPlate),
      })
      .orderBy('session.exitTime', 'DESC')
      .limit(1)
      .getRawOne<{ method: PaymentMethod | null }>();
    return row?.method ?? null;
  }

  findVehicleByPlate(plate: string): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({ where: { plate } });
  }

  findVehicleByNormalizedPlateWithOwner(
    normalizedPlate: string,
  ): Promise<Vehicle | null> {
    return this.vehicleRepository
      .createQueryBuilder('vehicle')
      .leftJoinAndSelect('vehicle.user', 'user')
      .where(`${plateKeySql('vehicle.plate')} = :normalizedPlate`, {
        normalizedPlate: plateKey(normalizedPlate),
      })
      .getOne();
  }

  /** Tìm xe theo biển số đã chuẩn hoá - dùng cho check-out thủ công. Xem ghi chú chuẩn hoá ở
   * findVehicleByNormalizedPlateWithOwner phía trên. */
  findVehicleByNormalizedPlate(
    normalizedPlate: string,
  ): Promise<Vehicle | null> {
    return this.vehicleRepository
      .createQueryBuilder('vehicle')
      .where(`${plateKeySql('vehicle.plate')} = :normalizedPlate`, {
        normalizedPlate: plateKey(normalizedPlate),
      })
      .getOne();
  }

  saveVehicle(vehicle: Vehicle): Promise<Vehicle> {
    return this.vehicleRepository.save(vehicle);
  }

  /** Xe của 1 chủ xe, xe mặc định lên đầu rồi tới xe khai báo gần nhất. */
  findVehiclesByUserId(userId: number): Promise<Vehicle[]> {
    return this.vehicleRepository.find({
      where: { userId, isDelete: false },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
  }

  findVehicleByIdForUser(id: number, userId: number): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({
      where: { id, userId, isDelete: false },
    });
  }

  /** Bỏ cờ mặc định ở mọi xe của chủ xe - gọi trước khi đặt xe mặc định mới. */
  async clearDefaultVehicles(userId: number): Promise<void> {
    await this.vehicleRepository.update({ userId }, { isDefault: false });
  }

  /** Các lượt gần nhất của một xe (mới nhất trước) - để bảo vệ xác minh khi có báo mất xe. */
  findRecentSessionsByVehicleId(
    vehicleId: number,
    limit: number,
  ): Promise<ParkingSession[]> {
    return this.parkingSessionRepository.find({
      where: { vehicleId },
      order: { entryTime: 'DESC' },
      take: limit,
    });
  }

  findSessionById(id: string): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({ where: { id } });
  }

  findVehicleById(id: number): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({ where: { id } });
  }

  findActiveSessionByVehicleId(
    vehicleId: number,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: { vehicleId, status: CheckinStatus.CHECKED_IN },
    });
  }

  findActiveSessionByNormalizedPlate(
    normalizedPlate: string,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository
      .createQueryBuilder('session')
      .leftJoinAndSelect('session.vehicle', 'vehicle')
      .leftJoinAndSelect('vehicle.user', 'user')
      .where('session.status = :status', {
        status: CheckinStatus.CHECKED_IN,
      })
      .andWhere(
        `(${plateKeySql('vehicle.plate')} = :normalizedPlate OR ${plateKeySql('session.entryPlate')} = :normalizedPlate)`,
        { normalizedPlate: plateKey(normalizedPlate) },
      )
      .orderBy('session.entryTime', 'DESC')
      .getOne();
  }

  /** Dùng khi webhook SePay báo có chuyển khoản khớp mã tham chiếu QR checkout của khách
   * vãng lai (xem VehicleCheckinService.confirmSepayPayment). */
  findSessionByPaymentReferenceCode(
    code: string,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: { paymentReferenceCode: code },
    });
  }

  saveSession(session: ParkingSession): Promise<ParkingSession> {
    return this.parkingSessionRepository.save(session);
  }

  runInTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.parkingSessionRepository.manager.transaction(work);
  }

  /**
   * Lưu phiên đang đóng trong transaction của khoản phí. Khoá dòng phiên (FOR UPDATE) rồi mới
   * kiểm trạng thái: hai đường ra chạy cùng lúc (quẹt thẻ và bảo vệ bấm tay) xếp hàng ở đây,
   * đường đến sau thấy phiên đã đóng và ném lỗi - transaction huỷ luôn khoản trừ ví của nó.
   */
  async saveClosingSession(
    manager: EntityManager,
    session: ParkingSession,
  ): Promise<ParkingSession> {
    const current = await manager.findOne(ParkingSession, {
      where: { id: session.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!current || current.status !== CheckinStatus.CHECKED_IN) {
      throw new ConflictException(
        VehicleCheckinErrorMessage.SESSION_ALREADY_CLOSED,
      );
    }
    return manager.save(ParkingSession, session);
  }

  // Thẻ chủ đã tự khoá trên app (locked_at) bị cổng coi như không hợp lệ, giống thẻ đã thu hồi
  findActiveCardByUid(cardUid: string): Promise<RfidCard | null> {
    return this.rfidCardRepository.findOne({
      where: { cardUid, isActive: true, lockedAt: IsNull() },
    });
  }

  /** Chủ xe tự khoá thẻ trên app (nghi mất thẻ/mất xe) - thẻ báo mất vĩnh viễn không tính. */
  hasLockedCard(userId: number): Promise<boolean> {
    return this.rfidCardRepository.exists({
      where: { userId, isActive: true, lockedAt: Not(IsNull()) },
    });
  }

  findCardByUid(cardUid: string): Promise<RfidCard | null> {
    return this.rfidCardRepository.findOne({ where: { cardUid } });
  }

  /** Lấy thẻ kèm thông tin chủ thẻ hiện tại (nếu có) để kiểm tra xung đột khi gán. */
  findCardByUidWithOwner(cardUid: string): Promise<RfidCard | null> {
    return this.rfidCardRepository.findOne({
      where: { cardUid },
      relations: { user: true },
    });
  }

  saveCard(card: RfidCard): Promise<RfidCard> {
    return this.rfidCardRepository.save(card);
  }

  /** Xoá hẳn bản ghi thẻ - dùng cho chức năng "hủy thẻ" (thẻ mất được trả lại, hoặc vô hiệu hoá). */
  async deleteCard(id: string): Promise<void> {
    await this.rfidCardRepository.delete(id);
  }

  /** Vô hiệu hoá các thẻ active khác của cùng 1 người, giữ lại đúng thẻ vừa gán. */
  async deactivateOtherActiveCards(
    userId: number,
    keepCardId: string,
  ): Promise<void> {
    await this.rfidCardRepository
      .createQueryBuilder()
      .update(RfidCard)
      .set({ isActive: false })
      .where('userId = :userId AND id != :keepCardId AND isActive = true', {
        userId,
        keepCardId,
      })
      .execute();
  }

  async updateEntryConfirmedAt(
    sessionId: string,
    confirmedAt: Date,
  ): Promise<void> {
    await this.parkingSessionRepository.update(sessionId, {
      entryConfirmedAt: confirmedAt,
    });
  }

  async updateExitConfirmedAt(
    sessionId: string,
    confirmedAt: Date,
  ): Promise<void> {
    await this.parkingSessionRepository.update(sessionId, {
      exitConfirmedAt: confirmedAt,
    });
  }

  findCameraByType(type: CameraType): Promise<CameraConfig | null> {
    return this.cameraConfigRepository.findOne({ where: { type } });
  }

  saveCameraConfig(camera: CameraConfig): Promise<CameraConfig> {
    return this.cameraConfigRepository.save(camera);
  }

  /** Có ÍT NHẤT 1 phiên của user đã checkout miễn phí nhờ gói tháng (ACTIVE_PACKAGE) với
   * exitTime rơi trong khoảng [start, end] hay không - dùng cho PaymentService kiểm tra "gói đã
   * được dùng chưa" khi xét điều kiện hoàn tiền (xem checkPackageRefundEligibility). */
  async existsActivePackageCheckoutBetween(
    userId: number,
    start: Date,
    end: Date,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repository =
      manager?.getRepository(ParkingSession) ?? this.parkingSessionRepository;
    const count = await repository.count({
      where: {
        userId,
        checkoutPaymentMethod: CheckoutPaymentMethod.ACTIVE_PACKAGE,
        exitTime: Between(start, end),
      },
    });
    return count > 0;
  }

  /** Danh sách gate còn hoạt động kèm camera vào/ra - dùng cho màn hình gộp checkin/checkout. */
  findAllGatesWithCameras(): Promise<Gate[]> {
    return this.gateRepository.find({
      where: { isActive: true },
      relations: { entryCamera: true, exitCamera: true },
      order: { name: 'ASC' },
    });
  }

  /** Phiên đang checked_in của đúng thẻ RFID này - dùng khi quẹt thẻ lúc RA để biết xe nào cần
   * checkout (khác findActiveSessionByVehicleId vốn tra theo vehicleId từ biển số gõ tay). */
  findActiveSessionByCardUid(cardUid: string): Promise<ParkingSession | null> {
    // Thẻ từng đổi chủ / dữ liệu cũ có thể còn sót nhiều phiên mở - không ORDER BY thì Postgres
    // trả dòng bất kỳ (thường là phiên cũ nhất của chủ trước) và lượt ra bị báo sai biển số
    return this.parkingSessionRepository.findOne({
      where: { cardUid, status: CheckinStatus.CHECKED_IN },
      order: { entryTime: 'DESC' },
    });
  }

  /**
   * Phiên khách vãng lai đang gửi theo biển số: không có tài khoản, có vector khuôn mặt (vào bằng
   * luồng khuôn mặt). Mới nhất trước - trùng biển thì lấy lượt gần nhất.
   */
  findOpenWalkInSessionByPlate(
    normalizedPlate: string,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository
      .createQueryBuilder('session')
      .where('session.status = :status', { status: CheckinStatus.CHECKED_IN })
      .andWhere('session.userId IS NULL')
      .andWhere('session.faceEmbedding IS NOT NULL')
      .andWhere(`${plateKeySql('session.entryPlate')} = :normalizedPlate`, {
        normalizedPlate: plateKey(normalizedPlate),
      })
      .orderBy('session.entryTime', 'DESC')
      .getOne();
  }

  async purgeFaceData(
    exitedBefore: Date,
  ): Promise<{ embeddings: number; images: number }> {
    const embeddings = await this.parkingSessionRepository
      .createQueryBuilder()
      .update(ParkingSession)
      .set({ faceEmbedding: null })
      .where('status != :status', { status: CheckinStatus.CHECKED_IN })
      .andWhere('face_embedding IS NOT NULL')
      .execute();
    const images = await this.parkingSessionRepository
      .createQueryBuilder()
      .update(ParkingSession)
      .set({ entryFaceImage: null, exitFaceImage: null })
      .where('status != :status', { status: CheckinStatus.CHECKED_IN })
      .andWhere('exit_time < :before', { before: exitedBefore })
      .andWhere('(entry_face_image IS NOT NULL OR exit_face_image IS NOT NULL)')
      .execute();
    return {
      embeddings: embeddings.affected ?? 0,
      images: images.affected ?? 0,
    };
  }

  async purgePlateData(
    imagesExitedBefore: Date,
    walkInPlatesExitedBefore: Date,
  ): Promise<{ images: number; plates: number }> {
    const images = await this.parkingSessionRepository
      .createQueryBuilder()
      .update(ParkingSession)
      .set({ entryImage: null, exitImage: null })
      .where('status = :status', { status: CheckinStatus.CHECKED_OUT })
      .andWhere('exit_time < :before', { before: imagesExitedBefore })
      .andWhere('(entry_image IS NOT NULL OR exit_image IS NOT NULL)')
      .execute();
    const plates = await this.parkingSessionRepository
      .createQueryBuilder()
      .update(ParkingSession)
      .set({
        entryPlate: () => `LEFT(entry_plate, 3) || '${MASKED_PLATE_SUFFIX}'`,
        exitPlate: () =>
          `CASE WHEN exit_plate IS NULL THEN NULL ELSE LEFT(exit_plate, 3) || '${MASKED_PLATE_SUFFIX}' END`,
      })
      .where('status = :status', { status: CheckinStatus.CHECKED_OUT })
      .andWhere('user_id IS NULL')
      .andWhere('exit_time < :before', { before: walkInPlatesExitedBefore })
      .andWhere('entry_plate NOT LIKE :masked', {
        masked: `%${MASKED_PLATE_SUFFIX}`,
      })
      .execute();
    return { images: images.affected ?? 0, plates: plates.affected ?? 0 };
  }

  /** Phiên chưa kết thúc (kể cả chờ SePay) đang gắn với thẻ - dùng để chặn 1 thẻ 2 phiên. */
  findOpenSessionByCardUid(cardUid: string): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: {
        cardUid,
        status: In([CheckinStatus.CHECKED_IN, CheckinStatus.AWAITING_PAYMENT]),
      },
      order: { entryTime: 'DESC' },
    });
  }

  /**
   * Xe còn nằm trong bãi: đang gửi + đã tính phí nhưng chờ khách vãng lai chuyển khoản (xe vẫn
   * đứng ở cổng ra, barrier chưa mở).
   */
  countVehiclesInLot(): Promise<number> {
    return this.parkingSessionRepository.count({
      where: {
        status: In([CheckinStatus.CHECKED_IN, CheckinStatus.AWAITING_PAYMENT]),
      },
    });
  }

  findActiveSessions(): Promise<ParkingSession[]> {
    return this.parkingSessionRepository.find({
      where: { status: CheckinStatus.CHECKED_IN },
      order: { entryTime: 'DESC' },
    });
  }

  findSessionHistory(): Promise<ParkingSession[]> {
    return this.parkingSessionRepository.find({
      where: { status: CheckinStatus.CHECKED_OUT },
      order: { exitTime: 'DESC' },
      take: 100, // Giới hạn 100 bản ghi gần nhất
    });
  }

  findActiveGuestSessions(): Promise<ParkingSession[]> {
    // Khách vãng lai có userId = null
    return this.parkingSessionRepository.find({
      where: { status: CheckinStatus.CHECKED_IN, userId: IsNull() },
      order: { entryTime: 'DESC' },
    });
  }

  /**
   * Lượt ra vừa đóng phiên (đã thu phí) mà firmware chưa từng báo barrier đã đóng - dấu hiệu lệnh
   * OPEN bị rơi trên đường tới ESP32, xe vẫn đứng ở cổng ra.
   */
  findRecentUnconfirmedExit(
    userId: number,
    since: Date,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: {
        userId,
        status: CheckinStatus.CHECKED_OUT,
        exitConfirmedAt: IsNull(),
        exitTime: MoreThanOrEqual(since),
      },
      order: { exitTime: 'DESC' },
    });
  }

  /** Xe còn trong bãi từ trước mốc `before` - lâu nhất trước, có giới hạn để cron không đọc cả bảng. */
  findSessionsOpenBefore(
    before: Date,
    limit: number,
  ): Promise<ParkingSession[]> {
    return this.parkingSessionRepository.find({
      where: { status: CheckinStatus.CHECKED_IN, entryTime: LessThan(before) },
      order: { entryTime: 'ASC' },
      take: limit,
    });
  }

  findCurrentSessionByUserId(userId: number): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: { userId, status: CheckinStatus.CHECKED_IN },
      order: { entryTime: 'DESC' },
      relations: { vehicle: true }, // Might need vehicle info
    });
  }

  async findSessionHistoryByUserId(
    userId: number,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: ParkingSession[]; total: number }> {
    const [data, total] = await this.parkingSessionRepository.findAndCount({
      where: { userId, status: CheckinStatus.CHECKED_OUT },
      order: { exitTime: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
      relations: { vehicle: true },
    });
    return { data, total };
  }
}
