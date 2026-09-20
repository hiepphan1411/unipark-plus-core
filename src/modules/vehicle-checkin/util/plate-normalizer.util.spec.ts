import { normalizePlate } from './plate-normalizer.util';

describe('plate-normalizer.util', () => {
  it('preserves format from ai-service and trims whitespace', () => {
    expect(normalizePlate('  29-Y3036.58  ')).toBe('29-Y3036.58');
    expect(normalizePlate('59f1-987.65')).toBe('59F1-987.65');
  });

  it('keeps dots and hyphens without stripping them', () => {
    expect(normalizePlate('30A-123.45')).toBe('30A-123.45');
    expect(normalizePlate('29-Y3036.58')).toBe('29-Y3036.58');
  });
});
