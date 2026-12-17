import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MqttService } from '../../../mqtt/mqtt.service';
import { CameraConfig } from '../data-access/camera-config.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import type { WalkInResultPayload } from '../dto/walk-in.dto';
import {
  CameraType,
  CheckinStatus,
  CheckoutPaymentMethod,
  VehicleCheckinErrorMessage,
} from '../util/vehicle-checkin.constants';
import {
  AiRecognitionService,
  FaceAnalysisResult,
} from './ai-recognition.service';
import { CameraCaptureService } from './camera-capture.service';
import { GateMonitorGateway } from './gate-monitor.gateway';
import {
  CheckoutOutcome,
  VehicleCheckinService,
} from './vehicle-checkin.service';
import { WalkInFlowService } from './walk-in-flow.service';

const EMBEDDING = Array.from({ length: 128 }, () => 0.088);

function faceOk(): FaceAnalysisResult {
  return {
    ok: true,
    face_count: 1,
    reason: null,
    score: 0.95,
    bbox: [10, 10, 120, 140],
    sharpness: 250,
    brightness: 120,
    embedding: EMBEDDING,
    face_image: 'data:image/jpeg;base64,FACE',
    annotated_image: 'data:image/jpeg;base64,FRAME',
    processing_time_ms: 30,
  };
}

function faceMissing(): FaceAnalysisResult {
  return {
    ...faceOk(),
    ok: false,
    face_count: 0,
    reason: 'Không thấy khuôn mặt',
    embedding: null,
  };
}

function camera(type: CameraType): CameraConfig {
  return Object.assign(new CameraConfig(), {
    cameraCode: type,
    type,
    ipCamera: `http://cam/${type}`,
  });
}

describe('WalkInFlowService', () => {
  let service: WalkInFlowService;
  let repo: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findCameraByType'
      | 'findActiveSessionByNormalizedPlate'
      | 'findVehicleByNormalizedPlate'
      | 'saveVehicle'
      | 'findOpenWalkInSessionByPlate'
    >
  >;
  let ai: jest.Mocked<
    Pick<AiRecognitionService, 'analyzeFace' | 'verifyFace' | 'recognizePlate'>
  >;
  let cameraCapture: jest.Mocked<Pick<CameraCaptureService, 'capturePhoto'>>;
  let checkin: jest.Mocked<
    Pick<
      VehicleCheckinService,
      | 'openSession'
      | 'closeSession'
      | 'getMinPlateConfidence'
      | 'isLotFull'
      | 'checkExitHold'
    >
  >;
  let gateway: jest.Mocked<
    Pick<
      GateMonitorGateway,
      'broadcastWalkInFlowEvent' | 'broadcastWalkInResult'
    >
  >;
  let mqtt: jest.Mocked<Pick<MqttService, 'publish'>>;
  let env: Record<string, unknown>;

  const lastResult = (): WalkInResultPayload =>
    gateway.broadcastWalkInResult.mock.calls.at(-1)![0];

  beforeEach(() => {
    repo = {
      findCameraByType: jest.fn((type: CameraType) =>
        Promise.resolve(camera(type)),
      ),
      findActiveSessionByNormalizedPlate: jest.fn().mockResolvedValue(null),
      findVehicleByNormalizedPlate: jest.fn().mockResolvedValue(null),
      saveVehicle: jest.fn((vehicle: Vehicle) =>
        Promise.resolve(Object.assign(vehicle, { id: 77 })),
      ),
      findOpenWalkInSessionByPlate: jest.fn(),
    };
    ai = {
      analyzeFace: jest.fn().mockResolvedValue(faceOk()),
      verifyFace: jest.fn(),
      recognizePlate: jest.fn().mockResolvedValue({
        success: true,
        plate_text: '51H-123.45',
        confidence: 0.95,
        detection: null,
        processing_time_ms: 80,
        message: null,
        annotated_image: 'data:image/jpeg;base64,PLATE',
      }),
    };
    cameraCapture = {
      capturePhoto: jest.fn().mockResolvedValue(Buffer.from('jpeg')),
    };
    checkin = {
      checkExitHold: jest.fn().mockResolvedValue(null),
      openSession: jest.fn((params) =>
        Promise.resolve(
          Object.assign(new ParkingSession(), {
            id: 'sess-walkin',
            entryTime: new Date('2026-10-03T08:00:00Z'),
            entryPlate: params.plate,
          }),
        ),
      ),
      closeSession: jest.fn(),
      getMinPlateConfidence: jest.fn().mockReturnValue(0.8),
      isLotFull: jest.fn().mockResolvedValue(false),
    };
    gateway = {
      broadcastWalkInFlowEvent: jest.fn(),
      broadcastWalkInResult: jest.fn(),
    };
    mqtt = { publish: jest.fn() };
    env = {
      WALKIN_FACE_INTERVAL_MS: 0,
      WALKIN_FACE_TIMEOUT_MS: 5000,
    };

    service = new WalkInFlowService(
      repo as unknown as VehicleCheckinRepository,
      ai as unknown as AiRecognitionService,
      cameraCapture as unknown as CameraCaptureService,
      checkin as unknown as VehicleCheckinService,
      gateway as unknown as GateMonitorGateway,
      mqtt as unknown as MqttService,
      { get: jest.fn((key: string) => env[key]) } as unknown as ConfigService,
    );
  });

  describe('check-in', () => {
    it('chụp tới khi có khuôn mặt đạt, đọc biển, mở phiên lưu mặt + vector, mở barrier', async () => {
      ai.analyzeFace
        .mockResolvedValueOnce(faceMissing())
        .mockResolvedValueOnce(faceOk());

      service.start('entry', 'WEB');
      await service.whenIdle('entry');

      expect(ai.analyzeFace).toHaveBeenCalledTimes(2);
      expect(checkin.openSession).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: null,
          cardUid: null,
          plate: '51H-123.45',
          entryImage: 'data:image/jpeg;base64,PLATE',
          entryFaceImage: 'data:image/jpeg;base64,FRAME',
          faceEmbedding: EMBEDDING,
        }),
      );
      expect(mqtt.publish).toHaveBeenCalledWith(
        'unipark/gate/entry/barrier/command',
        expect.objectContaining({ action: 'OPEN', sessionId: 'sess-walkin' }),
      );
      expect(lastResult()).toMatchObject({
        direction: 'entry',
        outcome: 'SUCCESS',
        plate: '51H-123.45',
      });
    });

    it.each(['WEB', 'BUTTON'] as const)(
      'bãi đầy (nguồn %s): từ chối ngay, không chụp mặt, không mở phiên',
      async (trigger) => {
        checkin.isLotFull.mockResolvedValue(true);

        service.start('entry', trigger);
        await service.whenIdle('entry');

        expect(cameraCapture.capturePhoto).not.toHaveBeenCalled();
        expect(ai.analyzeFace).not.toHaveBeenCalled();
        expect(checkin.openSession).not.toHaveBeenCalled();
        expect(mqtt.publish).toHaveBeenCalledWith(
          'unipark/gate/entry/barrier/command',
          expect.objectContaining({ action: 'DENY', code: 'LOT_FULL' }),
        );
        expect(lastResult()).toMatchObject({
          outcome: 'FAILED',
          message: VehicleCheckinErrorMessage.LOT_FULL,
        });
        expect(gateway.broadcastWalkInFlowEvent).toHaveBeenCalledWith(
          expect.objectContaining({ step: 'SESSION', status: 'error' }),
        );
      },
    );

    it('biển số đã có phiên trong bãi: không mở phiên, báo DENY', async () => {
      repo.findActiveSessionByNormalizedPlate.mockResolvedValue(
        Object.assign(new ParkingSession(), { id: 'sess-old' }),
      );

      service.start('entry', 'WEB');
      await service.whenIdle('entry');

      expect(checkin.openSession).not.toHaveBeenCalled();
      expect(mqtt.publish).toHaveBeenCalledWith(
        'unipark/gate/entry/barrier/command',
        expect.objectContaining({ action: 'DENY' }),
      );
      expect(lastResult()).toMatchObject({ outcome: 'FAILED' });
      expect(lastResult().message).toContain('sess-old');
    });

    it('chưa cấu hình camera khuôn mặt: dừng ngay, không chụp', async () => {
      repo.findCameraByType.mockResolvedValue(null);

      service.start('entry', 'WEB');
      await service.whenIdle('entry');

      expect(cameraCapture.capturePhoto).not.toHaveBeenCalled();
      expect(lastResult()).toMatchObject({ outcome: 'FAILED' });
    });

    it('có thẻ quẹt giữa chừng: huỷ lượt, không mở phiên vãng lai', async () => {
      ai.analyzeFace.mockImplementation(async () => {
        service.cancelIfActive('entry');
        return faceOk();
      });

      service.start('entry', 'BUTTON');
      await service.whenIdle('entry');

      expect(checkin.openSession).not.toHaveBeenCalled();
      expect(lastResult()).toMatchObject({ outcome: 'CANCELLED' });
    });

    it('cổng đang chạy 1 lượt: lượt thứ 2 bị 409', async () => {
      service.start('entry', 'WEB');
      expect(() => service.start('entry', 'WEB')).toThrow(ConflictException);
      await service.whenIdle('entry');
    });
  });

  describe('check-out', () => {
    const openSession = () =>
      Object.assign(new ParkingSession(), {
        id: 'sess-walkin',
        userId: null,
        status: CheckinStatus.CHECKED_IN,
        entryPlate: '51H-123.45',
        entryTime: new Date('2026-10-03T08:00:00Z'),
        entryFaceImage: 'data:image/jpeg;base64,ENTRYFACE',
        faceEmbedding: EMBEDDING,
      });

    it('khuôn mặt khớp 2 khung liên tiếp: đóng phiên kèm ảnh mặt lúc ra, trả QR chờ thanh toán', async () => {
      checkin.isLotFull.mockResolvedValue(true);
      const session = openSession();
      repo.findOpenWalkInSessionByPlate.mockResolvedValue(session);
      ai.verifyFace.mockResolvedValue({
        score: 0.82,
        threshold: 0.363,
        matched: true,
      });
      checkin.closeSession.mockImplementation((s) =>
        Promise.resolve({
          saved: Object.assign(s, {
            exitTime: new Date('2026-10-03T09:00:00Z'),
            feeToBePaid: 3000,
            durationMinutes: 60,
            status: CheckinStatus.AWAITING_PAYMENT,
          }),
          fee: 3000,
          charge: {
            baseFee: 3000,
            overnightPenalty: 0,
            isOvernight: false,
            total: 3000,
          },
          coveredByPackage: false,
          paymentMethod: CheckoutPaymentMethod.SEPAY_PENDING,
          referenceCode: 'UPREF123',
          qrCode: 'data:image/png;base64,QR',
          closeNow: false,
          reputationPenalty: null,
        } as CheckoutOutcome),
      );

      service.start('exit', 'WEB');
      await service.whenIdle('exit');

      expect(ai.verifyFace).toHaveBeenCalledWith(EMBEDDING, EMBEDDING);
      expect(ai.verifyFace).toHaveBeenCalledTimes(2);
      expect(checkin.closeSession).toHaveBeenCalledTimes(1);
      expect(session.exitFaceImage).toBe('data:image/jpeg;base64,FRAME');
      expect(session.faceEmbedding).toBeNull();
      expect(checkin.closeSession.mock.calls[0][0].faceEmbedding).toBeNull();
      expect(session.faceMatchScore).toBe(0.82);
      // Chưa trả tiền thì chưa mở barrier - confirmSepayPayment sẽ mở
      expect(mqtt.publish).not.toHaveBeenCalledWith(
        'unipark/gate/exit/barrier/command',
        expect.objectContaining({ action: 'OPEN' }),
      );
      expect(lastResult()).toMatchObject({
        outcome: 'AWAITING_PAYMENT',
        entryFaceImage: 'data:image/jpeg;base64,ENTRYFACE',
        faceMatchScore: 0.82,
        session: expect.objectContaining({
          qrCode: 'data:image/png;base64,QR',
          referenceCode: 'UPREF123',
        }),
      });
    });

    it('chỉ 1 khung khớp lẻ (người lạ "trúng" ngưỡng) chưa đủ - phải khớp 2 khung liên tiếp', async () => {
      repo.findOpenWalkInSessionByPlate.mockResolvedValue(openSession());
      const match = { score: 0.6, threshold: 0.55, matched: true };
      const miss = { score: 0.38, threshold: 0.55, matched: false };
      // khớp, lệch, lệch, lệch, lệch -> 4 lệch + đếm lại sau khung khớp đầu, rồi đủ 5 lệch
      ai.verifyFace
        .mockResolvedValueOnce(match)
        .mockResolvedValueOnce(miss)
        .mockResolvedValueOnce(miss)
        .mockResolvedValueOnce(miss)
        .mockResolvedValueOnce(miss)
        .mockResolvedValueOnce(miss);

      service.start('exit', 'WEB');
      await service.whenIdle('exit');

      expect(checkin.closeSession).not.toHaveBeenCalled();
      expect(lastResult()).toMatchObject({ outcome: 'FAILED' });
    });

    it('khuôn mặt không khớp 5 lần liên tiếp: dừng, không đóng phiên', async () => {
      repo.findOpenWalkInSessionByPlate.mockResolvedValue(openSession());
      ai.verifyFace.mockResolvedValue({
        score: 0.12,
        threshold: 0.363,
        matched: false,
      });

      service.start('exit', 'WEB');
      await service.whenIdle('exit');

      expect(ai.verifyFace).toHaveBeenCalledTimes(5);
      expect(checkin.closeSession).not.toHaveBeenCalled();
      expect(lastResult()).toMatchObject({
        outcome: 'FAILED',
        faceMatchScore: 0.12,
        entryFaceImage: 'data:image/jpeg;base64,ENTRYFACE',
      });
    });

    it('không có phiên khách vãng lai theo biển: dừng trước bước khuôn mặt', async () => {
      repo.findOpenWalkInSessionByPlate.mockResolvedValue(null);

      service.start('exit', 'WEB');
      await service.whenIdle('exit');

      expect(ai.analyzeFace).not.toHaveBeenCalled();
      expect(lastResult()).toMatchObject({ outcome: 'FAILED' });
    });
  });

  describe('nút nhấn ở cổng', () => {
    it('chạy lượt và bỏ qua lần bấm lặp khi cổng đang bận', async () => {
      service.handleButtonPressed('entry');
      service.handleButtonPressed('entry');
      await service.whenIdle('entry');
      expect(checkin.openSession).toHaveBeenCalledTimes(1);
    });
  });
});
