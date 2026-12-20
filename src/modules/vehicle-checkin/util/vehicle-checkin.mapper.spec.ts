import { ParkingSession } from '../data-access/parking-session.entity';
import { toParkingSessionResponseDto } from './vehicle-checkin.mapper';

const build = (overrides: Partial<ParkingSession>) =>
  Object.assign(new ParkingSession(), {
    id: 'session-1',
    vehicleId: 1,
    entryTime: new Date('2026-09-20T07:00:00+07:00'),
    entryPlate: '51H-123.45',
    ...overrides,
  });

describe('toParkingSessionResponseDto', () => {
  it('trả khoản phạt và khoản giảm dạng số cho web và app', () => {
    const dto = toParkingSessionResponseDto(
      build({ overnightPenalty: '15000.00', reputationDiscount: '300.00' }),
    );
    expect(dto.overnightPenalty).toBe(15000);
    expect(dto.reputationDiscount).toBe(300);
  });

  it('giữ null khi không có khoản phạt, khoản giảm', () => {
    const dto = toParkingSessionResponseDto(
      build({ overnightPenalty: null, reputationDiscount: null }),
    );
    expect(dto.overnightPenalty).toBeNull();
    expect(dto.reputationDiscount).toBeNull();
  });
});
