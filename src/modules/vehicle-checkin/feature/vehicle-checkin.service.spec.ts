import type { SepayWebhookPayloadDto } from '../../payment/dto/sepay-webhook-payload.dto';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { PaymentService } from '../../payment/feature/payment.service';
import { PricingService } from '../../config/feature/pricing/pricing.service';
import { MqttService } from '../../../mqtt/mqtt.service';
import { AiRecognitionService } from './ai-recognition.service';
import { CameraCaptureService } from './camera-capture.service';
import { UserRepository } from '../../auth/data-access/user.repository';
import { RfidRecognitionAttemptRepository } from '../data-access/rfid-recognition-attempt.repository';
import { GateMonitorGateway } from './gate-monitor.gateway';
import { ParkingSlotService } from './parking-slot.service';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { ReputationService } from '../../reputation/feature/reputation.service';
import { ReputationEventType } from '../../reputation/util/reputation.constants';
import type { ParkingCharge } from '../../config/feature/pricing/pricing.service';
import { Vehicle } from '../data-access/vehicle.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import {
  CameraType,
  CheckinStatus,
  CheckoutPaymentMethod,
  PhoneTapOutcome,
  VEHICLE_CHECKIN_MQTT_TOPICS,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';
import { UserStatus } from '../../auth/util/auth.constants';
import { InsufficientBalanceException } from '../../payment/exceptions/insufficient-balance.exception';
import { TransactionResponseDto } from '../../payment/dto/transaction-response.dto';
import { GateAuditService } from './gate-audit.service';
import { LostVehicleService } from './lost-vehicle.service';
import { GateOverrideReason } from '../util/gate-audit.constants';
import { NotificationDelivery } from '../../notification/util/notification.constants';
import type { EntityManager } from 'typeorm';
import type { Transaction } from '../../payment/data-access/transaction.entity';

const TEST_OPERATOR = { userId: 99, role: 'security', ipAddress: null };
const TEST_REASON = { reason: GateOverrideReason.PLATE_UNREADABLE };

// Luật nhật ký can thiệp có spec riêng (gate-audit.service.spec.ts) - ở đây chỉ cho qua
// Mặc định không có vụ báo mất nào đang giữ xe
function buildLostVehicleStub() {
  return {
    findActiveHold: jest.fn().mockResolvedValue(null),
    recordBlockedExit: jest.fn().mockResolvedValue(undefined),
  };
}

function buildGateAuditStub() {
  return {
    assertOverrideAllowed: jest.fn().mockResolvedValue(undefined),
    recordOverride: jest.fn().mockResolvedValue({
      id: '1',
      chainSeq: '1',
      operatorName: 'Bảo vệ test',
      reason: GateOverrideReason.PLATE_UNREADABLE,
    }),
    recordEmergencyScan: jest.fn().mockResolvedValue(null),
    notifyOwnerOfManualExit: jest.fn(),
    recordLocalBarrierOpen: jest.fn().mockResolvedValue(undefined),
  };
}

// Đẩy số chỗ trống là việc phụ chạy nền - spec nghiệp vụ vào/ra chỉ cần nó không ném lỗi
const parkingSlotService = {
  publish: jest.fn().mockResolvedValue(undefined),
};

/** Phí trong ngày, không qua đêm. */
function flatCharge(total: number): ParkingCharge {
  return { baseFee: total, overnightPenalty: 0, isOvernight: false, total };
}

function overnightCharge(baseFee = 3000, penalty = 15000): ParkingCharge {
  return {
    baseFee,
    overnightPenalty: penalty,
    isOvernight: true,
    total: baseFee + penalty,
  };
}

function buildSession(overrides: Partial<ParkingSession> = {}): ParkingSession {
  return Object.assign(new ParkingSession(), {
    id: 'sess-1',
    vehicleId: 1,
    userId: null,
    entryTime: new Date('2026-09-20T08:00:00'),
    exitTime: null,
    entryPlate: '51H-123.45',
    exitPlate: null,
    status: CheckinStatus.CHECKED_IN,
    ...overrides,
  });
}

/** Giả lập transaction: callback đóng phiên chạy ngay, như PaymentService làm trong transaction thật. */
const FAKE_MANAGER = {} as EntityManager;
function payingWith(transaction: { id: number }) {
  return async (
    _userId: number,
    _amount: number | string,
    onCommit?: (manager: EntityManager, tx: Transaction) => Promise<void>,
  ): Promise<TransactionResponseDto> => {
    await onCommit?.(FAKE_MANAGER, transaction as unknown as Transaction);
    return transaction as unknown as TransactionResponseDto;
  };
}

/** Thêm 2 hàm transaction của repository, lưu phiên vẫn đi qua mock saveSession sẵn có. */
function withCheckoutTx<R extends object>(repo: R): R {
  const saveSession = (
    repo as { saveSession?: (s: ParkingSession) => Promise<ParkingSession> }
  ).saveSession;
  return Object.assign(repo, {
    runInTransaction: jest.fn((work: (m: EntityManager) => Promise<unknown>) =>
      work(FAKE_MANAGER),
    ),
    saveClosingSession: jest.fn((_m: EntityManager, session: ParkingSession) =>
      saveSession ? saveSession(session) : Promise.resolve(session),
    ),
  });
}

const NO_BENEFITS = {
  tier: 'IMPROVEMENT',
  label: 'Cần cải thiện',
  feeDiscountPercent: 0,
  packageDiscountPercent: 0,
  debtLimit: 1_000_000,
  requiresGuardApproval: false,
};

describe('VehicleCheckinService.manualCheckoutOverride', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findVehicleByNormalizedPlate'
      | 'findActiveSessionByVehicleId'
      | 'saveSession'
      | 'findSessionByPaymentReferenceCode'
      | 'findActiveCardByUid'
      | 'findCameraByType'
    >
  >;
  let paymentService: jest.Mocked<
    Pick<
      PaymentService,
      | 'hasActivePackage'
      | 'deductFromWallet'
      | 'generateParkingFeeQr'
      | 'recordUnpaidParkingFee'
      | 'getOutstandingParkingDebt'
    >
  >;
  let pricingService: jest.Mocked<Pick<PricingService, 'calculateCharge'>>;
  let gateMonitorGateway: jest.Mocked<
    Pick<
      GateMonitorGateway,
      | 'broadcastCheckoutPaymentConfirmed'
      | 'broadcastExitAttempt'
      | 'broadcastFlowEvent'
    >
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  let rfidRecognitionAttemptRepository: jest.Mocked<
    Pick<
      RfidRecognitionAttemptRepository,
      'getLastImage' | 'clear' | 'getExitScanImage' | 'clearExitScanImage'
    >
  >;
  let userRepository: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let reputationService: jest.Mocked<
    Pick<
      ReputationService,
      'ghiNhanSuKien' | 'getBenefits' | 'awardCleanCheckout'
    >
  >;

  beforeEach(() => {
    repo = {
      findVehicleByNormalizedPlate: jest.fn(),
      findActiveSessionByVehicleId: jest.fn(),
      saveSession: jest.fn(),
      findSessionByPaymentReferenceCode: jest.fn(),
      findActiveCardByUid: jest.fn(),
      findCameraByType: jest.fn().mockResolvedValue(null),
    };
    paymentService = {
      hasActivePackage: jest.fn(),
      deductFromWallet: jest.fn(),
      generateParkingFeeQr: jest.fn(),
      recordUnpaidParkingFee: jest.fn(),
      getOutstandingParkingDebt: jest.fn().mockResolvedValue(0),
    };
    pricingService = { calculateCharge: jest.fn() };
    gateMonitorGateway = {
      broadcastCheckoutPaymentConfirmed: jest.fn(),
      broadcastExitAttempt: jest.fn(),
      broadcastFlowEvent: jest.fn(),
    };
    mqttService = { publish: jest.fn() };
    rfidRecognitionAttemptRepository = {
      getLastImage: jest.fn(),
      clear: jest.fn(),
      getExitScanImage: jest.fn(),
      clearExitScanImage: jest.fn(),
    };
    userRepository = { findById: jest.fn() };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    reputationService = {
      ghiNhanSuKien: jest.fn(),
      getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
      awardCleanCheckout: jest.fn().mockResolvedValue(null),
    };

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      userRepository as unknown as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      rfidRecognitionAttemptRepository as unknown as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      paymentService as unknown as PaymentService,
      pricingService as unknown as PricingService,
      notificationService as unknown as NotificationService,
      reputationService as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('ném NotFoundException khi không tìm thấy xe', async () => {
    repo.findVehicleByNormalizedPlate.mockResolvedValue(null);
    await expect(
      service.manualCheckoutOverride(
        { ...TEST_REASON, plate: '51H-999.99' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('khách vãng lai (userId=null): sinh QR SePay, session chuyển AWAITING_PAYMENT (chưa đóng)', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: null });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    pricingService.calculateCharge.mockResolvedValue(flatCharge(5000));
    paymentService.generateParkingFeeQr.mockResolvedValue({
      qrDataUrl: 'data:image/png;base64,fake',
      emvPayload: 'fake-payload',
    });

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(paymentService.deductFromWallet).not.toHaveBeenCalled();
    expect(paymentService.generateParkingFeeQr).toHaveBeenCalledWith(
      5000,
      expect.any(String),
    );
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.SEPAY_PENDING);
    expect(result.qrCode).toBe('data:image/png;base64,fake');
    expect(result.referenceCode).toEqual(expect.any(String));
    expect(result.feeToBePaid).toBe(5000);
    expect(session.status).toBe(CheckinStatus.AWAITING_PAYMENT);
    expect(session.paymentReferenceCode).toBe(result.referenceCode);
  });

  it('xe đang có báo mất: bảo vệ không cho ra bằng tay được, phiên giữ nguyên', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    const lost = (
      service as unknown as {
        lostVehicleService: ReturnType<typeof buildLostVehicleStub>;
      }
    ).lostVehicleService;
    lost.findActiveHold.mockResolvedValue({ id: 'r1', code: 'BM-0001' });

    await expect(
      service.manualCheckoutOverride(
        { ...TEST_REASON, plate: '51H-123.45' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow('BM-0001');
    expect(lost.recordBlockedExit).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'BM-0001' }),
      'manual',
      expect.objectContaining({ operatorUserId: 99 }),
    );
    expect(repo.saveSession).not.toHaveBeenCalled();
    expect(session.status).toBe(CheckinStatus.CHECKED_IN);
  });

  it('quẹt thẻ mình rồi nhập biển xe người khác: từ chối, không đóng phiên', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42, cardUid: 'CARD-42' });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.findActiveCardByUid.mockResolvedValue(
      Object.assign(new RfidCard(), { cardUid: 'CARD-7', userId: 7 }),
    );

    await expect(
      service.manualCheckoutOverride(
        { ...TEST_REASON, plate: '51H-123.45', cardUid: 'CARD-7' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.saveSession).not.toHaveBeenCalled();
    expect(session.status).toBe(CheckinStatus.CHECKED_IN);
  });

  it('khách có tài khoản, còn gói hiệu lực: miễn phí, không trừ ví', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    pricingService.calculateCharge.mockResolvedValue(flatCharge(0));
    paymentService.hasActivePackage.mockResolvedValue(true);

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(paymentService.deductFromWallet).not.toHaveBeenCalled();
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.ACTIVE_PACKAGE);
    expect(result.feeToBePaid).toBe(0);
    expect(session.status).toBe(CheckinStatus.CHECKED_OUT);
  });

  it('khách có tài khoản, hết gói, ví đủ tiền: trừ ví đúng số fee', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(paymentService.deductFromWallet).toHaveBeenCalledWith(
      42,
      9000,
      expect.any(Function),
    );
    expect(paymentService.recordUnpaidParkingFee).not.toHaveBeenCalled();
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEDUCTED);
    expect(result.feeToBePaid).toBe(9000);
    expect(session.status).toBe(CheckinStatus.CHECKED_OUT);
  });

  it('checkout with exitScanId uses cached emergency image then clears scan cache', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );
    rfidRecognitionAttemptRepository.getExitScanImage.mockResolvedValue(
      'data:image/jpeg;base64,emergency-exit',
    );

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45', exitScanId: 'scan-1' },
      TEST_OPERATOR,
    );

    expect(
      rfidRecognitionAttemptRepository.getExitScanImage,
    ).toHaveBeenCalledWith('scan-1');
    expect(session.exitImage).toBe('data:image/jpeg;base64,emergency-exit');
    expect(
      rfidRecognitionAttemptRepository.getLastImage,
    ).not.toHaveBeenCalled();
    expect(
      rfidRecognitionAttemptRepository.clearExitScanImage,
    ).toHaveBeenCalledWith('scan-1');
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({
        action: 'OPEN',
        source: 'WEB_MANUAL_CHECKOUT',
      }),
    );
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEDUCTED);
  });

  it('khách có tài khoản, ví KHÔNG đủ tiền: ghi nợ và VẪN đóng phiên ngay (không giữ xe)', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockRejectedValue(
      new InsufficientBalanceException(),
    );
    // Giao dịch ghi nợ được gắn vào phiên qua paymentTransactionId
    paymentService.recordUnpaidParkingFee.mockImplementation(
      payingWith({
        id: 77,
      } as TransactionResponseDto),
    );

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(paymentService.recordUnpaidParkingFee).toHaveBeenCalledWith(
      42,
      9000,
      expect.any(Function),
    );
    expect(session.paymentTransactionId).toBe(77);
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEBT);
    expect(result.feeToBePaid).toBe(9000);
    expect(session.status).toBe(CheckinStatus.CHECKED_OUT);
    expect(repo.saveSession).toHaveBeenCalled();
  });

  it('văng lại lỗi khác (không phải InsufficientBalanceException) thay vì nuốt mất', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockRejectedValue(new Error('boom'));

    await expect(
      service.manualCheckoutOverride(
        { ...TEST_REASON, plate: '51H-123.45' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow('boom');
    expect(paymentService.recordUnpaidParkingFee).not.toHaveBeenCalled();
  });

  it('có cardUid: gắn ảnh đã cache, publish lệnh mở barrier cổng ra, báo WebSocket gate:exit-attempt', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    const card = Object.assign(new RfidCard(), {
      cardUid: 'RFID_STD_102',
      userId: 42,
    });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    repo.findActiveCardByUid.mockResolvedValue(card);
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );
    rfidRecognitionAttemptRepository.getLastImage.mockResolvedValue(
      'data:image/jpeg;base64,fake-exit',
    );
    userRepository.findById.mockResolvedValue(
      Object.assign(
        {},
        {
          id: 42,
          fullName: 'A',
          email: 'a@b.c',
          phoneNumber: null,
          isDelete: false,
        },
      ) as any,
    );

    const result = await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45', cardUid: 'RFID_STD_102' },
      TEST_OPERATOR,
    );

    expect(session.exitImage).toBe('data:image/jpeg;base64,fake-exit');
    expect(rfidRecognitionAttemptRepository.clear).toHaveBeenCalledWith(
      'RFID_STD_102',
      'exit',
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'OPEN', cardUid: 'RFID_STD_102' }),
    );
    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ cardUid: 'RFID_STD_102', outcome: 'MATCHED' }),
    );
    expect(result.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEDUCTED);
  });

  it('KHÔNG có cardUid (bảo vệ gõ biển tay): vẫn mở barrier khi đóng phiên và báo gate:exit-attempt để màn giám sát hiện kết quả', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );

    await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(session.exitImage).toBeUndefined();
    // Phiên đã đóng (trừ ví thành công) -> mở barrier cổng ra, payload không kèm cardUid
    expect(mqttService.publish).toHaveBeenCalledTimes(1);
    expect(mqttService.publish.mock.calls[0][1]).not.toHaveProperty('cardUid');
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({
        action: 'OPEN',
        source: 'WEB_MANUAL_CHECKOUT',
      }),
    );
    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ cardUid: null, outcome: 'MATCHED' }),
    );
    expect(rfidRecognitionAttemptRepository.clear).not.toHaveBeenCalled();
  });

  it('đóng phiên của khách có tài khoản: gửi thông báo CHECKOUT_SUCCESS kèm sessionId', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    const session = buildSession({ userId: 42 });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({
        id: 5,
      } as TransactionResponseDto),
    );

    await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(notificationService.send).toHaveBeenCalledTimes(1);
    const [params] = notificationService.send.mock.calls[0];
    expect(params.userId).toBe(42);
    expect(params.type).toBe(NotificationType.CHECKOUT_SUCCESS);
    expect(params.body).toContain('9.000đ');
    // Trừ ví bình thường: lưu hộp thư để đối chiếu, không đáng một push
    expect(params.delivery).toBe(NotificationDelivery.INBOX);
    expect(params.data).toMatchObject({
      sessionId: 'sess-1',
      status: CheckinStatus.CHECKED_OUT,
    });
  });

  it('khách vãng lai chờ SePay (AWAITING_PAYMENT): không gửi thông báo nào', async () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: 1,
      plate: '51H-123.45',
    });
    repo.findVehicleByNormalizedPlate.mockResolvedValue(vehicle);
    repo.findActiveSessionByVehicleId.mockResolvedValue(
      buildSession({ userId: null }),
    );
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    pricingService.calculateCharge.mockResolvedValue(flatCharge(5000));
    paymentService.generateParkingFeeQr.mockResolvedValue({
      qrDataUrl: 'data:image/png;base64,fake',
      emvPayload: 'fake-payload',
    });

    await service.manualCheckoutOverride(
      { ...TEST_REASON, plate: '51H-123.45' },
      TEST_OPERATOR,
    );

    expect(notificationService.send).not.toHaveBeenCalled();
  });
});

describe('VehicleCheckinService.closeSession - phạt qua đêm', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<Pick<VehicleCheckinRepository, 'saveSession'>>;
  let paymentService: jest.Mocked<
    Pick<
      PaymentService,
      | 'hasActivePackage'
      | 'deductFromWallet'
      | 'recordUnpaidParkingFee'
      | 'getOutstandingParkingDebt'
    >
  >;
  let pricingService: jest.Mocked<Pick<PricingService, 'calculateCharge'>>;
  let reputationService: jest.Mocked<
    Pick<
      ReputationService,
      'ghiNhanSuKien' | 'getBenefits' | 'awardCleanCheckout'
    >
  >;

  beforeEach(() => {
    repo = { saveSession: jest.fn((s) => Promise.resolve(s)) };
    paymentService = {
      hasActivePackage: jest.fn().mockResolvedValue(false),
      deductFromWallet: jest.fn(payingWith({ id: 9 })),
      recordUnpaidParkingFee: jest.fn(),
      getOutstandingParkingDebt: jest.fn().mockResolvedValue(0),
    };
    pricingService = { calculateCharge: jest.fn() };
    reputationService = {
      getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
      awardCleanCheckout: jest.fn().mockResolvedValue(null),
      ghiNhanSuKien: jest.fn().mockResolvedValue({
        impactPoints: -3,
        pointsBefore: 100,
        pointsAfter: 97,
      }),
    };
    service = new VehicleCheckinService(
      {} as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      {} as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      {} as GateMonitorGateway,
      paymentService as unknown as PaymentService,
      pricingService as unknown as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      reputationService as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  const close = (session = buildSession({ userId: 42 })) =>
    service.closeSession(session, {
      exitTime: new Date('2026-09-21T07:00:00'),
      exitPlate: '51H-123.45',
    });

  it('qua đêm: trừ ví phí lượt + phạt, lưu khoản phạt, trừ 3 điểm (gửi qua đêm)', async () => {
    pricingService.calculateCharge.mockResolvedValue(overnightCharge());

    const outcome = await close();

    expect(paymentService.deductFromWallet).toHaveBeenCalledWith(
      42,
      18000,
      expect.any(Function),
    );
    expect(outcome.saved.feeToBePaid).toBe(18000);
    expect(outcome.saved.overnightPenalty).toBe('15000.00');
    expect(reputationService.ghiNhanSuKien).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 42,
        loaiSuKien: ReputationEventType.OVERNIGHT_STAY,
      }),
    );
    expect(outcome.reputationPenalty).toEqual({
      points: -3,
      pointsBefore: 100,
      pointsAfter: 97,
    });
  });

  it('có gói tháng mà qua đêm: miễn phí lượt nhưng vẫn thu phạt và trừ điểm', async () => {
    paymentService.hasActivePackage.mockResolvedValue(true);
    pricingService.calculateCharge.mockResolvedValue(overnightCharge());

    const outcome = await close();

    expect(paymentService.deductFromWallet).toHaveBeenCalledWith(
      42,
      15000,
      expect.any(Function),
    );
    expect(outcome.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEDUCTED);
    expect(reputationService.ghiNhanSuKien).toHaveBeenCalled();
  });

  it('trong ngày: chỉ phí lượt, không trừ điểm', async () => {
    pricingService.calculateCharge.mockResolvedValue(flatCharge(3000));

    const outcome = await close();

    expect(paymentService.deductFromWallet).toHaveBeenCalledWith(
      42,
      3000,
      expect.any(Function),
    );
    expect(outcome.saved.overnightPenalty).toBeNull();
    expect(reputationService.ghiNhanSuKien).not.toHaveBeenCalled();
    expect(outcome.reputationPenalty).toBeNull();
  });

  it('ghi điểm lỗi: lượt ra vẫn hoàn tất', async () => {
    pricingService.calculateCharge.mockResolvedValue(overnightCharge());
    reputationService.ghiNhanSuKien.mockRejectedValue(new Error('DB down'));

    const outcome = await close();

    expect(outcome.saved.status).toBe(CheckinStatus.CHECKED_OUT);
    expect(outcome.reputationPenalty).toBeNull();
  });

  it('phiên đã bị lượt khác đóng: lỗi nổi lên từ bên trong transaction trừ ví (tiền được hoàn tác), không cộng/trừ điểm', async () => {
    pricingService.calculateCharge.mockResolvedValue(flatCharge(3000));
    const tracked = withCheckoutTx(repo) as unknown as {
      saveClosingSession: jest.Mock;
    };
    tracked.saveClosingSession.mockRejectedValue(
      new ConflictException(VehicleCheckinErrorMessage.SESSION_ALREADY_CLOSED),
    );

    await expect(close()).rejects.toThrow(ConflictException);

    expect(paymentService.deductFromWallet).toHaveBeenCalledTimes(1);
    expect(paymentService.recordUnpaidParkingFee).not.toHaveBeenCalled();
    expect(reputationService.awardCleanCheckout).not.toHaveBeenCalled();
  });

  it('ví thiếu tiền: ghi nợ và đóng phiên trong cùng một transaction', async () => {
    pricingService.calculateCharge.mockResolvedValue(flatCharge(3000));
    paymentService.deductFromWallet.mockRejectedValue(
      new InsufficientBalanceException(),
    );
    paymentService.recordUnpaidParkingFee.mockImplementation(
      payingWith({ id: 55 }),
    );

    const outcome = await close();

    expect(outcome.paymentMethod).toBe(CheckoutPaymentMethod.WALLET_DEBT);
    expect(outcome.saved.paymentTransactionId).toBe(55);
    expect(outcome.saved.status).toBe(CheckinStatus.CHECKED_OUT);
  });
});

describe('VehicleCheckinService - thanh toán phiên chờ trả tiền', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      'confirmGuestPayment' | 'confirmGuestCashPayment'
    >
  >;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastCheckoutPaymentConfirmed'>
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  const webhook = { id: 9001 } as unknown as SepayWebhookPayloadDto;
  const paidSession = () =>
    buildSession({
      status: CheckinStatus.CHECKED_OUT,
      paymentReferenceCode: 'UP7K9QXZ2B',
      feeToBePaid: 15000,
      exitPlate: '51H-123.45',
    });

  beforeEach(() => {
    repo = {
      confirmGuestPayment: jest.fn(),
      confirmGuestCashPayment: jest.fn(),
    };
    gateMonitorGateway = { broadcastCheckoutPaymentConfirmed: jest.fn() };
    mqttService = { publish: jest.fn() };

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      {} as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      {} as PaymentService,
      {} as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      {
        ghiNhanSuKien: jest.fn(),
        getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
        awardCleanCheckout: jest.fn().mockResolvedValue(null),
      } as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('webhook không khớp phiên hoặc sai số tiền: trả false, không mở barrier', async () => {
    repo.confirmGuestPayment.mockResolvedValue(null);
    await expect(
      service.confirmSepayPayment('UP7K9QXZ2B', 10000, webhook),
    ).resolves.toBe(false);
    expect(repo.confirmGuestPayment).toHaveBeenCalledWith(
      'UP7K9QXZ2B',
      10000,
      '9001',
      webhook,
    );
    expect(mqttService.publish).not.toHaveBeenCalled();
  });

  it('webhook khớp: mở barrier cổng ra và báo màn giám sát', async () => {
    const session = paidSession();
    repo.confirmGuestPayment.mockResolvedValue(session);

    await expect(
      service.confirmSepayPayment('UP7K9QXZ2B', 15000, webhook),
    ).resolves.toBe(true);

    expect(mqttService.publish).toHaveBeenCalledWith(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
      expect.objectContaining({
        action: 'OPEN',
        sessionId: session.id,
        plate: '51H-123.45',
        source: 'SEPAY_CONFIRMED',
      }),
    );
    expect(
      gateMonitorGateway.broadcastCheckoutPaymentConfirmed,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: session.id,
        referenceCode: 'UP7K9QXZ2B',
        exitPlate: '51H-123.45',
      }),
    );
  });

  it('thu tiền mặt cho phiên không còn chờ thanh toán: báo 409', async () => {
    repo.confirmGuestCashPayment.mockResolvedValue(null);
    await expect(service.confirmCashPayment('42', 7)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mqttService.publish).not.toHaveBeenCalled();
  });

  it('thu tiền mặt: đóng phiên, mở barrier và trả số tiền đã thu', async () => {
    const session = paidSession();
    session.feeCharged = '15000.00';
    repo.confirmGuestCashPayment.mockResolvedValue(session);

    await expect(service.confirmCashPayment(session.id, 7)).resolves.toEqual({
      sessionId: session.id,
      amount: 15000,
      referenceCode: 'UP7K9QXZ2B',
    });
    expect(mqttService.publish).toHaveBeenCalledWith(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
      expect.objectContaining({ action: 'OPEN', sessionId: session.id }),
    );
  });
});

describe('VehicleCheckinService.handleExitEmergencyScan', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      'findCameraByType' | 'findActiveSessionByNormalizedPlate' | 'saveSession'
    >
  >;
  let userRepository: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let aiRecognitionService: jest.Mocked<
    Pick<AiRecognitionService, 'recognizePlate'>
  >;
  let cameraCaptureService: jest.Mocked<
    Pick<CameraCaptureService, 'capturePhoto'>
  >;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastExitAttempt'>
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  let paymentService: jest.Mocked<
    Pick<PaymentService, 'hasActivePackage' | 'deductFromWallet'>
  >;
  let pricingService: jest.Mocked<Pick<PricingService, 'calculateCharge'>>;

  beforeEach(() => {
    repo = {
      findCameraByType: jest.fn(),
      findActiveSessionByNormalizedPlate: jest.fn(),
      saveSession: jest.fn(async (session) => session),
    };
    userRepository = { findById: jest.fn() };
    aiRecognitionService = { recognizePlate: jest.fn() };
    cameraCaptureService = { capturePhoto: jest.fn() };
    gateMonitorGateway = { broadcastExitAttempt: jest.fn() };
    mqttService = { publish: jest.fn() };
    paymentService = {
      hasActivePackage: jest.fn().mockResolvedValue(false),
      deductFromWallet: jest.fn(payingWith({ id: 321 })),
    };
    pricingService = {
      calculateCharge: jest.fn().mockResolvedValue({
        baseFee: 3000,
        overnightPenalty: 0,
        isOvernight: false,
        total: 3000,
      }),
    };

    repo.findCameraByType.mockResolvedValue({
      ipCamera: 'http://localhost:9092/capture',
    } as any);
    cameraCaptureService.capturePhoto.mockResolvedValue(
      Buffer.from('fake-jpeg'),
    );

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      aiRecognitionService as unknown as AiRecognitionService,
      cameraCaptureService as unknown as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      userRepository as unknown as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      paymentService as unknown as PaymentService,
      pricingService as unknown as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      {
        ghiNhanSuKien: jest.fn(),
        getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
        awardCleanCheckout: jest.fn().mockResolvedValue(null),
      } as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('AI success: checks out active session and opens exit barrier when payment can close now', async () => {
    const session = Object.assign(new ParkingSession(), {
      id: 'session-exit-1',
      vehicleId: 1,
      userId: 10,
      entryTime: new Date('2026-09-20T08:00:00+07:00'),
      entryPlate: '51H-123.45',
      status: CheckinStatus.CHECKED_IN,
      cardUid: null,
    });
    repo.findActiveSessionByNormalizedPlate.mockResolvedValue(session);
    userRepository.findById.mockResolvedValue({
      id: 10,
      fullName: 'Nguyen Van A',
      email: 'a@example.com',
      phoneNumber: null,
      isDelete: false,
    } as any);
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '51H-123.45',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,annotated-exit',
    });

    await service.handleExitEmergencyScan('req-1');

    expect(repo.findCameraByType).toHaveBeenCalledWith(CameraType.EXIT_GATE);
    expect(cameraCaptureService.capturePhoto).toHaveBeenCalledWith(
      'http://localhost:9092/capture',
    );
    expect(aiRecognitionService.recognizePlate).toHaveBeenCalledWith(
      expect.objectContaining({
        buffer: expect.any(Buffer),
        originalname: 'exit-emergency-capture.jpg',
      }),
    );
    expect(repo.findActiveSessionByNormalizedPlate).toHaveBeenCalledWith(
      '51H-123.45',
    );
    expect(paymentService.deductFromWallet).toHaveBeenCalledWith(
      10,
      3000,
      expect.any(Function),
    );
    expect(repo.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'session-exit-1',
        status: CheckinStatus.CHECKED_OUT,
        exitPlate: '51H-123.45',
        checkoutPaymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
      }),
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      VEHICLE_CHECKIN_MQTT_TOPICS.EXIT_BARRIER_COMMAND,
      expect.objectContaining({
        action: 'OPEN',
        sessionId: 'session-exit-1',
        plate: '51H-123.45',
        source: 'EXIT_EMERGENCY_SCAN',
      }),
    );
    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        cardUid: null,
        outcome: 'MATCHED',
        detectedPlate: '51H-123.45',
        exitImage: 'data:image/jpeg;base64,annotated-exit',
        requiresEmergency: false,
        session: expect.objectContaining({
          paymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
          feeToBePaid: 3000,
        }),
      }),
    );
  });

  it('AI low confidence: broadcasts manual intervention and does not open barrier', async () => {
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: false,
      plate_text: null,
      confidence: null,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: null,
    });

    await service.handleExitEmergencyScan('req-2');

    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        cardUid: null,
        outcome: 'AI_LOW_CONFIDENCE',
        detectedPlate: null,
        requiresEmergency: true,
      }),
    );
    expect(mqttService.publish).not.toHaveBeenCalled();
  });
});

describe('VehicleCheckinService.handleExitRfidScanned', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findActiveCardByUid'
      | 'findActiveSessionByCardUid'
      | 'findCurrentSessionByUserId'
      | 'findCameraByType'
      | 'saveSession'
      | 'findRecentUnconfirmedExit'
    >
  >;
  let aiRecognitionService: jest.Mocked<
    Pick<AiRecognitionService, 'recognizePlate'>
  >;
  let cameraCaptureService: jest.Mocked<
    Pick<CameraCaptureService, 'capturePhoto'>
  >;
  let rfidRecognitionAttemptRepository: jest.Mocked<
    Pick<RfidRecognitionAttemptRepository, 'registerFailure' | 'clear'>
  >;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastExitAttempt' | 'broadcastFlowEvent'>
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  let paymentService: jest.Mocked<
    Pick<PaymentService, 'hasActivePackage' | 'deductFromWallet'>
  >;
  let pricingService: jest.Mocked<Pick<PricingService, 'calculateCharge'>>;
  let userRepository: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let reputationService: jest.Mocked<
    Pick<
      ReputationService,
      'ghiNhanSuKien' | 'getBenefits' | 'awardCleanCheckout'
    >
  >;

  const card = Object.assign(new RfidCard(), {
    cardUid: 'RFID_STD_102',
    userId: 42,
    isActive: true,
  });

  beforeEach(() => {
    repo = {
      findActiveCardByUid: jest.fn(),
      findActiveSessionByCardUid: jest.fn(),
      findCurrentSessionByUserId: jest.fn().mockResolvedValue(null),
      findCameraByType: jest.fn(),
      saveSession: jest.fn(),
      findRecentUnconfirmedExit: jest.fn().mockResolvedValue(null),
    };
    aiRecognitionService = { recognizePlate: jest.fn() };
    cameraCaptureService = { capturePhoto: jest.fn() };
    rfidRecognitionAttemptRepository = {
      registerFailure: jest.fn(),
      clear: jest.fn(),
    };
    gateMonitorGateway = {
      broadcastExitAttempt: jest.fn(),
      broadcastFlowEvent: jest.fn(),
    };
    mqttService = { publish: jest.fn() };
    paymentService = {
      hasActivePackage: jest.fn(),
      deductFromWallet: jest.fn(),
    };
    pricingService = { calculateCharge: jest.fn() };
    userRepository = { findById: jest.fn() };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    reputationService = {
      ghiNhanSuKien: jest.fn(),
      getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
      awardCleanCheckout: jest.fn().mockResolvedValue(null),
    };
    userRepository.findById.mockResolvedValue({
      id: 42,
      fullName: 'A',
      email: 'a@b.c',
      phoneNumber: null,
      isDelete: false,
      status: UserStatus.ACTIVE,
    } as any);

    repo.findCameraByType.mockResolvedValue({
      ipCamera: 'http://localhost:9092/capture',
    } as any);
    cameraCaptureService.capturePhoto.mockResolvedValue(
      Buffer.from('fake-jpeg'),
    );

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      aiRecognitionService as unknown as AiRecognitionService,
      cameraCaptureService as unknown as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      userRepository as unknown as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      rfidRecognitionAttemptRepository as unknown as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      paymentService as unknown as PaymentService,
      pricingService as unknown as PricingService,
      notificationService as unknown as NotificationService,
      reputationService as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('vừa đóng phiên mà barrier chưa báo đã đóng (lệnh OPEN bị rơi): chạm lại -> gửi lại OPEN cho đúng phiên, KHÔNG thu phí lần hai', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findRecentUnconfirmedExit.mockResolvedValue(
      buildSession({
        id: 'sess-out',
        userId: 42,
        status: CheckinStatus.CHECKED_OUT,
        exitPlate: '51H-123.45',
        exitTime: new Date(),
      }),
    );
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '51H12345',
      confidence: 0.95,
    } as any);

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(repo.findRecentUnconfirmedExit).toHaveBeenCalledWith(
      42,
      expect.any(Date),
    );
    expect(paymentService.deductFromWallet).not.toHaveBeenCalled();
    expect(pricingService.calculateCharge).not.toHaveBeenCalled();
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({
        action: 'OPEN',
        sessionId: 'sess-out',
        source: 'EXIT_RESEND_LOST_COMMAND',
      }),
    );
    expect(mqttService.publish).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'DENY' }),
    );
  });

  it('vừa đóng phiên nhưng camera thấy biển khác: không gửi lại OPEN, DENY như không có phiên', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findRecentUnconfirmedExit.mockResolvedValue(
      buildSession({
        id: 'sess-out',
        userId: 42,
        status: CheckinStatus.CHECKED_OUT,
        exitPlate: '51H-123.45',
        exitTime: new Date(),
      }),
    );
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '59X99999',
      confidence: 0.95,
    } as any);

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(mqttService.publish).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'OPEN' }),
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'DENY', reason: 'SESSION_NOT_FOUND' }),
    );
  });

  it('không có thẻ active: dừng ngay, không gọi camera', async () => {
    repo.findActiveCardByUid.mockResolvedValue(null);
    await service.handleExitRfidScanned('KHONG_TON_TAI');
    expect(repo.findActiveSessionByCardUid).not.toHaveBeenCalled();
    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'DENY', reason: 'CARD_NOT_FOUND' }),
    );
  });

  it('thẻ hợp lệ nhưng không có phiên đang mở: dừng, không gọi camera', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    await service.handleExitRfidScanned('RFID_STD_102');
    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(gateMonitorGateway.broadcastFlowEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'exit',
        kind: 'step',
        step: 'SESSION',
        status: 'error',
      }),
    );
  });

  it('UID dạng PHONE-... gửi qua MQTT: coi là thẻ lạ, không tra DB, DENY', async () => {
    await service.handleExitRfidScanned('PHONE-42');
    expect(repo.findActiveCardByUid).not.toHaveBeenCalled();
    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'DENY', reason: 'CARD_NOT_FOUND' }),
    );
  });

  it('vào bằng điện thoại, ra bằng thẻ của chính chủ: lấy phiên của tài khoản', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42, cardUid: 'PHONE-42' }),
    );
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '29A-999.99',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake',
    });

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(repo.findCurrentSessionByUserId).toHaveBeenCalledWith(42);
    expect(cameraCaptureService.capturePhoto).toHaveBeenCalled();
  });

  it('bảo vệ nhập biển số lúc vào (không thẻ), ra bằng thẻ của chính chủ: lấy phiên của tài khoản', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42, cardUid: null }),
    );
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '29A-999.99',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake',
    });

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(cameraCaptureService.capturePhoto).toHaveBeenCalled();
  });

  it('thẻ thật không ra hộ phiên vào bằng thẻ khác của tài khoản', async () => {
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42, cardUid: 'RFID_KHAC' }),
    );

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'DENY', reason: 'SESSION_NOT_FOUND' }),
    );
  });

  it('điện thoại chạm đầu đọc làn ra: lấy phiên của tài khoản, mở barrier, không HOLD', async () => {
    const session = buildSession({
      userId: 42,
      entryPlate: '51H-123.45',
      cardUid: 'RFID_STD_102',
    });
    repo.findActiveSessionByCardUid.mockResolvedValue(null);
    repo.findCurrentSessionByUserId.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '51H-123.45',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake-exit',
    });
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );

    const result = await service.handlePhoneAtGate('exit', 42, 'HCE-3F9A1C07');

    expect(result.outcome).toBe(PhoneTapOutcome.MATCHED);
    expect(result.session?.status).toBe(CheckinStatus.CHECKED_OUT);
    expect(result.checkout?.paymentMethod).toBe(
      CheckoutPaymentMethod.WALLET_DEDUCTED,
    );
    expect(repo.findActiveCardByUid).not.toHaveBeenCalled();
    const commands = mqttService.publish.mock.calls.map(
      ([, payload]) => payload as { action: string; cardUid?: string },
    );
    expect(commands).not.toContainEqual(
      expect.objectContaining({ action: 'HOLD' }),
    );
    expect(commands).toContainEqual(
      expect.objectContaining({ action: 'OPEN', cardUid: 'PHONE-42' }),
    );
    expect(rfidRecognitionAttemptRepository.clear).toHaveBeenCalledWith(
      'PHONE-42',
      'exit',
    );
  });

  it('điện thoại của tài khoản bị khoá: ACCOUNT_INVALID, DENY, không chụp ảnh', async () => {
    userRepository.findById.mockResolvedValue({
      id: 42,
      isDelete: false,
      status: UserStatus.LOCKED,
    } as any);

    const result = await service.handlePhoneAtGate('exit', 42, 'HCE-3F9A1C07');

    expect(result.outcome).toBe(PhoneTapOutcome.ACCOUNT_INVALID);
    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    // DENY mang đúng UID firmware đang chờ để cổng về rảnh
    expect(mqttService.publish).toHaveBeenLastCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({
        action: 'DENY',
        cardUid: 'HCE-3F9A1C07',
        reason: 'ACCOUNT_INVALID',
      }),
    );
  });

  it('điện thoại chạm, AI đọc sai biển: trả PLATE_MISMATCH kèm số lần thử', async () => {
    repo.findActiveSessionByCardUid.mockResolvedValue(
      buildSession({ userId: 42, cardUid: 'PHONE-42' }),
    );
    rfidRecognitionAttemptRepository.registerFailure.mockResolvedValue(2);
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '29A-999.99',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake',
    });

    const result = await service.handlePhoneAtGate('exit', 42, 'HCE-3F9A1C07');

    expect(result).toMatchObject({
      outcome: PhoneTapOutcome.PLATE_MISMATCH,
      attemptCount: 2,
      detectedPlate: '29A-999.99',
    });
    expect(repo.saveSession).not.toHaveBeenCalled();
  });

  it('biển số AI đọc được KHÔNG khớp entryPlate của phiên: PLATE_MISMATCH, không đóng phiên', async () => {
    const session = buildSession({ userId: 42, entryPlate: '51H-123.45' });
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(session);
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '29A-999.99',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake',
    });

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(repo.saveSession).not.toHaveBeenCalled();
    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'PLATE_MISMATCH' }),
    );
  });

  describe('xác nhận lại biển cổng ra', () => {
    const reading = (plate: string) => ({
      success: true,
      plate_text: plate,
      confidence: 0.9999,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: null,
    });

    beforeEach(() => {
      repo.findActiveCardByUid.mockResolvedValue(card);
      repo.findActiveSessionByCardUid.mockResolvedValue(
        buildSession({ userId: 42, entryPlate: '51H-123.45' }),
      );
      repo.saveSession.mockImplementation(async (session) => session);
      rfidRecognitionAttemptRepository.registerFailure.mockResolvedValue(1);
      cameraCaptureService.capturePhoto
        .mockResolvedValueOnce(Buffer.from('first'))
        .mockResolvedValueOnce(Buffer.from('second'))
        .mockResolvedValueOnce(Buffer.from('third'));
    });

    it.each(['123.45', '51H-123.46'])(
      'đọc lần đầu %s, hai ảnh đúng tiếp theo chỉ thu tiền và mở cổng một lần',
      async (first) => {
        aiRecognitionService.recognizePlate
          .mockResolvedValueOnce(reading(first))
          .mockResolvedValueOnce(reading('51H12345'))
          .mockResolvedValueOnce({
            ...reading('51H-123.45'),
            annotated_image: 'confirmed-exit',
          });
        paymentService.hasActivePackage.mockResolvedValue(false);
        pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
        paymentService.deductFromWallet.mockImplementation(
          payingWith({} as TransactionResponseDto),
        );

        await service.handleExitRfidScanned('RFID_STD_102');

        expect(cameraCaptureService.capturePhoto).toHaveBeenCalledTimes(3);
        expect(paymentService.deductFromWallet).toHaveBeenCalledTimes(1);
        expect(repo.saveSession).toHaveBeenCalledTimes(1);
        expect(repo.saveSession).toHaveBeenCalledWith(
          expect.objectContaining({ exitImage: 'confirmed-exit' }),
        );
        expect(
          rfidRecognitionAttemptRepository.registerFailure,
        ).not.toHaveBeenCalled();
        expect(mqttService.publish).toHaveBeenCalledTimes(1);
        expect(mqttService.publish).toHaveBeenCalledWith(
          'unipark/gate/exit/barrier/command',
          expect.objectContaining({ action: 'OPEN' }),
        );
      },
    );

    it.each(['camera', 'timeout', 'conflict'])(
      'lỗi %s khi đọc lại chỉ ghi một lần thất bại và giữ phiên mở',
      async (failure) => {
        aiRecognitionService.recognizePlate
          .mockResolvedValueOnce(reading('123.45'))
          .mockResolvedValueOnce(reading('51H12345'));
        if (failure === 'camera') {
          cameraCaptureService.capturePhoto
            .mockReset()
            .mockResolvedValueOnce(Buffer.from('first'))
            .mockResolvedValueOnce(null);
        } else if (failure === 'timeout') {
          aiRecognitionService.recognizePlate.mockRejectedValueOnce(
            new Error('timeout'),
          );
        } else {
          aiRecognitionService.recognizePlate.mockResolvedValueOnce(
            reading('51H12346'),
          );
        }
        await service.handleExitRfidScanned('RFID_STD_102');
        expect(
          rfidRecognitionAttemptRepository.registerFailure,
        ).toHaveBeenCalledTimes(1);
        expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
          expect.objectContaining({
            outcome: 'AI_LOW_CONFIDENCE',
            attemptCount: 1,
          }),
        );
        expect(repo.saveSession).not.toHaveBeenCalled();
        expect(paymentService.deductFromWallet).not.toHaveBeenCalled();
        expect(mqttService.publish).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ action: 'OPEN' }),
        );
      },
    );
  });

  it('biển số khớp entryPlate: gọi resolveCheckoutFee, lưu exitImage, publish mở barrier, báo MATCHED', async () => {
    const session = buildSession({ userId: 42, entryPlate: '51H-123.45' });
    repo.findActiveCardByUid.mockResolvedValue(card);
    repo.findActiveSessionByCardUid.mockResolvedValue(session);
    repo.saveSession.mockImplementation((s) => Promise.resolve(s));
    aiRecognitionService.recognizePlate.mockResolvedValue({
      success: true,
      plate_text: '51H-123.45',
      confidence: 0.95,
      detection: null,
      processing_time_ms: 100,
      message: null,
      annotated_image: 'data:image/jpeg;base64,fake-exit',
    });
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(9000));
    paymentService.deductFromWallet.mockImplementation(
      payingWith({} as TransactionResponseDto),
    );

    await service.handleExitRfidScanned('RFID_STD_102');

    expect(session.exitImage).toBe('data:image/jpeg;base64,fake-exit');
    expect(cameraCaptureService.capturePhoto).toHaveBeenCalledTimes(1);
    expect(session.status).toBe(CheckinStatus.CHECKED_OUT);
    expect(rfidRecognitionAttemptRepository.clear).toHaveBeenCalledWith(
      'RFID_STD_102',
      'exit',
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/exit/barrier/command',
      expect.objectContaining({ action: 'OPEN', cardUid: 'RFID_STD_102' }),
    );
    expect(gateMonitorGateway.broadcastExitAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'MATCHED',
        session: expect.objectContaining({
          feeToBePaid: 9000,
          charge: expect.objectContaining({ baseFee: 9000 }),
          coveredByPackage: false,
          reputationPenalty: null,
        }),
      }),
    );
    // Tiến trình phát đủ các bước tính phí/uy tín/thông báo như trang test luồng
    const steps = gateMonitorGateway.broadcastFlowEvent.mock.calls
      .map(([event]) => event)
      .filter((event) => event.kind === 'step')
      .map((event) => event.step);
    expect(steps).toEqual(
      expect.arrayContaining([
        'CARD',
        'SESSION',
        'AI',
        'MATCH',
        'PRICING',
        'PACKAGE',
        'PAYMENT',
        'SAVE',
        'REPUTATION',
        'NOTIFY',
        'BARRIER',
      ]),
    );
  });
});

describe('VehicleCheckinService - chặn vào: 1 thẻ 1 phiên, 1 tài khoản 1 xe', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findActiveCardByUid'
      | 'findOpenSessionByCardUid'
      | 'findCurrentSessionByUserId'
      | 'findVehiclesByUserId'
      | 'findCameraByType'
    >
  >;
  let cameraCaptureService: jest.Mocked<
    Pick<CameraCaptureService, 'capturePhoto'>
  >;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastEntryAttempt' | 'broadcastFlowEvent'>
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;
  let aiRecognitionService: jest.Mocked<
    Pick<AiRecognitionService, 'recognizePlate'>
  >;

  const card = Object.assign(new RfidCard(), {
    cardUid: 'RFID_STD_102',
    userId: 42,
    isActive: true,
  });
  const parked = buildSession({
    id: 'sess-9',
    userId: 42,
    entryPlate: '51H-123.45',
  });

  beforeEach(() => {
    repo = {
      findActiveCardByUid: jest.fn().mockResolvedValue(card),
      findOpenSessionByCardUid: jest.fn().mockResolvedValue(null),
      findCurrentSessionByUserId: jest.fn().mockResolvedValue(parked),
      findVehiclesByUserId: jest.fn(),
      findCameraByType: jest.fn(),
    };
    cameraCaptureService = { capturePhoto: jest.fn() };
    gateMonitorGateway = {
      broadcastEntryAttempt: jest.fn(),
      broadcastFlowEvent: jest.fn(),
    };
    mqttService = { publish: jest.fn() };
    aiRecognitionService = { recognizePlate: jest.fn() };

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      aiRecognitionService as unknown as AiRecognitionService,
      cameraCaptureService as unknown as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      {
        findById: jest.fn().mockResolvedValue({
          id: 42,
          fullName: 'A',
          email: 'a@b.c',
          phoneNumber: null,
          isDelete: false,
          status: UserStatus.ACTIVE,
        }),
      } as unknown as UserRepository,
      {
        get: jest.fn((key: string) =>
          key === 'AI_MIN_PLATE_CONFIDENCE' ? 0.8 : undefined,
        ),
      } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      {} as PaymentService,
      {} as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      {
        getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
        awardCleanCheckout: jest.fn().mockResolvedValue(null),
      } as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('quẹt thẻ: không chụp ảnh, báo ALREADY_PARKED kèm phiên đang mở và DENY cho firmware', async () => {
    await service.handleRfidScanned('RFID_STD_102');

    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(gateMonitorGateway.broadcastEntryAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'ALREADY_PARKED',
        activeSession: expect.objectContaining({
          id: 'sess-9',
          entryPlate: '51H-123.45',
        }),
        blockedBy: 'ACCOUNT',
      }),
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/entry/barrier/command',
      expect.objectContaining({ action: 'DENY', reason: 'ALREADY_PARKED' }),
    );
    expect(mqttService.publish).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'OPEN' }),
    );
  });

  it('điện thoại chạm đầu đọc làn vào khi đang có xe: ALREADY_PARKED kèm phiên đang gửi', async () => {
    const result = await service.handlePhoneAtGate('entry', 42, 'HCE-3F9A1C07');

    expect(result.outcome).toBe(PhoneTapOutcome.ALREADY_PARKED);
    expect(result.session?.id).toBe('sess-9');
    expect(repo.findOpenSessionByCardUid).toHaveBeenCalledWith('PHONE-42');
    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(mqttService.publish).toHaveBeenLastCalledWith(
      'unipark/gate/entry/barrier/command',
      expect.objectContaining({
        action: 'DENY',
        cardUid: 'HCE-3F9A1C07',
        reason: 'ALREADY_PARKED',
      }),
    );
  });

  it('bảo vệ xác nhận tay: ném ConflictException, không mở phiên', async () => {
    await expect(
      service.manualCheckinOverride(
        { ...TEST_REASON, cardUid: 'RFID_STD_102', plate: '51H-123.45' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow(ConflictException);
    expect(repo.findVehiclesByUserId).not.toHaveBeenCalled();
    expect(mqttService.publish).not.toHaveBeenCalled();
  });

  it('thẻ còn phiên mở (của chủ thẻ trước) dù tài khoản hiện tại không có xe: vẫn chặn theo thẻ', async () => {
    repo.findCurrentSessionByUserId.mockResolvedValue(null);
    repo.findOpenSessionByCardUid.mockResolvedValue(
      buildSession({ id: 'sess-old', userId: 3, entryPlate: '29-Y3036.58' }),
    );

    await service.handleRfidScanned('RFID_STD_102');

    expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
    expect(gateMonitorGateway.broadcastEntryAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'ALREADY_PARKED',
        blockedBy: 'CARD',
        activeSession: expect.objectContaining({ id: 'sess-old' }),
      }),
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      'unipark/gate/entry/barrier/command',
      expect.objectContaining({ action: 'DENY' }),
    );
  });

  describe('lệnh OPEN lượt vào bị rơi (phiên vừa mở, barrier chưa báo CLOSED)', () => {
    const justOpened = () =>
      buildSession({
        id: 'sess-new',
        userId: 42,
        cardUid: 'RFID_STD_102',
        entryPlate: '51H-123.45',
        entryTime: new Date(),
        entryConfirmedAt: null,
      });

    beforeEach(() => {
      repo.findOpenSessionByCardUid.mockResolvedValue(justOpened());
      repo.findCameraByType.mockResolvedValue({
        ipCamera: 'http://cam/capture',
      } as any);
      cameraCaptureService.capturePhoto.mockResolvedValue(Buffer.from('jpeg'));
    });

    it('chạm lại, camera thấy đúng biển: gửi lại OPEN của chính phiên đó, không mở phiên mới', async () => {
      aiRecognitionService.recognizePlate.mockResolvedValue({
        success: true,
        plate_text: '51H12345',
        confidence: 0.93,
      } as any);

      await service.handleRfidScanned('RFID_STD_102');

      expect(mqttService.publish).toHaveBeenCalledWith(
        'unipark/gate/entry/barrier/command',
        expect.objectContaining({
          action: 'OPEN',
          sessionId: 'sess-new',
          source: 'ENTRY_RESEND_LOST_COMMAND',
        }),
      );
      expect(repo.findVehiclesByUserId).not.toHaveBeenCalled();
      expect(gateMonitorGateway.broadcastEntryAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'MATCHED' }),
      );
    });

    it('AI đọc kém tin cậy: vẫn ALREADY_PARKED + DENY như cũ', async () => {
      aiRecognitionService.recognizePlate.mockResolvedValue({
        success: true,
        plate_text: '51H12345',
        confidence: 0.4,
      } as any);

      await service.handleRfidScanned('RFID_STD_102');

      expect(mqttService.publish).toHaveBeenCalledWith(
        'unipark/gate/entry/barrier/command',
        expect.objectContaining({ action: 'DENY', reason: 'ALREADY_PARKED' }),
      );
    });

    it('barrier đã báo CLOSED cho phiên đó (xe đã vào): không gửi lại, không chụp ảnh', async () => {
      repo.findOpenSessionByCardUid.mockResolvedValue(
        Object.assign(justOpened(), { entryConfirmedAt: new Date() }),
      );

      await service.handleRfidScanned('RFID_STD_102');

      expect(cameraCaptureService.capturePhoto).not.toHaveBeenCalled();
      expect(mqttService.publish).toHaveBeenCalledWith(
        'unipark/gate/entry/barrier/command',
        expect.objectContaining({ action: 'DENY', reason: 'ALREADY_PARKED' }),
      );
    });
  });
});

describe('VehicleCheckinService.manualCheckinOverride - chỉ nhập biển số', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findActiveSessionByNormalizedPlate'
      | 'findVehicleByNormalizedPlateWithOwner'
      | 'findCurrentSessionByUserId'
      | 'findCameraByType'
      | 'saveVehicle'
      | 'saveSession'
    >
  >;
  let gateMonitorGateway: jest.Mocked<
    Pick<GateMonitorGateway, 'broadcastEntryAttempt' | 'broadcastFlowEvent'>
  >;
  let mqttService: jest.Mocked<Pick<MqttService, 'publish'>>;

  const owned = Object.assign(new Vehicle(), {
    id: 7,
    plate: '51H-123.45',
    userId: 42,
    user: { id: 42, isDelete: false },
  });

  beforeEach(() => {
    repo = {
      findActiveSessionByNormalizedPlate: jest.fn().mockResolvedValue(null),
      findVehicleByNormalizedPlateWithOwner: jest.fn().mockResolvedValue(null),
      findCurrentSessionByUserId: jest.fn().mockResolvedValue(null),
      findCameraByType: jest.fn().mockResolvedValue(null),
      saveVehicle: jest.fn((vehicle: Vehicle) =>
        Promise.resolve(Object.assign(vehicle, { id: 99 })),
      ),
      saveSession: jest.fn((session: ParkingSession) =>
        Promise.resolve(Object.assign(session, { id: 'sess-new' })),
      ),
    };
    gateMonitorGateway = {
      broadcastEntryAttempt: jest.fn(),
      broadcastFlowEvent: jest.fn(),
    };
    mqttService = { publish: jest.fn() };

    service = new VehicleCheckinService(
      mqttService as unknown as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      {
        findById: jest.fn().mockResolvedValue({
          id: 42,
          fullName: 'A',
          email: 'a@b.c',
          phoneNumber: null,
          isDelete: false,
          status: UserStatus.ACTIVE,
        }),
      } as unknown as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      gateMonitorGateway as unknown as GateMonitorGateway,
      {} as PaymentService,
      {} as PricingService,
      {
        send: jest.fn().mockResolvedValue(undefined),
      } as unknown as NotificationService,
      {
        getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
        awardCleanCheckout: jest.fn().mockResolvedValue(null),
      } as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('xe đã đăng ký: gắn phiên cho chủ xe, không có thẻ, vẫn mở barrier và báo màn giám sát', async () => {
    repo.findVehicleByNormalizedPlateWithOwner.mockResolvedValue(owned);

    const result = await service.manualCheckinOverride(
      { ...TEST_REASON, plate: ' 51h-123.45 ' },
      TEST_OPERATOR,
    );

    expect(result.registeredPlate).toBe('51H-123.45');
    expect(repo.saveVehicle).not.toHaveBeenCalled();
    expect(repo.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        vehicleId: 7,
        userId: 42,
        entryPlate: '51H-123.45',
      }),
    );
    expect(mqttService.publish).toHaveBeenCalledWith(
      VEHICLE_CHECKIN_MQTT_TOPICS.ENTRY_BARRIER_COMMAND,
      expect.objectContaining({ action: 'OPEN', sessionId: 'sess-new' }),
    );
    expect(gateMonitorGateway.broadcastEntryAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ cardUid: null, outcome: 'MATCHED' }),
    );
  });

  it('thẻ bỏ trống hoặc chỉ có khoảng trắng cũng đi nhánh chỉ biển số', async () => {
    await service.manualCheckinOverride(
      { ...TEST_REASON, cardUid: '  ', plate: '59F1-987.65' },
      TEST_OPERATOR,
    );

    expect(repo.saveSession).toHaveBeenCalledTimes(1);
  });

  it('xe chưa đăng ký: tạo xe khách vãng lai, phiên không có chủ', async () => {
    await service.manualCheckinOverride(
      { ...TEST_REASON, plate: '59F1-987.65' },
      TEST_OPERATOR,
    );

    expect(repo.saveVehicle).toHaveBeenCalledWith(
      expect.objectContaining({ plate: '59F1-987.65', userId: null }),
    );
    expect(repo.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ vehicleId: 99, userId: null }),
    );
  });

  it('biển số đang có phiên trong bãi: ném ConflictException, không mở barrier', async () => {
    repo.findActiveSessionByNormalizedPlate.mockResolvedValue(buildSession());

    await expect(
      service.manualCheckinOverride(
        { ...TEST_REASON, plate: '51H-123.45' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow(ConflictException);
    expect(repo.saveSession).not.toHaveBeenCalled();
    expect(mqttService.publish).not.toHaveBeenCalled();
  });

  it('chủ xe đang có xe khác trong bãi: vẫn giữ luật 1 tài khoản 1 xe', async () => {
    repo.findVehicleByNormalizedPlateWithOwner.mockResolvedValue(owned);
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42, entryPlate: '29A-111.11' }),
    );

    await expect(
      service.manualCheckinOverride(
        { ...TEST_REASON, plate: '51H-123.45' },
        TEST_OPERATOR,
      ),
    ).rejects.toThrow(ConflictException);
    expect(repo.saveSession).not.toHaveBeenCalled();
  });
});

describe('VehicleCheckinService.getMyCurrentSession', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<VehicleCheckinRepository, 'findCurrentSessionByUserId'>
  >;
  let paymentService: jest.Mocked<Pick<PaymentService, 'hasActivePackage'>>;
  let pricingService: jest.Mocked<Pick<PricingService, 'calculateCharge'>>;

  beforeEach(() => {
    repo = { findCurrentSessionByUserId: jest.fn() };
    paymentService = { hasActivePackage: jest.fn() };
    pricingService = { calculateCharge: jest.fn() };

    service = new VehicleCheckinService(
      {} as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      withCheckoutTx(repo) as unknown as VehicleCheckinRepository,
      {} as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      {} as GateMonitorGateway,
      paymentService as unknown as PaymentService,
      pricingService as unknown as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      {
        ghiNhanSuKien: jest.fn(),
        getBenefits: jest.fn().mockResolvedValue(NO_BENEFITS),
        awardCleanCheckout: jest.fn().mockResolvedValue(null),
      } as unknown as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('không có xe đang gửi: trả null', async () => {
    repo.findCurrentSessionByUserId.mockResolvedValue(null);
    await expect(service.getMyCurrentSession(42)).resolves.toBeNull();
  });

  it('không có gói: tạm tính phí theo bảng giá tới thời điểm hiện tại', async () => {
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42 }),
    );
    paymentService.hasActivePackage.mockResolvedValue(false);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(4000));

    const result = await service.getMyCurrentSession(42);

    expect(result).toMatchObject({
      estimatedFee: 4000,
      coveredByPackage: false,
    });
  });

  it('còn gói tháng: miễn phí lượt', async () => {
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42 }),
    );
    paymentService.hasActivePackage.mockResolvedValue(true);
    pricingService.calculateCharge.mockResolvedValue(flatCharge(3000));

    const result = await service.getMyCurrentSession(42);

    expect(result).toMatchObject({ estimatedFee: 0, coveredByPackage: true });
  });

  it('còn gói nhưng đã qua đêm: tạm tính vẫn gồm tiền phạt', async () => {
    repo.findCurrentSessionByUserId.mockResolvedValue(
      buildSession({ userId: 42 }),
    );
    paymentService.hasActivePackage.mockResolvedValue(true);
    pricingService.calculateCharge.mockResolvedValue(overnightCharge());

    const result = await service.getMyCurrentSession(42);

    expect(result).toMatchObject({
      estimatedFee: 15000,
      coveredByPackage: true,
    });
  });
});

describe('VehicleCheckinService.registerMyVehicle - bán xe / tranh chấp biển số', () => {
  let service: VehicleCheckinService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findVehicleByPlate'
      | 'findVehiclesByUserId'
      | 'clearDefaultVehicles'
      | 'saveVehicle'
      | 'findActiveSessionByVehicleId'
    >
  >;

  const soldVehicle = () =>
    Object.assign(new Vehicle(), {
      id: 7,
      plate: '59F112345',
      userId: 42,
      isDefault: false,
      isDelete: true,
    });

  beforeEach(() => {
    repo = {
      findVehicleByPlate: jest.fn(),
      findVehiclesByUserId: jest.fn().mockResolvedValue([]),
      clearDefaultVehicles: jest.fn().mockResolvedValue(undefined),
      saveVehicle: jest.fn(async (v: Vehicle) => v),
      findActiveSessionByVehicleId: jest.fn().mockResolvedValue(null),
    };
    service = new VehicleCheckinService(
      {} as MqttService,
      {} as AiRecognitionService,
      {} as CameraCaptureService,
      repo as unknown as VehicleCheckinRepository,
      {} as UserRepository,
      { get: jest.fn() } as unknown as ConfigService,
      {} as RfidRecognitionAttemptRepository,
      {} as GateMonitorGateway,
      {} as PaymentService,
      {} as PricingService,
      { send: jest.fn() } as unknown as NotificationService,
      {} as ReputationService,
      parkingSlotService as unknown as ParkingSlotService,
      buildGateAuditStub() as unknown as GateAuditService,
      buildLostVehicleStub() as unknown as LostVehicleService,
    );
  });

  it('chủ cũ đã gỡ xe (bán xe): người mua khai lại được, xe gắn sang tài khoản mới', async () => {
    repo.findVehicleByPlate.mockResolvedValue(soldVehicle());

    const result = await service.registerMyVehicle(57, { plate: '59F1-12345' });

    expect(repo.saveVehicle).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7, userId: 57, isDelete: false }),
    );
    expect(result.id).toBe(7);
  });

  it('biển vẫn đang gắn tài khoản khác: 409, hướng dẫn mang giấy đăng ký xe tới admin', async () => {
    repo.findVehicleByPlate.mockResolvedValue(
      Object.assign(soldVehicle(), { isDelete: false }),
    );

    await expect(
      service.registerMyVehicle(57, { plate: '59F1-12345' }),
    ).rejects.toThrow(VehicleCheckinErrorMessage.PLATE_ALREADY_REGISTERED);
    expect(repo.saveVehicle).not.toHaveBeenCalled();
  });

  it('xe đã gỡ nhưng còn phiên gửi trong bãi: chưa cho khai lại', async () => {
    repo.findVehicleByPlate.mockResolvedValue(soldVehicle());
    repo.findActiveSessionByVehicleId.mockResolvedValue(
      buildSession({ userId: 42 }),
    );

    await expect(
      service.registerMyVehicle(57, { plate: '59F1-12345' }),
    ).rejects.toThrow(ConflictException);
    expect(repo.saveVehicle).not.toHaveBeenCalled();
  });
});
