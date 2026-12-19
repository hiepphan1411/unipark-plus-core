import { randomBytes } from 'crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { PhoneTapRepository } from '../data-access/phone-tap.repository';
import type { GateDirection } from '../dto/gate-monitor-event.dto';
import {
  PhoneTapArmResponseDto,
  PhoneTapResultDto,
  PhoneTapSessionDto,
  PhoneTapStatusDto,
} from '../dto/phone-tap.dto';
import {
  PHONE_HCE_AID,
  PHONE_TAP_TOKEN_TTL_SECONDS,
  PhoneTapOutcome,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';
import { ParkingSlotService } from './parking-slot.service';
import {
  PhoneGateResult,
  VehicleCheckinService,
} from './vehicle-checkin.service';

const GUARD_HELP_AFTER_ATTEMPTS = 3;
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Điện thoại Android làm thẻ ở đầu đọc RFID.
 *
 * Điện thoại phát UID ngẫu nhiên mỗi lần chạm nên không làm thẻ theo UID được. Thay vào đó:
 *  1. Khách bấm "Bắt đầu chạm" - app xin một MÃ LƯỢT CHẠM ngẫu nhiên (arm), dùng một lần, sống
 *     PHONE_TAP_TOKEN_TTL_SECONDS giây, gắn với tài khoản đang đăng nhập.
 *  2. App bật thẻ giả lập (HCE). Chạm đầu đọc: firmware gọi ứng dụng UniPark+ (PHONE_HCE_AID),
 *     nhận mã, gửi lên cùng topic RFID của làn - làn nào thì vào/ra theo làn đó như thẻ.
 *  3. BE đổi mã ra tài khoản (huỷ mã ngay) rồi chạy đúng luồng thẻ qua thẻ ảo PHONE-<userId>.
 *  4. App hỏi kết quả theo mã (getStatus) để hiện ngay trên màn chạm.
 * Mã bị lộ cũng không mở được cổng cho xe khác: barrier chỉ mở khi camera thấy đúng biển số xe
 * của tài khoản đó.
 */
@Injectable()
export class PhoneTapService {
  private readonly logger = new Logger(PhoneTapService.name);

  constructor(
    private readonly phoneTapRepository: PhoneTapRepository,
    private readonly vehicleCheckinService: VehicleCheckinService,
    private readonly parkingSlotService: ParkingSlotService,
  ) {}

  // #region Chuẩn bị chạm (app)
  async arm(userId: number): Promise<PhoneTapArmResponseDto> {
    const token = randomBytes(16).toString('hex');
    await this.phoneTapRepository.arm(
      userId,
      token,
      PHONE_TAP_TOKEN_TTL_SECONDS,
    );
    return {
      token,
      expiresAt: new Date(
        Date.now() + PHONE_TAP_TOKEN_TTL_SECONDS * 1000,
      ).toISOString(),
      ttlSeconds: PHONE_TAP_TOKEN_TTL_SECONDS,
      aid: PHONE_HCE_AID,
    };
  }

  async getStatus(userId: number, token: string): Promise<PhoneTapStatusDto> {
    const record = TOKEN_PATTERN.test(token)
      ? await this.phoneTapRepository.getStatus(token)
      : null;
    // Mã của tài khoản khác cũng trả 404 - không để lộ mã nào đang tồn tại
    if (!record || record.userId !== userId) {
      throw new NotFoundException(
        VehicleCheckinErrorMessage.PHONE_TAP_NOT_FOUND,
      );
    }
    return {
      stage: record.stage,
      direction: record.direction,
      notice: record.notice,
      result: record.result,
    };
  }

  async cancel(userId: number, token: string): Promise<void> {
    if (TOKEN_PATTERN.test(token)) {
      await this.phoneTapRepository.cancel(token, userId);
    }
  }
  // #endregion

  // #region Chạm ở cổng
  /**
   * Đầu đọc RFID của làn vừa nhận mã lượt chạm từ điện thoại (khoá làn đã giữ ở
   * GateEventListenerService). gateUid là UID firmware đang chờ (HCE-...) để DENY khớp đúng lượt.
   */
  async handleGateTap(
    direction: GateDirection,
    gateUid: string,
    rawToken: string,
  ): Promise<void> {
    const token = rawToken.toLowerCase();
    const userId = TOKEN_PATTERN.test(token)
      ? await this.phoneTapRepository.claim(token, direction)
      : null;
    if (userId === null) {
      this.logger.warn(
        `[PHONE TAP] Ma luot cham khong hop le o lan ${direction} (${gateUid})`,
      );
      this.vehicleCheckinService.rejectPhoneAtGate(
        direction,
        gateUid,
        VehicleCheckinErrorMessage.PHONE_TAP_TOKEN_INVALID,
      );
      return;
    }

    let result: PhoneGateResult;
    try {
      result = await this.runTap(direction, userId, gateUid);
    } catch (error) {
      // handlePhoneAtGate tự bắt lỗi luồng; tới đây là lỗi trước đó (vd đọc số chỗ) - app vẫn
      // phải nhận được kết quả, không treo ở "Đang kiểm tra xe"
      this.logger.error(
        `[PHONE TAP] Loi xu ly luot cham tai khoan #${userId}: ${(error as Error).message}`,
      );
      this.vehicleCheckinService.rejectPhoneAtGate(
        direction,
        gateUid,
        VehicleCheckinErrorMessage.PHONE_TAP_FAILED,
        PhoneTapOutcome.SYSTEM_ERROR,
      );
      result = emptyResult(PhoneTapOutcome.SYSTEM_ERROR);
    }
    await this.phoneTapRepository.saveResult(
      token,
      userId,
      direction,
      toResultDto(direction, result),
    );
  }

  /** Làn đang bận: mã giữ nguyên, app nhắc khách chạm lại khi xe trước đã qua. */
  async markBusy(direction: GateDirection, rawToken: string): Promise<void> {
    const token = rawToken.toLowerCase();
    if (TOKEN_PATTERN.test(token)) {
      await this.phoneTapRepository.markBusy(token, direction);
    }
  }

  private async runTap(
    direction: GateDirection,
    userId: number,
    gateUid: string,
  ): Promise<PhoneGateResult> {
    // Firmware tự chặn thẻ khi bãi đầy; với điện thoại thì để BE chặn để app báo rõ lý do
    if (direction === 'entry') {
      const slots = await this.parkingSlotService.getStatus();
      if (slots.availableSlots <= 0) {
        this.vehicleCheckinService.rejectPhoneAtGate(
          direction,
          gateUid,
          VehicleCheckinErrorMessage.LOT_FULL,
          PhoneTapOutcome.LOT_FULL,
        );
        return emptyResult(PhoneTapOutcome.LOT_FULL);
      }
    }
    return this.vehicleCheckinService.handlePhoneAtGate(
      direction,
      userId,
      gateUid,
    );
  }
  // #endregion
}

function emptyResult(outcome: PhoneTapOutcome): PhoneGateResult {
  return {
    outcome,
    attemptCount: 0,
    detectedPlate: null,
    session: null,
    checkout: null,
  };
}

function toResultDto(
  direction: GateDirection,
  result: PhoneGateResult,
): PhoneTapResultDto {
  const { session, checkout } = result;
  const sessionDto: PhoneTapSessionDto | null = session
    ? {
        id: session.id,
        plate: session.entryPlate,
        entryTime: new Date(session.entryTime).toISOString(),
        exitTime: session.exitTime
          ? new Date(session.exitTime).toISOString()
          : null,
        durationMinutes: session.durationMinutes ?? null,
        fee:
          session.feeCharged != null
            ? new Decimal(session.feeCharged).toFixed(2)
            : null,
        paymentMethod: session.checkoutPaymentMethod ?? null,
        coveredByPackage: checkout?.coveredByPackage ?? false,
      }
    : null;
  return {
    outcome: result.outcome,
    direction,
    attemptCount: result.attemptCount,
    requiresGuard: result.attemptCount >= GUARD_HELP_AFTER_ATTEMPTS,
    detectedPlate: result.detectedPlate,
    session: sessionDto,
  };
}
