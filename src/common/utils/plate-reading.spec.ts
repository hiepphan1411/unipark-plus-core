import { usablePlate } from './plate-reading';

describe('usablePlate', () => {
  const plate = { success: true, plate_text: '92-CA034.84', confidence: 0.99 };
  it.each(['36', '036.58', '92-CA', '92-CA34.84'])(
    'rejects incomplete legacy response %s',
    (plate_text) => {
      expect(usablePlate({ ...plate, plate_text }, 0.8)).toBe(false);
    },
  );
  it('keeps legacy full plates and honors validation and score separately', () => {
    expect(usablePlate(plate, 0.8)).toBe(true);
    expect(usablePlate({ ...plate, plate_text: '54-L1 9999' }, 0.8)).toBe(true);
    const validation = {
      format_valid: true,
      requires_retry: true,
      reason: 'UNSTABLE',
    };
    expect(usablePlate({ ...plate, validation }, 0.8)).toBe(false);
    expect(usablePlate({ ...plate, confidence: 0.79 }, 0.8)).toBe(false);
    expect(usablePlate({ ...plate, success: false }, 0.8)).toBe(false);
  });
});
