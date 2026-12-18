import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CurrencyService } from '../common/services/currency.service';
import { EarningsCacheService } from './earnings-cache.service';
import { clipOwnerInclude } from '../prisma/query-helpers';

@Injectable()
export class EarningsService {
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
      include: clipOwnerInclude,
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
}
