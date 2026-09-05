import {
  extractReferenceCode,
  generateReferenceCode,
} from './reference-code.util';

describe('reference-code.util', () => {
  describe('generateReferenceCode', () => {
    it('generates a code with the UP prefix and 8 alphanumeric characters', () => {
      const code = generateReferenceCode();
      expect(code).toMatch(/^UP[23456789A-HJ-NP-Z]{8}$/);
    });

    it('generates unique codes across many calls', () => {
      const codes = new Set(
        Array.from({ length: 500 }, () => generateReferenceCode()),
      );
      expect(codes.size).toBe(500);
    });
  });

  describe('extractReferenceCode', () => {
    it('extracts the code when the bank prepends/appends extra text', () => {
      const code = generateReferenceCode();
      const noisyContent = `NGUYEN VAN A chuyen tien ${code} FT23091912345678`;
      expect(extractReferenceCode(noisyContent)).toBe(code);
    });

    it('matches case-insensitively', () => {
      const code = generateReferenceCode();
      expect(extractReferenceCode(code.toLowerCase())).toBe(code);
    });

    it('returns null when no reference code is present', () => {
      expect(extractReferenceCode('chuyen tien mua com trua')).toBeNull();
    });

    it('returns null for empty/undefined content', () => {
      expect(extractReferenceCode('')).toBeNull();
      expect(extractReferenceCode(undefined)).toBeNull();
      expect(extractReferenceCode(null)).toBeNull();
    });
  });
});
