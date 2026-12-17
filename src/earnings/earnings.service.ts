import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CurrencyService } from '../common/services/currency.service';
import { EarningsCacheService } from './earnings-cache.service';

export interface EarningRecord {
  id: number;
  amount: number;
  currency: string;
  date: Date;
  source: string | null;
  clipId: number;
}

/**
 * Write-path service for earning records: creation, soft delete, restore,
 * and cache invalidation. Aggregation lives in EarningsAggregationService,
 * exports in EarningsExportService / TaxReportExportService, and payout
 * reads in PayoutSummaryService (Issue #1516).
 */
@Injectable()
export class EarningsService {
  private readonly logger = new Logger(EarningsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: EarningsCacheService,
    private readonly eventEmitter: EventEmitter2,
    private readonly currencyService: CurrencyService,
  ) {}

  async invalidateUserEarningsCache(userId: number): Promise<void> {
    await this.cache.invalidate(userId);
  }

  async createEarning(data: {
    clipId: number;
    amount: number;
    currency?: string;
    date: Date;
    source?: string;
  }) {
    const currency = (data.currency ?? 'USD').toUpperCase();
    this.currencyService.validateCurrency(currency);

    let amountInBaseCurrency: number | null = null;
    let exchangeRate: number | null = null;

    const baseCurrency = this.currencyService.getBaseCurrency();
    if (currency !== baseCurrency) {
      const conversion = await this.currencyService.convertToBaseCurrency(
        data.amount,
        currency,
      );
      amountInBaseCurrency = conversion.amountInBaseCurrency;
      exchangeRate = conversion.rate;
    } else {
      amountInBaseCurrency = data.amount;
      exchangeRate = 1;
    }

    const earning = await this.prisma.earning.create({
      data: {
        clipId: data.clipId,
        amount: data.amount,
        currency,
        amountInBaseCurrency,
        exchangeRate,
        date: data.date,
        source: data.source,
      },
    });

    const clip = await this.prisma.clip.findUnique({
      where: { id: data.clipId },
      include: { video: { select: { userId: true } } },
    });

    if (clip?.video?.userId) {
      const userId = clip.video.userId;
      await this.invalidateUserEarningsCache(userId);

      this.eventEmitter.emit('earnings.updated', {
        userId,
        earningId: earning.id,
        amount: earning.amount,
        currency: earning.currency,
      });
    }

    return earning;
  }

  async softDelete(earningId: number, userId: number) {
    const earning = await this.prisma.earning.findUnique({
      where: { id: earningId },
      include: {
        clip: { include: { video: { select: { userId: true } } } },
      },
    });

    if (!earning || earning.clip.video.userId !== userId || earning.deletedAt !== null) {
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
        clip: { include: { video: { select: { userId: true } } } },
      },
    });

    if (!earning) {
      throw new NotFoundException(`Earning ${earningId} not found`);
    }

    if (earning.deletedAt === null) {
      throw new NotFoundException(
        `Earning ${earningId} is not soft-deleted`,
      );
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
