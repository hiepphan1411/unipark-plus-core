import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Vehicle } from './vehicle.entity';
import { ParkingSession } from './parking-session.entity';
import { RfidCard } from './rfid-card.entity';
import { CameraConfig } from './camera-config.entity';
import { CheckinStatus, CameraType } from '../util/vehicle-checkin.constants';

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
  ) {}

  findVehicleByPlate(plate: string): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({ where: { plate } });
  }

  /** Tìm xe kèm chủ xe theo biển số đã chuẩn hoá - dùng cho màn giám sát cổng vào để hiển thị
   * "chủ xe đã đăng ký biển số này" khi bảo vệ gõ/sửa biển số (cùng cách chuẩn hoá với
   * findVehicleByNormalizedPlate vì đây cũng là biển số gõ tay/AI, có thể khác định dạng lưu
   * trong DB). */
  findVehicleByNormalizedPlateWithOwner(
    normalizedPlate: string,
  ): Promise<Vehicle | null> {
    return this.vehicleRepository
      .createQueryBuilder('vehicle')
      .leftJoinAndSelect('vehicle.user', 'user')
      .where(
        `UPPER(REGEXP_REPLACE(vehicle.plate, '[^A-Za-z0-9]', '', 'g')) = :normalizedPlate`,
        { normalizedPlate },
      )
      .getOne();
  }

  /** Tìm xe theo biển số đã chuẩn hoá - dùng cho check-out thủ công (nhân viên gõ tay có thể
   * khác định dạng lưu trong DB, vd thiếu dấu "-"/"."). */
  findVehicleByNormalizedPlate(
    normalizedPlate: string,
  ): Promise<Vehicle | null> {
    return this.vehicleRepository
      .createQueryBuilder('vehicle')
      .where(
        `UPPER(REGEXP_REPLACE(vehicle.plate, '[^A-Za-z0-9]', '', 'g')) = :normalizedPlate`,
        { normalizedPlate },
      )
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

  findActiveSessionByVehicleId(
    vehicleId: number,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: { vehicleId, status: CheckinStatus.CHECKED_IN },
    });
  }

  saveSession(session: ParkingSession): Promise<ParkingSession> {
    return this.parkingSessionRepository.save(session);
  }

  findActiveCardByUid(cardUid: string): Promise<RfidCard | null> {
    return this.rfidCardRepository.findOne({
      where: { cardUid, isActive: true },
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

  findCameraByType(type: CameraType): Promise<CameraConfig | null> {
    return this.cameraConfigRepository.findOne({ where: { type } });
  }

  saveCameraConfig(camera: CameraConfig): Promise<CameraConfig> {
    return this.cameraConfigRepository.save(camera);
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
    const { IsNull } = require('typeorm');
    return this.parkingSessionRepository.find({
      where: { status: CheckinStatus.CHECKED_IN, userId: IsNull() },
      order: { entryTime: 'DESC' },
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
