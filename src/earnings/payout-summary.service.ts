import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrencyConversionService } from './currency-conversion.service';
import { Currency } from './earnings.types';

/** Statuses that already reduce a user's available balance. */
const PAID_OUT_STATUSES = ['completed', 'processing'] as const;

/** Statuses that are committed but not yet completed. */
const PENDING_STATUSES = [
  'pending',
  'pending_approval',
  'approved',
  'processing',
] as const;

export interface PayoutSnapshotRow {
  date: string;
  amount: number;
  currency: Currency;
  status: string;
}

export interface PayoutSnapshot {
  /** Completed + in-flight payouts, converted to the target currency. */
  paidOut: number;
  /** Pending payouts, converted to the target currency. */
  pending: number;
  /** Raw payout history rows (converted amounts) for dashboards. */
  payouts: PayoutSnapshotRow[];
}

/**
 * Owns every read of the payout table used by earnings views, so that
 * EarningsAggregationService and the export services never query payouts
 * themselves (Issue #1516: keep payout logic isolated).
 */
@Injectable()
export class PayoutSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly currencyConversion: CurrencyConversionService,
  ) {}

  /**
   * Sum of payouts that already reduce the available balance
   * (completed or processing), in record currency — matching the
   * balance calculation used for payout eligibility.
   */
  async getTotalPaidOut(userId: number, tx?: unknown): Promise<number> {
    const client = (tx ?? this.prisma) as PrismaService;
    const totalPaidOut = await client.payout.aggregate({
      where: { userId, status: { in: [...PAID_OUT_STATUSES] } },
      _sum: { amount: true },
    });
    return totalPaidOut._sum.amount ?? 0;
  }

  /**
   * Payout totals plus history rows for the earnings dashboard, with every
   * amount converted to the requested target currency.
   */
  async getPayoutSnapshot(
    userId: number,
    targetCurrency: Currency = Currency.USD,
  ): Promise<PayoutSnapshot> {
    const payouts = await this.prisma.payout.findMany({
      where: { userId },
      select: { createdAt: true, amount: true, currency: true, status: true },
      orderBy: { createdAt: 'desc' },
    });

    let paidOut = 0;
    let pending = 0;

    const rows = payouts.map((payout) => {
      const amount = this.currencyConversion.convert(
        payout.amount,
        (payout.currency as Currency) || Currency.USD,
        targetCurrency,
      );

      if ((PAID_OUT_STATUSES as readonly string[]).includes(payout.status)) {
        paidOut += amount;
      } else if (
        (PENDING_STATUSES as readonly string[]).includes(payout.status)
      ) {
        pending += amount;
      }

      return {
        date: payout.createdAt.toISOString(),
        amount,
        currency: targetCurrency,
        status: payout.status,
      };
    });

    return { paidOut, pending, payouts: rows };
  }
}
