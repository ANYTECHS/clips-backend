import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Currency, EarningsBreakdown } from './earnings.types';
import { CurrencyConversionService } from './currency-conversion.service';
import { RedisService } from '../redis/redis.service';
import { ConfigService } from '../config/config.service';
import { EarningsCacheService } from './earnings-cache.service';
import { clipOwnerInclude, userEarningsWhere } from '../prisma/query-helpers';

export interface EarningsBreakdownResult {
  royalties: number;
  subscriptions: number;
}

export interface UserEarningsSummary {
  totalEarned: number;
  totalPaidOut: number;
  availableBalance: number;
  currency: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundBreakdown(
  breakdown: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(breakdown).map(([platform, amount]) => [
      platform,
      round2(amount),
    ]),
  );
}

interface MonthlySummaryRecord {
  totalAmount: number;
  currency: string;
  platformBreakdown: Record<string, number> | null;
}

interface MonthlySummaryReader {
  findMany(args: {
    where: {
      userId: number;
      year: number;
      month: number;
      currency?: string;
    };
    orderBy: { currency: 'asc' };
  }): Promise<MonthlySummaryRecord[]>;
}

interface MonthlyEarningRecord {
  amount: number;
  currency: string | null;
  clip: { platform: string | null } | null;
}

interface MonthlyEarningReader {
  findMany(args: {
    where: {
      clip: { video: { userId: number } };
      deletedAt: null;
      date: { gte: Date; lt: Date };
      currency?: string;
    };
    select: {
      amount: true;
      currency: true;
      clip: { select: { platform: true } };
    };
  }): Promise<MonthlyEarningRecord[]>;
}

@Injectable()
export class EarningsAggregationService {
  private readonly logger = new Logger(EarningsAggregationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly currencyConversion: CurrencyConversionService,
    private readonly redisService: RedisService,
    private readonly config: ConfigService,
    private readonly earningsCache: EarningsCacheService,
  ) {}

  private getCacheKey(userId: number, targetCurrency: Currency): string {
    return `earnings:user:${userId}:total:${targetCurrency}`;
  }

  public async invalidateUserEarningsCache(userId: number): Promise<void> {
    const currencies = Object.values(Currency);
    for (const currency of currencies) {
      const key = this.getCacheKey(userId, currency);
      try {
        await this.redisService.del(key);
      } catch (err) {
        this.logger.error(`Redis error deleting cache: ${err.message}`);
      }
    }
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
    earnings: Array<{
      amount: number;
      currency: string;
      source: string | null;
    }>,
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

  async getUserTotalEarnings(
    userId: number,
    targetCurrency: Currency = Currency.USD,
  ) {
    const cacheKey = this.getCacheKey(userId, targetCurrency);

    try {
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        this.logger.log(
          `Cache hit for user ${userId} earnings total in ${targetCurrency}`,
        );
        return JSON.parse(cached);
      }
    } catch (err) {
      this.logger.error(`Redis error reading cache: ${err.message}`);
    }

    this.logger.log(
      `Cache miss for user ${userId} earnings total in ${targetCurrency}`,
    );
    const earnings = await this.prisma.$transaction((tx) =>
      tx.earning.findMany({
        where: userEarningsWhere(userId),
        select: { amount: true, currency: true, source: true },
      }),
    );

    const aggregated = this.aggregateEarnings(earnings, targetCurrency);
    const result = {
      ...aggregated,
      currency: targetCurrency,
    };

    try {
      await this.redisService.setex(
        cacheKey,
        this.config.earningsCacheTtlSeconds ?? 3600,
        JSON.stringify(result),
      );
    } catch (err) {
      this.logger.error(`Redis error writing cache: ${err.message}`);
    }

    return result;
  }

  /**
   * Lifetime earnings summary for a user: total earned, total paid out, and
   * available balance. Served from Redis when available; falls back to
   * PostgreSQL on miss or Redis failure. Response shape is identical
   * regardless of cache source.
   */
  async getUserEarningsSummary(
    userId: number,
    tx?: any,
  ): Promise<UserEarningsSummary> {
    if (!tx) {
      const cached = await this.earningsCache.getSummary(userId);
      if (cached) {
        return cached;
      }
    }

    const client = tx ?? this.prisma;

    const totalEarnings = await client.earning.aggregate({
      where: userEarningsWhere(userId),
      _sum: { amountInBaseCurrency: true },
    });

    const totalPaidOut = await client.payout.aggregate({
      where: { userId, status: { in: ['completed', 'processing'] } },
      _sum: { amount: true },
    });

    const totalEarned = totalEarnings._sum.amountInBaseCurrency ?? 0;
    const paid = totalPaidOut._sum.amount ?? 0;

    const result: UserEarningsSummary = {
      totalEarned,
      totalPaidOut: paid,
      availableBalance: totalEarned - paid,
      currency: 'USD',
    };

    if (!tx) {
      await this.earningsCache.setSummary(userId, result);
    }

    return result;
  }

  /**
   * Lightweight cached total used by GET /earnings.
   * Identical response whether data comes from Redis or PostgreSQL.
   */
  async getUserTotalEarningsCached(
    userId: number,
  ): Promise<{ total: number; currency: string }> {
    const cached = await this.earningsCache.getTotal(userId);
    if (cached) {
      return cached;
    }

    const total = await this.getUserTotalEarningsFromDb(userId);
    const result = {
      total,
      currency: 'USD',
    };

    await this.earningsCache.setTotal(userId, result);
    return result;
  }

  async getUserTotalEarningsFromDb(userId: number): Promise<number> {
    const totalEarnings = await this.prisma.earning.aggregate({
      where: userEarningsWhere(userId),
      _sum: { amountInBaseCurrency: true },
    });
    return totalEarnings._sum.amountInBaseCurrency ?? 0;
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
          ...userEarningsWhere(userId),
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
      where: userEarningsWhere(userId),
      select: { amount: true, currency: true, source: true, date: true },
    });

    const aggregated = this.aggregateEarnings(earnings, targetCurrency);
    const totalEarned = aggregated.total;

    const payouts = await this.prisma.payout.findMany({
      where: { userId },
      select: { amount: true, currency: true, status: true, createdAt: true },
    });

    const paidOut = payouts
      .filter((p) => p.status === 'completed')
      .reduce(
        (sum, p) =>
          sum +
          this.currencyConversion.convert(
            p.amount,
            (p.currency as Currency) || Currency.USD,
            targetCurrency,
          ),
        0,
      );

    const pendingPayout = payouts
      .filter((p) => p.status === 'pending' || p.status === 'processing')
      .reduce(
        (sum, p) =>
          sum +
          this.currencyConversion.convert(
            p.amount,
            (p.currency as Currency) || Currency.USD,
            targetCurrency,
          ),
        0,
      );

    const historyItems: any[] = [
      ...earnings.map((e) => ({
        date: e.date.toISOString(),
        amount: this.currencyConversion.convert(
          e.amount,
          (e.currency as Currency) || Currency.USD,
          targetCurrency,
        ),
        currency: targetCurrency,
        type: e.source as 'royalty' | 'subscription',
      })),
      ...payouts.map((p) => ({
        date: p.createdAt.toISOString(),
        amount: this.currencyConversion.convert(
          p.amount,
          (p.currency as Currency) || Currency.USD,
          targetCurrency,
        ),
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

  async getLeaderboard(limit = 10) {
    const enabled = this.config.leaderboardEnabled;
    if (!enabled) {
      return [];
    }

    const earnings = await this.prisma.earning.findMany({
      where: { deletedAt: null },
      select: {
        amount: true,
        currency: true,
        clip: { select: { video: { select: { userId: true } } } },
      },
    });

    const totals = new Map<number, number>();
    for (const e of earnings) {
      const uid = e.clip.video.userId;
      const convertedAmount = this.currencyConversion.convert(
        e.amount,
        (e.currency as Currency) || Currency.USD,
        Currency.USD,
      );
      totals.set(uid, (totals.get(uid) ?? 0) + convertedAmount);
    }

    const sorted = Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit);

    return sorted.map(([, total], index) => ({
      rank: index + 1,
      label: `Creator #${index + 1}`,
      totalEarned: total,
    }));
  }

  async getEarningsByPlatform(
    userId: number,
    from?: string,
    to?: string,
    currency?: string,
  ) {
    const targetCurrency = (currency?.toUpperCase() || 'USD') as Currency;
    if (!Object.values(Currency).includes(targetCurrency)) {
      throw new Error(
        `Unsupported currency: ${currency}. Supported: ${Object.values(Currency).join(', ')}`,
      );
    }
    const where: any = userEarningsWhere(userId);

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

  async getMonthlySummary(
    userId: number,
    year: number,
    month: number,
    currency?: string,
  ) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException(
        'Invalid year. Use YYYY between 2000-2100.',
      );
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('Invalid month. Use 1-12.');
    }
    const normalizedCurrency = currency?.toUpperCase();
    const currencyFilter = normalizedCurrency
      ? { currency: normalizedCurrency }
      : {};
    const monthlyEarning = this.prisma.monthlyEarning as MonthlySummaryReader;
    const summaries = await monthlyEarning.findMany({
      where: { userId, year, month, ...currencyFilter },
      orderBy: { currency: 'asc' },
    });

    if (summaries.length === 0) {
      const from = new Date(Date.UTC(year, month - 1, 1));
      const to = new Date(Date.UTC(year, month, 1));
      const earning = this.prisma.earning as MonthlyEarningReader;
      const earnings = await earning.findMany({
        where: {
          ...userEarningsWhere(userId),
          date: { gte: from, lt: to },
          ...currencyFilter,
        },
        select: {
          amount: true,
          currency: true,
          clip: { select: { platform: true } },
        },
      });
      const buckets = new Map<
        string,
        { totalAmount: number; platformBreakdown: Record<string, number> }
      >();

      for (const earning of earnings) {
        const earningCurrency = (earning.currency || 'USD').toUpperCase();
        if (normalizedCurrency && earningCurrency !== normalizedCurrency) {
          continue;
        }
        const bucket = buckets.get(earningCurrency) ?? {
          totalAmount: 0,
          platformBreakdown: {},
        };
        const platform = earning.clip?.platform || 'unknown';
        bucket.totalAmount += earning.amount;
        bucket.platformBreakdown[platform] =
          (bucket.platformBreakdown[platform] || 0) + earning.amount;
        buckets.set(earningCurrency, bucket);
      }

      return {
        userId,
        year,
        month,
        items: [...buckets.entries()]
          .sort(([currencyA], [currencyB]) =>
            currencyA.localeCompare(currencyB),
          )
          .map(([earningCurrency, bucket]) => ({
            totalAmount: round2(bucket.totalAmount),
            currency: earningCurrency,
            platformBreakdown: roundBreakdown(bucket.platformBreakdown),
          })),
        generated: false,
      };
    }

    return {
      userId,
      year,
      month,
      items: summaries.map((summary) => ({
        totalAmount: summary.totalAmount,
        currency: summary.currency,
        platformBreakdown: roundBreakdown(summary.platformBreakdown ?? {}),
      })),
      generated: true,
    };
  }

  async softDelete(earningId: number, userId: number) {
    const earning = await this.prisma.earning.findUnique({
      where: { id: earningId },
      include: {
        clip: { include: clipOwnerInclude },
      },
    });

    if (
      !earning ||
      earning.clip.video.userId !== userId ||
      earning.deletedAt !== null
    ) {
      throw new NotFoundException(`Earning ${earningId} not found`);
    }

    await this.prisma.earning.update({
      where: { id: earningId },
      data: { deletedAt: new Date() },
    });

    await this.invalidateUserEarningsCache(userId);
    this.logger.log(
      `Soft-deleted earning ${earningId} for user ${userId} and invalidated cache`,
    );

    return { message: 'Earning deleted successfully' };
  }

  /**
   * Admin recovery: clear deletedAt so the earning re-enters normal queries
   * and aggregation jobs.
   */
  async restore(earningId: number) {
    const earning = await this.prisma.earning.findUnique({
      where: { id: earningId },
      include: {
        clip: { include: clipOwnerInclude },
      },
    });

    if (!earning) {
      throw new NotFoundException(`Earning ${earningId} not found`);
    }

    if (earning.deletedAt === null) {
      throw new NotFoundException(`Earning ${earningId} is not soft-deleted`);
    }

    const restored = await this.prisma.earning.update({
      where: { id: earningId },
      data: { deletedAt: null },
    });

    const ownerId = earning.clip.video.userId;
    await this.invalidateUserEarningsCache(ownerId);
    this.logger.log(`Restored earning ${earningId} for user ${ownerId}`);

    return {
      message: 'Earning restored successfully',
      id: restored.id,
      deletedAt: restored.deletedAt,
    };
  }
}
