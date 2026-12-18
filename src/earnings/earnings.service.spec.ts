import { Test, TestingModule } from '@nestjs/testing';
import { EarningsService } from './earnings.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CurrencyService } from '../common/services/currency.service';
import { EarningsCacheService } from './earnings-cache.service';

describe('EarningsService', () => {
  let service: EarningsService;
  let prisma: any;
  let cache: any;
  let eventEmitter: any;
  let currencyService: any;

  beforeEach(async () => {
    prisma = {
      earning: { create: jest.fn() },
      clip: { findUnique: jest.fn() },
    };
    cache = {
      invalidate: jest.fn(),
    };
    eventEmitter = {
      emit: jest.fn(),
    };
    currencyService = {
      getBaseCurrency: jest.fn().mockReturnValue('USD'),
      validateCurrency: jest.fn(),
      convertToBaseCurrency: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EarningsService,
        { provide: PrismaService, useValue: prisma },
        { provide: EarningsCacheService, useValue: cache },
        { provide: EventEmitter2, useValue: eventEmitter },
        { provide: CurrencyService, useValue: currencyService },
      ],
    }).compile();

    service = module.get(EarningsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('invalidateUserEarningsCache', () => {
    it('delegates to the cache service', async () => {
      await service.invalidateUserEarningsCache(7);
      expect(cache.invalidate).toHaveBeenCalledWith(7);
    });
  });

  describe('createEarning', () => {
    it('invalidates cache and emits earnings.updated', async () => {
      prisma.earning.create.mockResolvedValue({
        id: 1,
        clipId: 10,
        amount: 25,
        currency: 'USD',
      });
      prisma.clip.findUnique.mockResolvedValue({
        id: 10,
        video: { userId: 42 },
      });

      await service.createEarning({
        clipId: 10,
        amount: 25,
        date: new Date(),
        source: 'test',
      });

      expect(cache.invalidate).toHaveBeenCalledWith(42);
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'earnings.updated',
        expect.objectContaining({ userId: 42, earningId: 1 }),
      );
    });
  });
});
