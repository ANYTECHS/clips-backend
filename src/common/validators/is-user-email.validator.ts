/**
 * Maximum email length per RFC 5321 (254 characters including the domain).
 * Applied uniformly to every email field so the bound is consistent across
 * registration, login, account updates, and password recovery.
 */
export const EMAIL_MAX_LENGTH = 254;

/**
 * Canonical normalization for user email values: trim surrounding whitespace
 * and lowercase the whole address. Applied consistently at the DTO boundary so
 * the same identifier is used for lookups and storage, avoiding silent
 * account-identity mismatches between endpoints.
 */
export function normalizeEmail(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return value.trim().toLowerCase();
}
