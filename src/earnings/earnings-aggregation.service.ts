import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Currency, EarningsBreakdown, UserEarningsSummary } from './earnings.types';
import { CurrencyConversionService } from './currency-conversion.service';
import { EarningsCacheService } from './earnings-cache.service';
import { PayoutSummaryService } from './payout-summary.service';

/**
 * Read-path aggregation for earnings: totals, per-period and per-platform
 * breakdowns, dashboard composition, and monthly summaries.
 *
 * Payout figures come exclusively from PayoutSummaryService and record
 * mutations (create / soft-delete / restore) live in EarningsService, so this
 * class never mixes export or write responsibilities in (Issue #1516).
 */
@Injectable()
export class EarningsAggregationService {
  private readonly logger = new Logger(EarningsAggregationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly currencyConversion: CurrencyConversionService,
    private readonly cache: EarningsCacheService,
    private readonly payoutSummary: PayoutSummaryService,
  ) {}

  private userEarningsWhere(userId: number) {
    return {
      clip: { video: { userId } },
      deletedAt: null,
    };
  }

  private validatePeriod(startDate: Date, endDate: Date) {
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException(
        'Invalid date range: startDate and endDate must be valid ISO 8601 dates.',
      );
    }
    if (startDate > endDate) {
      throw new BadRequestException(
        'Invalid date range: startDate must be on or before endDate.',
      );
    }
  }

  public aggregateEarnings(
    earnings: Array<{ amount: number; currency: string; source: string | null }>,
    targetCurrency: Currency = Currency.USD,
  ): { total: number; breakdown: EarningsBreakdown } {
    let total = 0;
    let royalties = 0;
    let subscriptions = 0;

    for (const e of earnings) {
      const convertedAmount = this.currencyConversion.convert(
        e.amount,
        (e.currency as Currency) || Currency.USD,
        targetCurrency,
      );

      total += convertedAmount;

      if (e.source === 'royalty') {
        royalties += convertedAmount;
      } else if (e.source === 'subscription') {
        subscriptions += convertedAmount;
      }
    }

    return { total, breakdown: { royalties, subscriptions } };
  }

  /**
   * Full lifetime earnings summary for a user: earned, paid out, and the
   * available balance. Served from Redis when available; falls back to
   * PostgreSQL on miss or Redis failure. Response shape is identical
   * regardless of cache source.
   */
  async getUserEarningsSummary(
    userId: number,
    tx?: any,
  ): Promise<UserEarningsSummary> {
    if (!tx) {
      const cached = await this.cache.getSummary(userId);
      if (cached) {
        return cached;
      }
    }

    const totalEarned = await this.getUserTotalEarningsFromDb(userId, tx);
    const paid = await this.payoutSummary.getTotalPaidOut(userId, tx);

    const result: UserEarningsSummary = {
      totalEarned,
      totalPaidOut: paid,
      availableBalance: totalEarned - paid,
      currency: 'USD',
    };

    if (!tx) {
      await this.cache.setSummary(userId, result);
    }

    return result;
  }

  async getAvailableBalance(userId: number): Promise<number> {
    const summary = await this.getUserEarningsSummary(userId);
    return summary.availableBalance;
  }

  /**
   * Lightweight cached total used by GET /earnings.
   * Identical response whether data comes from Redis or PostgreSQL.
   */
  async getUserTotalEarningsCached(
    userId: number,
  ): Promise<{ total: number; currency: string }> {
    const cached = await this.cache.getTotal(userId);
    if (cached) {
      return cached;
    }

    const total = await this.getUserTotalEarningsFromDb(userId);
    const result = {
      total,
      currency: 'USD',
    };

    await this.cache.setTotal(userId, result);
    return result;
  }

  async getUserTotalEarningsFromDb(userId: number, tx?: any): Promise<number> {
    const client = tx ?? this.prisma;
    const totalEarnings = await client.earning.aggregate({
      where: { clip: { video: { userId } }, deletedAt: null },
      _sum: { amountInBaseCurrency: true },
    });
    return totalEarnings._sum.amountInBaseCurrency ?? 0;
  }

  /**
   * Currency-aware lifetime total with a royalties/subscriptions breakdown,
   * cached per target currency.
   */
  async getUserTotalEarnings(
    userId: number,
    targetCurrency: Currency = Currency.USD,
  ) {
    const cached = await this.cache.getCurrencyTotal(userId, targetCurrency);
    if (cached) {
      this.logger.log(
        `Cache hit for user ${userId} earnings total in ${targetCurrency}`,
      );
      return cached;
    }

    this.logger.log(
      `Cache miss for user ${userId} earnings total in ${targetCurrency}`,
    );
    const earnings = await this.prisma.$transaction((tx) =>
      tx.earning.findMany({
        where: this.userEarningsWhere(userId),
        select: { amount: true, currency: true, source: true },
      }),
    );

    const aggregated = this.aggregateEarnings(earnings, targetCurrency);
    const result = {
      ...aggregated,
      currency: targetCurrency,
    };

    await this.cache.setCurrencyTotal(userId, targetCurrency, result);

    return result;
  }

  async getEarningsByPeriod(
    userId: number,
    startDate: Date,
    endDate: Date,
    targetCurrency: Currency = Currency.USD,
  ) {
    this.validatePeriod(startDate, endDate);

    const periodEnd = new Date(endDate);
    periodEnd.setUTCHours(23, 59, 59, 999);

    const earnings = await this.prisma.$transaction((tx) =>
      tx.earning.findMany({
        where: {
          ...this.userEarningsWhere(userId),
          date: { gte: startDate, lte: periodEnd },
        },
        select: {
          id: true,
          amount: true,
          currency: true,
          source: true,
          date: true,
          clip: { select: { title: true } },
        },
        orderBy: { date: 'desc' },
      }),
    );

    const aggregated = this.aggregateEarnings(earnings, targetCurrency);

    return {
      startDate: startDate.toISOString(),
      endDate: periodEnd.toISOString(),
      total: aggregated.total,
      currency: targetCurrency,
      breakdown: aggregated.breakdown,
      items: earnings.map((earning) => {
        const convertedAmount = this.currencyConversion.convert(
          earning.amount,
          (earning.currency as Currency) || Currency.USD,
          targetCurrency,
        );
        return {
          id: earning.id,
          amount: convertedAmount,
          currency: targetCurrency,
          source: earning.source,
          date: earning.date.toISOString(),
          clipTitle: earning.clip.title,
        };
      }),
    };
  }

  async getEarningsDashboard(
    userId: number,
    page = 1,
    limit = 20,
    targetCurrency: Currency = Currency.USD,
  ) {
    const earnings = await this.prisma.earning.findMany({
      where: { clip: { video: { userId } }, deletedAt: null },
      select: { amount: true, currency: true, source: true, date: true },
    });

    const aggregated = this.aggregateEarnings(earnings, targetCurrency);
    const totalEarned = aggregated.total;

    const { paidOut, pending: pendingPayout, payouts } =
      await this.payoutSummary.getPayoutSnapshot(userId, targetCurrency);

    const historyItems: Array<{
      date: string;
      amount: number;
      currency: Currency;
      type: string;
    }> = [
      ...earnings.map((e) => ({
        date: e.date.toISOString(),
        amount: this.currencyConversion.convert(
          e.amount,
          (e.currency as Currency) || Currency.USD,
          targetCurrency,
        ),
        currency: targetCurrency,
        type: e.source ?? 'other',
      })),
      ...payouts.map((p) => ({
        date: p.date,
        amount: p.amount,
        currency: targetCurrency,
        type: 'payout' as const,
      })),
    ];

    historyItems.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

    const start = (page - 1) * limit;
    const paginatedHistory = historyItems.slice(start, start + limit);

    return {
      totalEarned,
      currency: targetCurrency,
      pendingPayout,
      paidOut,
      breakdown: aggregated.breakdown,
      history: paginatedHistory,
    };
  }

  async getEarningsByPlatform(
    userId: number,
    from?: string,
    to?: string,
    currency?: string,
  ) {
    const targetCurrency = ((currency?.toUpperCase() || 'USD') as Currency);
    if (!Object.values(Currency).includes(targetCurrency)) {
      throw new Error(
        `Unsupported currency: ${currency}. Supported: ${Object.values(Currency).join(', ')}`,
      );
    }
    const where: any = {
      clip: { video: { userId } },
      deletedAt: null,
    };

    if (from || to) {
      where.date = {};
      if (from) {
        where.date.gte = new Date(from);
      }
      if (to) {
        where.date.lte = new Date(to);
      }
    }

    const earnings = await this.prisma.earning.findMany({
      where,
      select: {
        amount: true,
        currency: true,
        source: true,
      },
    });

    const platformMap = new Map<string, { amount: number; count: number }>();

    for (const earning of earnings) {
      const platform = earning.source || 'unknown';
      const convertedAmount = this.currencyConversion.convert(
        earning.amount,
        (earning.currency as Currency) || Currency.USD,
        targetCurrency,
      );

      const prev = platformMap.get(platform) || { amount: 0, count: 0 };
      platformMap.set(platform, {
        amount: prev.amount + convertedAmount,
        count: prev.count + 1,
      });
    }

    const data = Array.from(platformMap.entries())
      .map(([platform, v]) => ({
        platform,
        amount: v.amount,
        currency: targetCurrency,
        totalEarnings: v.amount,
        count: v.count,
      }))
      .sort((a, b) => b.amount - a.amount);

    const totalEarnings = data.reduce((sum, d) => sum + d.amount, 0);

    return {
      data,
      totalEarnings,
      currency: targetCurrency,
    };
  }

  async getMonthlySummary(userId: number, year: number, month: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new Error('Invalid year. Use YYYY between 2000-2100.');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error('Invalid month. Use 1-12.');
    }
    const summary = await this.prisma.monthlyEarning.findUnique({
      where: { userId_year_month: { userId, year, month } },
    });
    if (!summary) {
      // Fallback: compute live from period (UTC) when cron has not run yet
      const from = new Date(Date.UTC(year, month - 1, 1));
      const to = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
      const period = await this.getEarningsByPeriod(
        userId,
        from,
        to,
        Currency.USD,
      );
      return {
        userId,
        year,
        month,
        totalAmount: period.total,
        currency: period.currency,
        platformBreakdown: period.items.reduce(
          (acc: Record<string, number>, i: any) => {
            acc[i.source || 'unknown'] = (acc[i.source || 'unknown'] || 0) + i.amount;
            return acc;
          },
          {},
        ),
        generated: false,
      };
    }
    return { ...summary, generated: true };
  }
}
