import { EMAIL_MAX_LENGTH, normalizeEmail } from './is-user-email.validator';

describe('is-user-email.validator', () => {
  describe('EMAIL_MAX_LENGTH', () => {
    it('is 254 characters per RFC 5321', () => {
      expect(EMAIL_MAX_LENGTH).toBe(254);
    });
  });

  describe('normalizeEmail', () => {
    it('trims surrounding whitespace', () => {
      expect(normalizeEmail('  user@example.com  ')).toBe('user@example.com');
    });

    it('lowercases the address', () => {
      expect(normalizeEmail('John.Doe@Example.COM')).toBe('john.doe@example.com');
    });

    it('trims and lowercases together', () => {
      expect(normalizeEmail('  Alice+Tag@Sub.Domain.CO.UK  ')).toBe(
        'alice+tag@sub.domain.co.uk',
      );
    });

    it('returns non-string values unchanged', () => {
      expect(normalizeEmail(null)).toBeNull();
      expect(normalizeEmail(undefined)).toBeUndefined();
      expect(normalizeEmail(42)).toBe(42);
    });

    it('returns an empty string unchanged', () => {
      expect(normalizeEmail('')).toBe('');
    });
  });
});
