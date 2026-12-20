import { confirmGatePlate } from './gate-plate-retry';

const reading = (text: string) => ({
  success: true,
  plate_text: text,
  confidence: 0.99,
  detection: null,
  processing_time_ms: 50,
  message: null,
  annotated_image: null,
});

describe('confirmGatePlate', () => {
  const first = { result: reading('036.58'), buffer: Buffer.from('a') };
  const options = () => ({
    budgetMs: 5000,
    minConfidence: 0.8,
    expected: ['29-Y3 036.58', '92-CA 034.84'],
    capture: jest
      .fn()
      .mockResolvedValueOnce(Buffer.from('b'))
      .mockResolvedValueOnce(Buffer.from('c')),
    recognize: jest.fn().mockResolvedValue(reading('29Y303658')),
  });

  it('uses a single frame for an exact match', async () => {
    const opts = options();
    const ok = { ...first, result: reading('29-Y3036.58') };
    expect(await confirmGatePlate(ok, opts)).toBe(ok);
    expect(opts.capture).not.toHaveBeenCalled();
  });

  it('requires two matching independent readings after a partial plate', async () => {
    const opts = options();
    opts.recognize.mockResolvedValueOnce(reading('29-Y3036.58'));
    expect((await confirmGatePlate(first, opts)).buffer.toString()).toBe('c');
    expect(opts.capture).toHaveBeenCalledTimes(2);
  });

  it('does not combine two different vehicles belonging to the same account', async () => {
    const opts = options();
    opts.recognize.mockResolvedValueOnce(reading('92-CA034.84'));
    expect(await confirmGatePlate(first, opts)).toBe(first);
  });

  it('ignores duplicate captures even if the camera returns a new Buffer', async () => {
    const opts = options();
    opts.capture.mockReset().mockResolvedValue(Buffer.from('b'));
    expect(await confirmGatePlate(first, opts)).toBe(first);
    expect(opts.recognize).toHaveBeenCalledTimes(1);
  });

  it('rejects late results and never starts another capture past the deadline', async () => {
    jest.useFakeTimers();
    try {
      const opts = options();
      opts.recognize.mockImplementation(async () => {
        jest.advanceTimersByTime(5001);
        return reading('29Y303658');
      });
      expect(await confirmGatePlate(first, opts)).toBe(first);
      expect(opts.capture).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
