import {
  normalizePlate,
  plateKey,
  plateKeySql,
  samePlate,
} from './plate-normalizer.util';

describe('plate-normalizer.util', () => {
  describe('normalizePlate (lưu/hiển thị)', () => {
    it('preserves format from ai-service and trims whitespace', () => {
      expect(normalizePlate('  29-Y3036.58  ')).toBe('29-Y3036.58');
      expect(normalizePlate('59f1-987.65')).toBe('59F1-987.65');
    });

    it('keeps dots and hyphens for display', () => {
      expect(normalizePlate('30A-123.45')).toBe('30A-123.45');
    });
  });

  describe('plateKey (so khớp)', () => {
    it('keeps only A-Z and 0-9, uppercased', () => {
      expect(plateKey(' 30f-361.27 ')).toBe('30F36127');
      expect(plateKey('59-X1 234.56')).toBe('59X123456');
    });

    it('handles empty input', () => {
      expect(plateKey('')).toBe('');
      expect(plateKey(null)).toBe('');
      expect(plateKey(undefined)).toBe('');
    });
  });

  describe('samePlate', () => {
    it('matches an OCR string without separators against the registered plate', () => {
      expect(samePlate('30F361.27', '30F-361.27')).toBe(true);
      expect(samePlate('29Y303658', '29-Y3036.58')).toBe(true);
    });

    it('still rejects a single wrong character (no fuzzy matching)', () => {
      expect(samePlate('30F361.21', '30F-361.27')).toBe(false);
      expect(samePlate('30F36I.27', '30F-361.27')).toBe(false);
    });

    it('never matches empty plates', () => {
      expect(samePlate('', '')).toBe(false);
      expect(samePlate('-.', '..')).toBe(false);
      expect(samePlate(null, '30F-361.27')).toBe(false);
    });
  });

  it('plateKeySql builds the equivalent PostgreSQL expression', () => {
    expect(plateKeySql('vehicle.plate')).toBe(
      "REGEXP_REPLACE(UPPER(vehicle.plate), '[^A-Z0-9]', '', 'g')",
    );
  });
});
