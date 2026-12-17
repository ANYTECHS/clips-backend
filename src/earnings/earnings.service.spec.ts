import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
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
      earning: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      clip: { findUnique: jest.fn() },
    };
    cache = { invalidate: jest.fn() };
    eventEmitter = { emit: jest.fn() };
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
    it('delegates to the cache layer', async () => {
      await service.invalidateUserEarningsCache(42);
      expect(cache.invalidate).toHaveBeenCalledWith(42);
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

    it('converts non-base currencies before persisting', async () => {
      currencyService.getBaseCurrency.mockReturnValue('USD');
      currencyService.convertToBaseCurrency.mockResolvedValue({
        amountInBaseCurrency: 11.5,
        rate: 0.92,
      });
      prisma.earning.create.mockResolvedValue({ id: 2 });
      prisma.clip.findUnique.mockResolvedValue(null);

      await service.createEarning({
        clipId: 10,
        amount: 10,
        currency: 'eur',
        date: new Date(),
      });

      expect(currencyService.validateCurrency).toHaveBeenCalledWith('EUR');
      expect(prisma.earning.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'EUR',
            amountInBaseCurrency: 11.5,
            exchangeRate: 0.92,
          }),
        }),
      );
    });
  });

  describe('softDelete', () => {
    it('sets deletedAt and invalidates the cache', async () => {
      prisma.earning.findUnique.mockResolvedValue({
        id: 1,
        deletedAt: null,
        clip: { video: { userId: 42 } },
      });
      prisma.earning.update.mockResolvedValue({ id: 1, deletedAt: new Date() });

      const result = await service.softDelete(1, 42);

      expect(result.message).toMatch(/deleted/i);
      expect(prisma.earning.update).toHaveBeenCalledWith({
        where: { id: 1 },
        data: { deletedAt: expect.any(Date) },
      });
      expect(cache.invalidate).toHaveBeenCalledWith(42);
    });

    it('throws for missing, foreign, or already-deleted earnings', async () => {
      prisma.earning.findUnique.mockResolvedValue(null);
      await expect(service.softDelete(1, 42)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      prisma.earning.findUnique.mockResolvedValue({
        id: 1,
        deletedAt: null,
        clip: { video: { userId: 99 } },
      });
      await expect(service.softDelete(1, 42)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      prisma.earning.findUnique.mockResolvedValue({
        id: 1,
        deletedAt: new Date(),
        clip: { video: { userId: 42 } },
      });
      await expect(service.softDelete(1, 42)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('restore', () => {
    it('clears deletedAt for admin recovery', async () => {
      prisma.earning.findUnique.mockResolvedValue({
        id: 5,
        deletedAt: new Date(),
        clip: { video: { userId: 7 } },
      });
      prisma.earning.update.mockResolvedValue({ id: 5, deletedAt: null });

      const result = await service.restore(5);

      expect(result).toEqual({
        message: 'Earning restored successfully',
        id: 5,
        deletedAt: null,
      });
      expect(prisma.earning.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: { deletedAt: null },
      });
      expect(cache.invalidate).toHaveBeenCalledWith(7);
    });

    it('throws when the earning is not soft-deleted', async () => {
      prisma.earning.findUnique.mockResolvedValue({
        id: 5,
        deletedAt: null,
        clip: { video: { userId: 7 } },
      });

      await expect(service.restore(5)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
