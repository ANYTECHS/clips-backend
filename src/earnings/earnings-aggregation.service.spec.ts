import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EarningsAggregationService } from './earnings-aggregation.service';
import { PrismaService } from '../prisma/prisma.service';
import { CurrencyConversionService } from './currency-conversion.service';
import { EarningsCacheService } from './earnings-cache.service';
import { PayoutSummaryService } from './payout-summary.service';
import { Currency } from './earnings.types';

describe('EarningsAggregationService', () => {
  let service: EarningsAggregationService;
  let cache: any;
  let payoutSummary: any;
  const findMany = jest.fn();
  const aggregate = jest.fn();
  const transaction = jest.fn((fn) => fn({ earning: { findMany } }));

  beforeEach(async () => {
    findMany.mockReset();
    aggregate.mockReset();
    transaction.mockClear();

    cache = {
      getSummary: jest.fn().mockResolvedValue(null),
      setSummary: jest.fn(),
      getTotal: jest.fn().mockResolvedValue(null),
      setTotal: jest.fn(),
      getCurrencyTotal: jest.fn().mockResolvedValue(null),
      setCurrencyTotal: jest.fn(),
    };
    payoutSummary = {
      getTotalPaidOut: jest.fn().mockResolvedValue(0),
      getPayoutSnapshot: jest
        .fn()
        .mockResolvedValue({ paidOut: 0, pending: 0, payouts: [] }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EarningsAggregationService,
        {
          provide: PrismaService,
          useValue: {
            $transaction: transaction,
            earning: { findMany, aggregate },
          },
        },
        {
          provide: CurrencyConversionService,
          useValue: {
            convert: jest.fn((amount: number) => amount),
          },
        },
        { provide: EarningsCacheService, useValue: cache },
        { provide: PayoutSummaryService, useValue: payoutSummary },
      ],
    }).compile();

    service = module.get(EarningsAggregationService);
  });

  describe('getUserTotalEarnings', () => {
    it('aggregates currency-aware totals and breakdown', async () => {
      findMany.mockResolvedValue([
        { amount: 100, currency: 'USD', source: 'royalty' },
        { amount: 50, currency: 'USD', source: 'subscription' },
      ]);

      const result = await service.getUserTotalEarnings(1, Currency.USD);

      expect(result.total).toBe(150);
      expect(result.currency).toBe('USD');
      expect(result.breakdown).toEqual({ royalties: 100, subscriptions: 50 });
      expect(transaction).toHaveBeenCalled();
      expect(cache.setCurrencyTotal).toHaveBeenCalledWith(
        1,
        Currency.USD,
        expect.objectContaining({ total: 150 }),
      );
    });

    it('serves the cached currency total without touching the database', async () => {
      const cached = {
        total: 150,
        currency: Currency.USD,
        breakdown: { royalties: 100, subscriptions: 50 },
      };
      cache.getCurrencyTotal.mockResolvedValue(cached);

      const result = await service.getUserTotalEarnings(1, Currency.USD);

      expect(result).toEqual(cached);
      expect(transaction).not.toHaveBeenCalled();
    });
  });

  describe('getUserEarningsSummary', () => {
    it('returns the cached summary when available', async () => {
      const cached = {
        totalEarned: 100,
        totalPaidOut: 50,
        availableBalance: 50,
        currency: 'USD',
      };
      cache.getSummary.mockResolvedValue(cached);

      const result = await service.getUserEarningsSummary(1);

      expect(result).toEqual(cached);
      expect(aggregate).not.toHaveBeenCalled();
    });

    it('composes earned totals with payout figures on cache miss', async () => {
      aggregate.mockResolvedValue({ _sum: { amountInBaseCurrency: 200 } });
      payoutSummary.getTotalPaidOut.mockResolvedValue(80);

      const result = await service.getUserEarningsSummary(1);

      expect(result.totalEarned).toBe(200);
      expect(result.totalPaidOut).toBe(80);
      expect(result.availableBalance).toBe(120);
      expect(cache.setSummary).toHaveBeenCalled();
    });

    it('exposes the available balance directly', async () => {
      cache.getSummary.mockResolvedValue({
        totalEarned: 200,
        totalPaidOut: 80,
        availableBalance: 120,
        currency: 'USD',
      });

      await expect(service.getAvailableBalance(1)).resolves.toBe(120);
    });
  });

  describe('getUserTotalEarningsCached', () => {
    it('returns the cached lightweight total when available', async () => {
      const cached = { total: 2500.5, currency: 'USD' };
      cache.getTotal.mockResolvedValue(cached);

      const result = await service.getUserTotalEarningsCached(1);
      expect(result).toEqual(cached);
      expect(aggregate).not.toHaveBeenCalled();
    });

    it('computes from the database on cache miss and repopulates it', async () => {
      aggregate.mockResolvedValue({ _sum: { amountInBaseCurrency: 1250.5 } });

      const result = await service.getUserTotalEarningsCached(1);

      expect(result.total).toBe(1250.5);
      expect(result.currency).toBe('USD');
      expect(cache.setTotal).toHaveBeenCalledWith(1, {
        total: 1250.5,
        currency: 'USD',
      });
    });

    it('still answers when Redis is unavailable', async () => {
      cache.getTotal.mockResolvedValue(null);
      cache.setTotal.mockResolvedValue(undefined);
      aggregate.mockResolvedValue({ _sum: { amountInBaseCurrency: 500 } });

      const result = await service.getUserTotalEarningsCached(1);
      expect(result.total).toBe(500);
      expect(result.currency).toBe('USD');
    });
  });

  describe('getEarningsByPeriod', () => {
    it('returns items for the period', async () => {
      findMany.mockResolvedValue([
        {
          id: 1,
          amount: 10,
          currency: 'USD',
          source: 'royalty',
          date: new Date('2025-06-01T00:00:00.000Z'),
          clip: { title: 'Clip A' },
        },
      ]);

      const result = await service.getEarningsByPeriod(
        1,
        new Date('2025-01-01'),
        new Date('2025-12-31'),
        Currency.USD,
      );

      expect(result.total).toBe(10);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].clipTitle).toBe('Clip A');
    });

    it('rejects invalid date ranges', async () => {
      await expect(
        service.getEarningsByPeriod(
          1,
          new Date('2025-12-31'),
          new Date('2025-01-01'),
          Currency.USD,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('aggregateEarnings', () => {
    it('sums royalties and subscriptions separately', () => {
      const result = service.aggregateEarnings(
        [
          { amount: 20, currency: 'USD', source: 'royalty' },
          { amount: 5, currency: 'USD', source: 'subscription' },
          { amount: 3, currency: 'USD', source: 'other' },
        ],
        Currency.USD,
      );

      expect(result.total).toBe(28);
      expect(result.breakdown.royalties).toBe(20);
      expect(result.breakdown.subscriptions).toBe(5);
    });
  });

  describe('getEarningsDashboard', () => {
    it('takes payout figures from PayoutSummaryService', async () => {
      findMany.mockResolvedValue([
        { amount: 30, currency: 'USD', source: 'royalty', date: new Date() },
      ]);
      payoutSummary.getPayoutSnapshot.mockResolvedValue({
        paidOut: 20,
        pending: 5,
        payouts: [
          {
            date: new Date('2025-01-01T00:00:00.000Z').toISOString(),
            amount: 20,
            currency: Currency.USD,
            status: 'completed',
          },
        ],
      });

      const result = await service.getEarningsDashboard(1, 1, 20, Currency.USD);

      expect(result.totalEarned).toBe(30);
      expect(result.paidOut).toBe(20);
      expect(result.pendingPayout).toBe(5);
      expect(result.history).toHaveLength(2);
      expect(payoutSummary.getPayoutSnapshot).toHaveBeenCalledWith(1, Currency.USD);
    });
  });
});
