import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { ConfigService } from '../config/config.service';
import {
  Currency,
  UserCurrencyTotal,
  UserEarningsSummary,
} from './earnings.types';

/** Kept as an alias for existing imports. */
export type CachedEarningsSummary = UserEarningsSummary;

/**
 * Redis cache layer for frequently requested earnings totals.
 *
 * Cache keys:
 *  - earnings:total:{userId}                     — full UserEarningsSummary
 *  - earnings:user:{userId}:total                — lightweight { total, currency }
 *  - earnings:user:{userId}:total:{currency}     — currency-aware aggregated totals
 *
 * TTL is configured via EARNINGS_CACHE_TTL (seconds, default 3600).
 * Redis failures are logged and swallowed so callers fall back to PostgreSQL.
 */
@Injectable()
export class EarningsCacheService {
  private readonly logger = new Logger(EarningsCacheService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  summaryKey(userId: number): string {
    return `earnings:total:${userId}`;
  }

  totalKey(userId: number): string {
    return `earnings:user:${userId}:total`;
  }

  currencyTotalKey(userId: number, currency: Currency): string {
    return `earnings:user:${userId}:total:${currency}`;
  }

  private get ttlSeconds(): number {
    return this.config.earningsCacheTtlSeconds ?? 3600;
  }

  async getSummary(userId: number): Promise<CachedEarningsSummary | null> {
    try {
      const cached = await this.redis.get(this.summaryKey(userId));
      if (cached) {
        return JSON.parse(cached) as CachedEarningsSummary;
      }
    } catch (err) {
      this.logger.error(
        `Redis error reading summary cache: ${(err as Error).message}`,
      );
    }
    return null;
  }

  async setSummary(userId: number, summary: CachedEarningsSummary): Promise<void> {
    try {
      await this.redis.setex(
        this.summaryKey(userId),
        this.ttlSeconds,
        JSON.stringify(summary),
      );
    } catch (err) {
      this.logger.error(
        `Redis error writing summary cache: ${(err as Error).message}`,
      );
    }
  }

  async getTotal(
    userId: number,
  ): Promise<{ total: number; currency: string } | null> {
    try {
      const cached = await this.redis.get(this.totalKey(userId));
      if (cached) {
        return JSON.parse(cached) as { total: number; currency: string };
      }
    } catch (err) {
      this.logger.error(
        `Redis error reading total cache: ${(err as Error).message}`,
      );
    }
    return null;
  }

  async setTotal(
    userId: number,
    value: { total: number; currency: string },
  ): Promise<void> {
    try {
      await this.redis.setex(
        this.totalKey(userId),
        this.ttlSeconds,
        JSON.stringify(value),
      );
    } catch (err) {
      this.logger.error(
        `Redis error writing total cache: ${(err as Error).message}`,
      );
    }
  }

  async getCurrencyTotal(
    userId: number,
    currency: Currency,
  ): Promise<UserCurrencyTotal | null> {
    try {
      const cached = await this.redis.get(
        this.currencyTotalKey(userId, currency),
      );
      if (cached) {
        return JSON.parse(cached) as UserCurrencyTotal;
      }
    } catch (err) {
      this.logger.error(
        `Redis error reading currency total cache: ${(err as Error).message}`,
      );
    }
    return null;
  }

  async setCurrencyTotal(
    userId: number,
    currency: Currency,
    value: UserCurrencyTotal,
  ): Promise<void> {
    try {
      await this.redis.setex(
        this.currencyTotalKey(userId, currency),
        this.ttlSeconds,
        JSON.stringify(value),
      );
    } catch (err) {
      this.logger.error(
        `Redis error writing currency total cache: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Invalidate every earnings cache entry for a user: the summary, the
   * lightweight total, and each currency-aware aggregated total.
   * Called when earnings change (create, webhook, payout completion).
   */
  async invalidate(userId: number): Promise<void> {
    if (!userId) return;
    const keys = [
      this.summaryKey(userId),
      this.totalKey(userId),
      ...Object.values(Currency).map((currency) =>
        this.currencyTotalKey(userId, currency),
      ),
    ];
    try {
      await this.redis.del(...keys);
    } catch (err) {
      this.logger.error(
        `Failed to invalidate earnings cache for user ${userId}: ${(err as Error).message}`,
      );
    }
  }
}
