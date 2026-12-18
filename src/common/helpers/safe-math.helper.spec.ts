/**
 * Unit tests for safe-math.helper.ts
 *
 * Focuses on boundary values and overflow scenarios to verify that
 * checked arithmetic prevents IEEE-754 precision loss and that the helpers
 * throw `BadRequestException` rather than returning silently corrupted values.
 */
import { BadRequestException } from '@nestjs/common';
import {
  checkedRoyaltyAmount,
  checkedRoyaltyAmountBigInt,
  calculateRoyalty,
  calculate_royalty,
  checkedBpsAdd,
  checkedDivide,
  checkedSubtract,
  checkedMultiply,
  checkedRatioToBps,
} from './safe-math.helper';

// ── checkedRoyaltyAmount ─────────────────────────────────────────────────────

describe('checkedRoyaltyAmount', () => {
  // ── Basic correctness ────────────────────────────────────────────────────

  it('returns 0 when salePrice is 0', () => {
    expect(checkedRoyaltyAmount(0, 1000)).toBe(0);
  });

  it('returns 0 when royaltyBps is 0', () => {
    expect(checkedRoyaltyAmount(1_000_000, 0)).toBe(0);
  });

  it('computes 10% of 100 XLM in stroops (mirrors Soroban test)', () => {
    // 100_000_000 stroops × 1000 bps / 10_000 = 10_000_000
    expect(checkedRoyaltyAmount(100_000_000, 1000)).toBe(10_000_000);
  });

  it('mirrors the Soroban calculate_royalty test case (500 stroops, 1000 bps)', () => {
    // 500 * 1000 / 10_000 = 50
    expect(checkedRoyaltyAmount(500, 1000)).toBe(50);
  });

  it('truncates toward zero (floors fractional stroops)', () => {
    // 101 * 250 / 10_000 = 2.525 → 2
    expect(checkedRoyaltyAmount(101, 250)).toBe(2);
  });

  it('correctly handles 1.5% royalty (150 bps) on a mid-range price', () => {
    // 50_000_000 * 150 / 10_000 = 750_000
    expect(checkedRoyaltyAmount(50_000_000, 150)).toBe(750_000);
  });

  it('returns 0 for minimum non-zero inputs that floor to 0 (salePrice=1, bps=1)', () => {
    // 1 * 1 / 10_000 = 0.0001 → 0
    expect(checkedRoyaltyAmount(1, 1)).toBe(0);
  });

  it('returns 1 for the minimum inputs that produce a non-zero result (salePrice=10000, bps=1)', () => {
    // 10_000 * 1 / 10_000 = 1
    expect(checkedRoyaltyAmount(10_000, 1)).toBe(1);
  });

  // ── Large / max-value tests ───────────────────────────────────────────────

  it('handles large safe-integer sale price at 1500 bps without overflow', () => {
    // 9_000_000_000_000 stroops × 1500 bps / 10_000 = 1_350_000_000_000
    // All values comfortably within Number.MAX_SAFE_INTEGER.
    expect(checkedRoyaltyAmount(9_000_000_000_000, 1500)).toBe(
      1_350_000_000_000,
    );
  });

  it('handles the largest salePrice whose result is still safe at 10000 bps', () => {
    // result = salePrice × 10_000 / 10_000 = salePrice
    // When royaltyBps === denominator, result equals salePrice.
    // At 10000 bps the exact result equals the sale price; BigInt preserves
    // the larger intermediate product.
    const maxSafeResult = Number.MAX_SAFE_INTEGER; // 2^53 - 1 = 9_007_199_254_740_991
    // result = MAX_SAFE_INT * 10_000 / 10_000 = MAX_SAFE_INT — fits in safe integer
    expect(checkedRoyaltyAmount(maxSafeResult, 10_000)).toBe(maxSafeResult);
  });

  it('rejects sale prices outside the safe integer range', () => {
    expect(() =>
      checkedRoyaltyAmount(Number.MAX_SAFE_INTEGER + 1, 10_000),
    ).toThrow(BadRequestException);
  });

  it('rejects royalty basis points above the protocol maximum', () => {
    expect(() => checkedRoyaltyAmount(100, 10_001)).toThrow(
      BadRequestException,
    );
  });

  it('returns 0 for salePrice = Number.MAX_SAFE_INTEGER at 0 bps', () => {
    expect(checkedRoyaltyAmount(Number.MAX_SAFE_INTEGER, 0)).toBe(0);
  });

  describe('checkedRoyaltyAmountBigInt', () => {
    const maxI128 = (1n << 127n) - 1n;

    it('computes a royalty exactly at the maximum i128 sale price', () => {
      expect(checkedRoyaltyAmountBigInt(maxI128, 10_000)).toBe(maxI128);
    });

    it('rejects a negative amount or a sale price beyond i128', () => {
      expect(() => checkedRoyaltyAmountBigInt(-1n, 1000)).toThrow(
        BadRequestException,
      );
      expect(() => checkedRoyaltyAmountBigInt(maxI128 + 1n, 1000)).toThrow(
        BadRequestException,
      );
    });

    it('rejects invalid royalty basis points', () => {
      expect(() => checkedRoyaltyAmountBigInt(100n, 10_001)).toThrow(
        BadRequestException,
      );
    });
  });

  describe('checkedRatioToBps', () => {
    it('calculates basis points without floating-point intermediate arithmetic', () => {
      expect(
        checkedRatioToBps(Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER),
      ).toBe(9_999);
      expect(checkedRatioToBps(1, 3)).toBe(3_333);
    });

    it('rejects unsafe inputs and a zero denominator', () => {
      expect(() => checkedRatioToBps(Number.MAX_SAFE_INTEGER + 1, 1)).toThrow(
        BadRequestException,
      );
      expect(() => checkedRatioToBps(1, 0)).toThrow(BadRequestException);
      expect(() => checkedRatioToBps(2, 1)).toThrow(BadRequestException);
    });
  });

  // ── Input validation ─────────────────────────────────────────────────────

  it('throws BadRequestException for a negative salePrice', () => {
    expect(() => checkedRoyaltyAmount(-1, 500)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a fractional salePrice', () => {
    expect(() => checkedRoyaltyAmount(1.5, 500)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a negative royaltyBps', () => {
    expect(() => checkedRoyaltyAmount(1000, -1)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a fractional royaltyBps', () => {
    expect(() => checkedRoyaltyAmount(1000, 0.5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN salePrice', () => {
    expect(() => checkedRoyaltyAmount(NaN, 500)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN royaltyBps', () => {
    expect(() => checkedRoyaltyAmount(500, NaN)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for Infinity salePrice', () => {
    expect(() => checkedRoyaltyAmount(Infinity, 500)).toThrow(
      BadRequestException,
    );
  });
});

// ── checkedBpsAdd ────────────────────────────────────────────────────────────

describe('checkedBpsAdd', () => {
  it('returns correct sum for normal BPS values', () => {
    expect(checkedBpsAdd(1000, 200)).toBe(1200);
    expect(checkedBpsAdd(0, 0)).toBe(0);
    expect(checkedBpsAdd(9800, 200)).toBe(10_000);
  });

  it('handles both operands being 0', () => {
    expect(checkedBpsAdd(0, 0)).toBe(0);
  });

  it('returns the correct sum at the protocol max (10000)', () => {
    expect(checkedBpsAdd(5000, 5000)).toBe(10_000);
  });

  it('accepts operand a = 0', () => {
    expect(checkedBpsAdd(0, 1500)).toBe(1500);
  });

  it('accepts operand b = 0', () => {
    expect(checkedBpsAdd(1000, 0)).toBe(1000);
  });

  it('correctly sums large-but-safe values', () => {
    // Both within Number.MAX_SAFE_INTEGER, sum also within.
    const half = Math.floor(Number.MAX_SAFE_INTEGER / 2);
    const result = checkedBpsAdd(half, half);
    expect(result).toBe(half + half);
  });

  // ── Input validation ─────────────────────────────────────────────────────

  it('throws BadRequestException for a negative first operand', () => {
    expect(() => checkedBpsAdd(-1, 100)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a negative second operand', () => {
    expect(() => checkedBpsAdd(100, -1)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a fractional first operand', () => {
    expect(() => checkedBpsAdd(1.5, 100)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for a fractional second operand', () => {
    expect(() => checkedBpsAdd(100, 1.5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN input', () => {
    expect(() => checkedBpsAdd(NaN, 100)).toThrow(BadRequestException);
    expect(() => checkedBpsAdd(100, NaN)).toThrow(BadRequestException);
  });

  it('throws BadRequestException when the sum exceeds Number.MAX_SAFE_INTEGER', () => {
    // BigInt(MAX_SAFE + 1) + BigInt(MAX_SAFE + 1) > MAX_SAFE, but these inputs
    // are representable floats (2^53 each). Their sum as BigInt = 2^54 >> MAX_SAFE.
    const justAboveMax = Number.MAX_SAFE_INTEGER + 1; // 2^53 — representable
    expect(() => checkedBpsAdd(justAboveMax, justAboveMax)).toThrow(
      BadRequestException,
    );
  });
});

// ── checkedDivide ────────────────────────────────────────────────────────────

describe('checkedDivide', () => {
  it('performs basic integer division (floor)', () => {
    expect(checkedDivide(100_000_000, 10_000)).toBe(10_000);
    expect(checkedDivide(100, 4)).toBe(25);
  });

  it('floors fractional results', () => {
    expect(checkedDivide(7, 2)).toBe(3); // 7/2 = 3.5 → 3
    expect(checkedDivide(99, 10)).toBe(9); // 99/10 = 9.9 → 9
  });

  it('returns 0 when dividend is less than divisor', () => {
    expect(checkedDivide(5, 10)).toBe(0);
    expect(checkedDivide(1, 1000)).toBe(0);
  });

  it('handles dividend = 0', () => {
    expect(checkedDivide(0, 1000)).toBe(0);
  });

  it('returns dividend when divisor is 1', () => {
    expect(checkedDivide(12_345_678, 1)).toBe(12_345_678);
  });

  it('handles large but safe dividends and divisors', () => {
    const largeDiv = 9_000_000_000_000;
    const divisor = 1000;
    expect(checkedDivide(largeDiv, divisor)).toBe(9_000_000_000);
  });

  it('throws BadRequestException for divide by zero (divisor = 0)', () => {
    expect(() => checkedDivide(100, 0)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for negative divisor', () => {
    expect(() => checkedDivide(100, -5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for negative dividend', () => {
    expect(() => checkedDivide(-100, 10)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional dividend', () => {
    expect(() => checkedDivide(10.5, 2)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional divisor', () => {
    expect(() => checkedDivide(100, 2.5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN dividend', () => {
    expect(() => checkedDivide(NaN, 10)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN divisor', () => {
    expect(() => checkedDivide(100, NaN)).toThrow(BadRequestException);
  });

  it('throws BadRequestException when result exceeds MAX_SAFE_INTEGER', () => {
    // Construct a case where the result would exceed MAX_SAFE_INTEGER
    // result = dividend / divisor > MAX_SAFE_INTEGER
    // Use dividend = MAX_SAFE_INT + divisor, divisor = 1
    const divisor = 1;
    const dividend = Number.MAX_SAFE_INTEGER + 1; // This pushes result over the limit
    expect(() => checkedDivide(dividend, divisor)).toThrow(BadRequestException);
  });
});

// ── checkedSubtract ──────────────────────────────────────────────────────────

describe('checkedSubtract', () => {
  it('performs basic subtraction', () => {
    expect(checkedSubtract(1000, 200)).toBe(800);
    expect(checkedSubtract(100, 50)).toBe(50);
  });

  it('handles subtrahend = 0', () => {
    expect(checkedSubtract(500, 0)).toBe(500);
  });

  it('returns 0 when minuend equals subtrahend', () => {
    expect(checkedSubtract(1000, 1000)).toBe(0);
  });

  it('handles minuend = 0, subtrahend = 0', () => {
    expect(checkedSubtract(0, 0)).toBe(0);
  });

  it('correctly subtracts large but safe values', () => {
    const large = 9_000_000_000_000;
    const small = 1_000_000_000;
    expect(checkedSubtract(large, small)).toBe(8_999_000_000_000);
  });

  it('throws BadRequestException for underflow (subtrahend > minuend)', () => {
    expect(() => checkedSubtract(100, 150)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for negative minuend', () => {
    expect(() => checkedSubtract(-50, 10)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for negative subtrahend', () => {
    expect(() => checkedSubtract(100, -50)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional minuend', () => {
    expect(() => checkedSubtract(10.5, 2)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional subtrahend', () => {
    expect(() => checkedSubtract(100, 25.5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN minuend', () => {
    expect(() => checkedSubtract(NaN, 10)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN subtrahend', () => {
    expect(() => checkedSubtract(100, NaN)).toThrow(BadRequestException);
  });

  it('throws BadRequestException when result exceeds MAX_SAFE_INTEGER', () => {
    // This is hard to trigger with subtraction since the result is always smaller.
    // We construct a case with large representable numbers.
    const minuend = Number.MAX_SAFE_INTEGER + 1; // Just above safe range
    const subtrahend = 0;
    expect(() => checkedSubtract(minuend, subtrahend)).toThrow(
      BadRequestException,
    );
  });
});

// ── checkedMultiply ──────────────────────────────────────────────────────────

describe('checkedMultiply', () => {
  it('performs basic multiplication', () => {
    expect(checkedMultiply(100, 20)).toBe(2000);
    expect(checkedMultiply(1000, 2000)).toBe(2_000_000);
  });

  it('returns 0 when either operand is 0', () => {
    expect(checkedMultiply(0, 500)).toBe(0);
    expect(checkedMultiply(500, 0)).toBe(0);
    expect(checkedMultiply(0, 0)).toBe(0);
  });

  it('returns operand when multiplying by 1', () => {
    expect(checkedMultiply(12_345, 1)).toBe(12_345);
    expect(checkedMultiply(1, 67_890)).toBe(67_890);
  });

  it('correctly multiplies royalty BPS values', () => {
    // 100 stroops × 1500 bps (intermediate for later division)
    expect(checkedMultiply(100, 1500)).toBe(150_000);
  });

  it('handles large but safe products', () => {
    // sqrt(MAX_SAFE_INTEGER) ≈ 94,906,265
    const a = 10_000_000;
    const b = 10_000_000;
    expect(checkedMultiply(a, b)).toBe(100_000_000_000_000);
  });

  it('throws BadRequestException for negative first operand', () => {
    expect(() => checkedMultiply(-100, 50)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for negative second operand', () => {
    expect(() => checkedMultiply(100, -50)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional first operand', () => {
    expect(() => checkedMultiply(10.5, 20)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for fractional second operand', () => {
    expect(() => checkedMultiply(100, 50.5)).toThrow(BadRequestException);
  });

  it('throws BadRequestException for NaN operands', () => {
    expect(() => checkedMultiply(NaN, 100)).toThrow(BadRequestException);
    expect(() => checkedMultiply(100, NaN)).toThrow(BadRequestException);
  });

  it('throws BadRequestException when product exceeds MAX_SAFE_INTEGER', () => {
    // Use values that will overflow: just above sqrt(MAX_SAFE_INTEGER)
    const large = 100_000_000; // 10^8
    const alsoLarge = 100_000_000; // 10^8
    // 10^8 * 10^8 = 10^16, which exceeds MAX_SAFE_INTEGER (≈ 9 × 10^15)
    expect(() => checkedMultiply(large, alsoLarge)).toThrow(
      BadRequestException,
    );
  });

  it('accepts the maximum safe product just under MAX_SAFE_INTEGER', () => {
    // sqrt(MAX_SAFE_INTEGER) ≈ 94_906_265
    const maxSqrt = 94_906_265;
    const result = checkedMultiply(maxSqrt, maxSqrt);
    expect(result).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });
});


// ── calculateRoyalty (canonical helper / issue #1478) ───────────────────────

describe('calculateRoyalty', () => {
  it('returns 0 when salePrice is 0', () => {
    expect(calculateRoyalty(0, 500)).toBe(0);
  });

  it('returns 0 when royaltyBps is 0', () => {
    expect(calculateRoyalty(1_000_000, 0)).toBe(0);
  });

  it('calculates standard BPS royalty (10% of 100 XLM in stroops)', () => {
    expect(calculateRoyalty(100_000_000, 1000)).toBe(10_000_000);
  });

  it('rounds down (truncates toward zero) for fractional results', () => {
    // 101 * 250 / 10000 = 2.525 -> 2
    expect(calculateRoyalty(101, 250)).toBe(2);
    // 1 * 1 / 10000 = 0.0001 -> 0
    expect(calculateRoyalty(1, 1)).toBe(0);
  });

  it('handles max BPS (100%)', () => {
    expect(calculateRoyalty(999, 10_000)).toBe(999);
  });

  it('uses safe BigInt arithmetic for large values without precision loss', () => {
    // Value chosen so naive float multiplication would be risky near safe-int boundary
    const salePrice = 9_000_000_000_000; // 9e12 stroops
    const bps = 250; // 2.5%
    expect(calculateRoyalty(salePrice, bps)).toBe(225_000_000_000);
  });

  it('throws on negative salePrice', () => {
    expect(() => calculateRoyalty(-1, 100)).toThrow(BadRequestException);
  });

  it('throws on non-integer salePrice', () => {
    expect(() => calculateRoyalty(1.5, 100)).toThrow(BadRequestException);
  });

  it('throws on negative bps', () => {
    expect(() => calculateRoyalty(100, -1)).toThrow(BadRequestException);
  });

  it('throws on bps above 10000', () => {
    expect(() => calculateRoyalty(100, 10_001)).toThrow(BadRequestException);
  });

  it('throws when result exceeds Number.MAX_SAFE_INTEGER', () => {
    expect(() => calculateRoyalty(Number.MAX_SAFE_INTEGER, 10_000)).toThrow(
      BadRequestException,
    );
  });

  it('calculate_royalty alias behaves identically', () => {
    expect(calculate_royalty(100_000_000, 1000)).toBe(
      calculateRoyalty(100_000_000, 1000),
    );
    expect(calculate_royalty).toBe(calculateRoyalty);
  });
});
