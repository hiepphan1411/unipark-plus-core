import { NotFoundException } from '@nestjs/common';
import { PhoneTapService } from './phone-tap.service';
import {
  PhoneGateResult,
  VehicleCheckinService,
} from './vehicle-checkin.service';
import { ParkingSlotService } from './parking-slot.service';
import {
  PhoneTapRecord,
  PhoneTapRepository,
} from '../data-access/phone-tap.repository';
import { ParkingSession } from '../data-access/parking-session.entity';
import {
  CheckinStatus,
  CheckoutPaymentMethod,
  PHONE_HCE_AID,
  PhoneTapOutcome,
} from '../util/vehicle-checkin.constants';

const TOKEN = '3f9a1c07b2d4e8169a0b7c55d1e2f034';
const GATE_UID = 'HCE-3F9A1C07';

function phoneResult(
  overrides: Partial<PhoneGateResult> = {},
): PhoneGateResult {
  return {
    outcome: PhoneTapOutcome.MATCHED,
    attemptCount: 0,
    detectedPlate: null,
    session: null,
    checkout: null,
    ...overrides,
  };
}

function record(overrides: Partial<PhoneTapRecord> = {}): PhoneTapRecord {
  return {
    userId: 42,
    stage: 'WAITING',
    direction: null,
    notice: null,
    result: null,
    ...overrides,
  };
}

describe('PhoneTapService', () => {
  let service: PhoneTapService;
  let repo: jest.Mocked<
    Pick<
      PhoneTapRepository,
      'arm' | 'claim' | 'saveResult' | 'markBusy' | 'getStatus' | 'cancel'
    >
  >;
  let checkin: jest.Mocked<
    Pick<VehicleCheckinService, 'handlePhoneAtGate' | 'rejectPhoneAtGate'>
  >;
  let slots: jest.Mocked<Pick<ParkingSlotService, 'getStatus'>>;

  beforeEach(() => {
    repo = {
      arm: jest.fn().mockResolvedValue(undefined),
      claim: jest.fn().mockResolvedValue(42),
      saveResult: jest.fn().mockResolvedValue(undefined),
      markBusy: jest.fn().mockResolvedValue(undefined),
      getStatus: jest.fn().mockResolvedValue(record()),
      cancel: jest.fn().mockResolvedValue(undefined),
    };
    checkin = {
      handlePhoneAtGate: jest.fn().mockResolvedValue(phoneResult()),
      rejectPhoneAtGate: jest.fn(),
    };
    const freeSlots = { totalSlots: 10, occupiedSlots: 3, availableSlots: 7 };
    slots = { getStatus: jest.fn().mockResolvedValue(freeSlots) };
    service = new PhoneTapService(
      repo as unknown as PhoneTapRepository,
      checkin as unknown as VehicleCheckinService,
      slots as unknown as ParkingSlotService,
    );
  });

  describe('arm', () => {
    it('cấp mã ngẫu nhiên 16 byte, mỗi lần một mã khác, kèm AID cho thẻ giả lập', async () => {
      const first = await service.arm(42);
      const second = await service.arm(42);

      expect(first.token).toMatch(/^[0-9a-f]{32}$/);
      expect(second.token).not.toBe(first.token);
      expect(first.aid).toBe(PHONE_HCE_AID);
      expect(first.ttlSeconds).toBe(60);
      expect(repo.arm).toHaveBeenCalledWith(42, first.token, 60);
    });
  });

  describe('getStatus', () => {
    it('chủ mã xem được trạng thái', async () => {
      repo.getStatus.mockResolvedValue(
        record({ stage: 'PROCESSING', direction: 'entry' }),
      );
      await expect(service.getStatus(42, TOKEN)).resolves.toEqual({
        stage: 'PROCESSING',
        direction: 'entry',
        notice: null,
        result: null,
      });
    });

    it('mã của tài khoản khác: 404 như mã không tồn tại', async () => {
      await expect(service.getStatus(7, TOKEN)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('mã sai định dạng: 404, không tra Redis', async () => {
      await expect(service.getStatus(42, 'abc')).rejects.toThrow(
        NotFoundException,
      );
      expect(repo.getStatus).not.toHaveBeenCalled();
    });
  });

  describe('handleGateTap', () => {
    it('mã không đổi được (giả, đã dùng, hết hạn): báo màn giám sát + DENY, không chạy luồng', async () => {
      repo.claim.mockResolvedValue(null);

      await service.handleGateTap('entry', GATE_UID, TOKEN);

      expect(checkin.rejectPhoneAtGate).toHaveBeenCalledWith(
        'entry',
        GATE_UID,
        expect.any(String),
      );
      expect(checkin.handlePhoneAtGate).not.toHaveBeenCalled();
      expect(repo.saveResult).not.toHaveBeenCalled();
    });

    it('mã sai định dạng: không tra Redis', async () => {
      await service.handleGateTap('entry', GATE_UID, 'not-a-token');
      expect(repo.claim).not.toHaveBeenCalled();
      expect(checkin.rejectPhoneAtGate).toHaveBeenCalled();
    });

    it('chấp nhận mã viết hoa từ firmware', async () => {
      await service.handleGateTap('exit', GATE_UID, TOKEN.toUpperCase());
      expect(repo.claim).toHaveBeenCalledWith(TOKEN, 'exit');
    });

    it('bãi đầy ở làn vào: LOT_FULL, DENY, app nhận kết quả', async () => {
      slots.getStatus.mockResolvedValue({
        totalSlots: 10,
        occupiedSlots: 10,
        availableSlots: 0,
      });

      await service.handleGateTap('entry', GATE_UID, TOKEN);

      expect(checkin.handlePhoneAtGate).not.toHaveBeenCalled();
      expect(checkin.rejectPhoneAtGate).toHaveBeenCalledWith(
        'entry',
        GATE_UID,
        expect.any(String),
        PhoneTapOutcome.LOT_FULL,
      );
      expect(repo.saveResult).toHaveBeenCalledWith(
        TOKEN,
        42,
        'entry',
        expect.objectContaining({ outcome: PhoneTapOutcome.LOT_FULL }),
      );
    });

    it('làn ra không kiểm tra chỗ trống, chạy luồng với đúng tài khoản và UID cổng', async () => {
      await service.handleGateTap('exit', GATE_UID, TOKEN);
      expect(slots.getStatus).not.toHaveBeenCalled();
      expect(checkin.handlePhoneAtGate).toHaveBeenCalledWith(
        'exit',
        42,
        GATE_UID,
      );
    });

    it('ra thành công: lưu kết quả có phí đúng 2 chữ số thập phân', async () => {
      const session = Object.assign(new ParkingSession(), {
        id: 'sess-1',
        entryPlate: '51H-123.45',
        entryTime: new Date('2026-10-10T01:00:00.000Z'),
        exitTime: new Date('2026-10-10T04:15:00.000Z'),
        durationMinutes: 195,
        feeCharged: '6000',
        checkoutPaymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
        status: CheckinStatus.CHECKED_OUT,
      });
      checkin.handlePhoneAtGate.mockResolvedValue(
        phoneResult({
          session,
          detectedPlate: '51H-123.45',
          checkout: { coveredByPackage: false } as PhoneGateResult['checkout'],
        }),
      );

      await service.handleGateTap('exit', GATE_UID, TOKEN);

      const [token, userId, direction, saved] = repo.saveResult.mock.calls[0];
      expect([token, userId, direction]).toEqual([TOKEN, 42, 'exit']);
      expect(saved).toMatchObject({
        outcome: PhoneTapOutcome.MATCHED,
        requiresGuard: false,
        session: {
          plate: '51H-123.45',
          exitTime: '2026-10-10T04:15:00.000Z',
          fee: '6000.00',
          paymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
        },
      });
    });

    it('sai biển lần thứ 3: kết quả báo cần bảo vệ hỗ trợ', async () => {
      checkin.handlePhoneAtGate.mockResolvedValue(
        phoneResult({
          outcome: PhoneTapOutcome.AI_LOW_CONFIDENCE,
          attemptCount: 3,
        }),
      );
      await service.handleGateTap('entry', GATE_UID, TOKEN);
      expect(repo.saveResult).toHaveBeenCalledWith(
        TOKEN,
        42,
        'entry',
        expect.objectContaining({ requiresGuard: true }),
      );
    });

    it('lỗi trước khi vào luồng: vẫn lưu SYSTEM_ERROR để app không treo', async () => {
      slots.getStatus.mockRejectedValue(new Error('DB down'));

      await service.handleGateTap('entry', GATE_UID, TOKEN);

      expect(checkin.rejectPhoneAtGate).toHaveBeenCalledWith(
        'entry',
        GATE_UID,
        expect.any(String),
        PhoneTapOutcome.SYSTEM_ERROR,
      );
      expect(repo.saveResult).toHaveBeenCalledWith(
        TOKEN,
        42,
        'entry',
        expect.objectContaining({ outcome: PhoneTapOutcome.SYSTEM_ERROR }),
      );
    });
  });

  it('làn bận: chỉ ghi chú, không dùng mất mã', async () => {
    await service.markBusy('entry', TOKEN.toUpperCase());
    expect(repo.markBusy).toHaveBeenCalledWith(TOKEN, 'entry');
    expect(repo.claim).not.toHaveBeenCalled();
  });
});
