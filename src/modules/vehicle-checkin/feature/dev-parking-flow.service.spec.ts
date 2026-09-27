import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DevParkingFlowService } from './dev-parking-flow.service';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { AiRecognitionService } from './ai-recognition.service';
import { DevParkingFlowGateway } from './dev-parking-flow.gateway';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { ParkingSession } from '../data-access/parking-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { UserRepository } from '../../auth/data-access/user.repository';
import { PaymentService } from '../../payment/feature/payment.service';
import { ReputationService } from '../../reputation/feature/reputation.service';
import {
  CheckinStatus,
  CheckoutPaymentMethod,
} from '../util/vehicle-checkin.constants';

const image = { buffer: Buffer.from('jpg') } as Express.Multer.File;

function buildSession(overrides: Partial<ParkingSession> = {}): ParkingSession {
  return Object.assign(new ParkingSession(), {
    id: 'sess-1',
    vehicleId: 1,
    userId: 42,
    entryTime: new Date('2026-09-20T20:00:00+07:00'),
    entryPlate: '51H-123.45',
    status: CheckinStatus.CHECKED_IN,
    ...overrides,
  });
}

describe('DevParkingFlowService', () => {
  let service: DevParkingFlowService;
  let config: { get: jest.Mock };
  let checkinService: jest.Mocked<
    Pick<
      VehicleCheckinService,
      'openSession' | 'closeSession' | 'getMinPlateConfidence'
    >
  >;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      'findVehiclesByUserId' | 'findCurrentSessionByUserId'
    >
  >;
  let ai: jest.Mocked<Pick<AiRecognitionService, 'recognizePlate'>>;
  let payment: jest.Mocked<Pick<PaymentService, 'getWallet'>>;
  let gateway: jest.Mocked<Pick<DevParkingFlowGateway, 'emit'>>;

  beforeEach(() => {
    config = { get: jest.fn().mockReturnValue('development') };
    checkinService = {
      openSession: jest.fn((params) =>
        Promise.resolve(buildSession({ entryPlate: params.plate })),
      ),
      closeSession: jest.fn(),
      getMinPlateConfidence: jest.fn().mockReturnValue(0.8),
    };
    repo = {
      findVehiclesByUserId: jest
        .fn()
        .mockResolvedValue([
          Object.assign(new Vehicle(), { id: 1, plate: '51H-123.45' }),
        ]),
      findCurrentSessionByUserId: jest.fn().mockResolvedValue(null),
    };
    ai = {
      recognizePlate: jest.fn().mockResolvedValue({
        success: true,
        plate_text: '51H-123.45',
        confidence: 0.93,
        annotated_image: 'data:image/jpeg;base64,x',
      }),
    };
    payment = { getWallet: jest.fn() };
    gateway = { emit: jest.fn() };

    service = new DevParkingFlowService(
      config as unknown as ConfigService,
      checkinService as unknown as VehicleCheckinService,
      repo as unknown as VehicleCheckinRepository,
      ai as unknown as AiRecognitionService,
      {} as UserRepository,
      payment as unknown as PaymentService,
      {} as ReputationService,
      gateway as unknown as DevParkingFlowGateway,
    );
  });

  it('chặn hẳn ở production', () => {
    config.get.mockReturnValue('production');
    expect(() => service.assertDevEnvironment()).toThrow(ForbiddenException);
  });

  describe('checkin', () => {
    it('đủ điều kiện: mở phiên với giờ vào giả lập, phát sự kiện realtime cho đúng admin', async () => {
      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-1',
        entryTime: '2026-09-20T20:00:00+07:00',
        image,
      });

      expect(result.ok).toBe(true);
      expect(checkinService.openSession).toHaveBeenCalledWith(
        expect.objectContaining({
          vehicleId: 1,
          userId: 42,
          entryTime: new Date('2026-09-20T20:00:00+07:00'),
        }),
      );
      // Mọi sự kiện trả về cũng đã được phát cho admin 7 theo đúng thứ tự
      expect(gateway.emit).toHaveBeenCalledTimes(result.events.length);
      expect(gateway.emit.mock.calls.every(([admin]) => admin === 7)).toBe(
        true,
      );
      const doneSteps = result.events
        .filter((e) => e.kind === 'step' && e.status === 'success')
        .map((e) => (e.kind === 'step' ? e.step : null));
      expect(doneSteps).toEqual(['AI', 'MATCH', 'SESSION']);
    });

    it('AI tin cậy thấp: dừng ở bước AI, không mở phiên', async () => {
      ai.recognizePlate.mockResolvedValue({
        success: true,
        plate_text: '51H12345',
        confidence: 0.4,
        annotated_image: null,
      } as never);

      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-2',
        image,
      });

      expect(result.ok).toBe(false);
      expect(result.events).toContainEqual(
        expect.objectContaining({ kind: 'step', step: 'AI', status: 'error' }),
      );
      expect(checkinService.openSession).not.toHaveBeenCalled();
    });

    it('AI không phát hiện được biển: hiện đúng lý do AI trả về + gợi ý', async () => {
      ai.recognizePlate.mockResolvedValue({
        success: false,
        plate_text: null,
        confidence: null,
        detection: null,
        processing_time_ms: 150,
        message: 'Không phát hiện được biển số',
        annotated_image: null,
      });

      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-ai',
        image,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain('Không phát hiện được biển số');
      }
      expect(result.events).toContainEqual(
        expect.objectContaining({
          kind: 'log',
          level: 'warn',
          message: expect.stringContaining(
            'DETECTION_CONFIDENCE_THRESHOLD',
          ) as unknown,
        }),
      );
    });

    it('biển không thuộc tài khoản: dừng ở bước MATCH', async () => {
      ai.recognizePlate.mockResolvedValue({
        success: true,
        plate_text: '99A99999',
        confidence: 0.95,
      } as never);

      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-3',
        image,
      });

      expect(result).toMatchObject({ ok: false });
      expect(result.events).toContainEqual(
        expect.objectContaining({
          kind: 'step',
          step: 'MATCH',
          status: 'error',
        }),
      );
    });

    it('đang có xe trong bãi: dừng ở bước SESSION', async () => {
      repo.findCurrentSessionByUserId.mockResolvedValue(buildSession());

      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-4',
        image,
      });

      expect(result.ok).toBe(false);
      expect(checkinService.openSession).not.toHaveBeenCalled();
    });

    it('lỗi hệ thống lúc gọi AI: đánh dấu đỏ đúng bước đang chạy', async () => {
      ai.recognizePlate.mockRejectedValue(new Error('AI service timeout'));

      const result = await service.checkin(7, {
        userId: 42,
        runId: 'run-5',
        image,
      });

      expect(result.ok).toBe(false);
      expect(result.events).toContainEqual(
        expect.objectContaining({ kind: 'step', step: 'AI', status: 'error' }),
      );
    });
  });

  describe('checkout', () => {
    it('giờ ra trước giờ vào: từ chối, không tính phí', async () => {
      repo.findCurrentSessionByUserId.mockResolvedValue(buildSession());

      const result = await service.checkout(7, {
        userId: 42,
        runId: 'run-6',
        exitTime: '2026-09-20T19:00:00+07:00',
        image,
      });

      expect(result.ok).toBe(false);
      expect(checkinService.closeSession).not.toHaveBeenCalled();
    });

    it('hợp lệ: gọi closeSession với giờ ra giả lập, trả số dư trước/sau', async () => {
      repo.findCurrentSessionByUserId.mockResolvedValue(buildSession());
      payment.getWallet
        .mockResolvedValueOnce({ balance: '50000.00' } as never)
        .mockResolvedValueOnce({ balance: '32000.00' } as never);
      checkinService.closeSession.mockResolvedValue({
        saved: buildSession({ status: CheckinStatus.CHECKED_OUT }),
        fee: 18000,
        charge: {
          baseFee: 3000,
          overnightPenalty: 15000,
          isOvernight: true,
          total: 18000,
        },
        coveredByPackage: false,
        paymentMethod: CheckoutPaymentMethod.WALLET_DEDUCTED,
        closeNow: true,
        reputationPenalty: { points: -3, pointsBefore: 100, pointsAfter: 97 },
      });

      const result = await service.checkout(7, {
        userId: 42,
        runId: 'run-7',
        exitTime: '2026-09-21T07:00:00+07:00',
        image,
      });

      expect(checkinService.closeSession).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          exitTime: new Date('2026-09-21T07:00:00+07:00'),
        }),
      );
      expect(result).toMatchObject({
        ok: true,
        fee: 18000,
        wallet: { before: '50000.00', after: '32000.00' },
        reputationPenalty: { points: -3 },
      });
    });
  });
});
