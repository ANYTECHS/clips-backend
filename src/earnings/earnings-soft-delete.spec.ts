import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EarningsService } from './earnings.service';
import { PrismaService } from '../prisma/prisma.service';
import { EarningsCacheService } from './earnings-cache.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CurrencyService } from '../common/services/currency.service';

describe('EarningsService soft delete and restore', () => {
  let service: EarningsService;
  let prisma: any;
  let cache: { invalidate: jest.Mock };

  beforeEach(async () => {
    prisma = {
      earning: {
        findUnique: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
      clip: { findUnique: jest.fn() },
    };
    cache = { invalidate: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EarningsService,
        { provide: PrismaService, useValue: prisma },
        { provide: EarningsCacheService, useValue: cache },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        {
          provide: CurrencyService,
          useValue: {
            getBaseCurrency: () => 'USD',
            validateCurrency: jest.fn(),
            convertToBaseCurrency: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get(EarningsService);
  });

  it('soft-deletes by setting deletedAt', async () => {
    prisma.earning.findUnique.mockResolvedValue({
      id: 1,
      deletedAt: null,
      clip: { video: { userId: 42 } },
    });
    prisma.earning.update.mockResolvedValue({
      id: 1,
      deletedAt: new Date(),
    });

    const result = await service.softDelete(1, 42);

    expect(result.message).toMatch(/deleted/i);
    expect(prisma.earning.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { deletedAt: expect.any(Date) },
    });
    expect(cache.invalidate).toHaveBeenCalledWith(42);
  });

  it('returns 404 for missing, foreign, or already-deleted earnings', async () => {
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

  it('restores a soft-deleted earning for admin recovery', async () => {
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

  it('restore returns 404 when earning is not soft-deleted', async () => {
    prisma.earning.findUnique.mockResolvedValue({
      id: 5,
      deletedAt: null,
      clip: { video: { userId: 7 } },
    });

    await expect(service.restore(5)).rejects.toBeInstanceOf(NotFoundException);
  });
});
