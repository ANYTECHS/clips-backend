import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import * as StellarSdk from '@stellar/stellar-sdk';

import { PayoutProcessingService } from './payout-processing.service';
import { PrismaService } from '../prisma/prisma.service';
import { StellarService } from '../stellar/stellar.service';
import { PayoutReceiptService } from './payout-receipt.service';
import { PayoutValidationService } from './payout-validation.service';
import { PayoutRetryStrategyService } from './payout-retry-strategy.service';
import { StellarPayoutVerificationService } from './stellar-payout-verification.service';
import { EarningsService } from '../earnings/earnings.service';
import { PAYOUT_RETRY_QUEUE } from './payout-retry.queue';
import { PAYOUT_STATUSES } from './payouts.constants';

const mockPlatformAddress = StellarSdk.Keypair.random().publicKey();

describe('PayoutProcessingService', () => {
  let service: PayoutProcessingService;

  const prisma = {
    payout: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    earningsAuditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    $transaction: jest.fn(),
  };

  const stellarService = {
    horizonUrl: 'https://horizon-testnet.stellar.org',
    networkPassphrase: 'Test SDF Network ; September 2015',
    getAccountBalance: jest.fn(),
    validateAddress: jest.fn().mockReturnValue({ valid: true }),
  };

  const payoutReceiptService = {
    generateAndSendReceipt: jest.fn().mockResolvedValue(undefined),
  };

  const payoutValidation = {
    assertStellarInitiable: jest.fn().mockResolvedValue(undefined),
    assertNotCompleted: jest.fn(),
    assertProcessable: jest.fn(),
    getPlatformWalletAddress: jest.fn().mockReturnValue(mockPlatformAddress),
    assertValidDestination: jest.fn((addr: string) => addr),
    assertSufficientPlatformBalance: jest.fn(),
    assertMinimumPayout: jest.fn().mockResolvedValue(undefined),
  };

  const retryStrategy = {
    shouldRetry: jest.fn().mockReturnValue(false),
    getNextRetryTime: jest.fn().mockReturnValue(new Date(Date.now() + 60_000)),
    getMaxRetries: jest.fn().mockReturnValue(3),
  };

  const stellarVerification = {
    verifyPayoutTransaction: jest.fn(),
  };

  const earningsService = {
    invalidateUserEarningsCache: jest.fn().mockResolvedValue(undefined),
  };

  const retryQueue = { add: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    delete process.env.STELLAR_PLATFORM_SECRET;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PayoutProcessingService,
        { provide: PrismaService, useValue: prisma },
        { provide: StellarService, useValue: stellarService },
        { provide: PayoutReceiptService, useValue: payoutReceiptService },
        { provide: PayoutValidationService, useValue: payoutValidation },
        { provide: PayoutRetryStrategyService, useValue: retryStrategy },
        { provide: StellarPayoutVerificationService, useValue: stellarVerification },
        { provide: EarningsService, useValue: earningsService },
        { provide: getQueueToken(PAYOUT_RETRY_QUEUE), useValue: retryQueue },
      ],
    }).compile();

    service = module.get(PayoutProcessingService);
  });

  // ─── processPayout ────────────────────────────────────────────────────────

  describe('processPayout', () => {
    const destination = StellarSdk.Keypair.random().publicKey();

    const basePayout = {
      id: 10,
      amount: 50,
      currency: 'USD',
      method: 'stellar',
      status: PAYOUT_STATUSES.APPROVED,
      stellarXdr: null,
      retryCount: 0,
      wallet: { address: destination },
      user: { id: 5, email: 'user@example.com' },
    };

    beforeEach(() => {
      prisma.payout.findUnique.mockResolvedValue(basePayout);
      payoutValidation.assertNotCompleted.mockReturnValue(undefined);
      payoutValidation.assertProcessable.mockResolvedValue({
        ...basePayout,
        wallet: { address: destination },
      });
    });

    it('throws NotFoundException when payout does not exist', async () => {
      prisma.payout.findUnique.mockResolvedValue(null);
      await expect(service.processPayout(99)).rejects.toThrow(NotFoundException);
    });

    it('throws InternalServerErrorException when STELLAR_PLATFORM_SECRET is not set', async () => {
      await expect(service.processPayout(10)).rejects.toThrow(
        InternalServerErrorException,
      );
    });

    it('completes successfully, writes COMPLETED status and invalidates the cache', async () => {
      process.env.STELLAR_PLATFORM_SECRET =
        'SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';

      prisma.payout.update
        // first call: set PROCESSING + retryCount
        .mockResolvedValueOnce({ ...basePayout, status: PAYOUT_STATUSES.PROCESSING })
        // second call: set tracking data after submit
        .mockResolvedValueOnce({ ...basePayout, status: PAYOUT_STATUSES.PROCESSING })
        // third call: set COMPLETED
        .mockResolvedValueOnce({
          id: 10,
          status: PAYOUT_STATUSES.COMPLETED,
          amount: 50,
          currency: 'USD',
          method: 'stellar',
          feeAmount: null,
          feePercentage: null,
          finalAmount: null,
          transactionId: 'cafebabe',
          externalTransactionId: 'cafebabe',
          onChainTxHash: 'cafebabe',
          confirmedAt: new Date('2026-01-01T00:00:00.000Z'),
          paidAt: new Date('2026-01-01T00:00:00.000Z'),
        });

      jest
        .spyOn(StellarSdk.Keypair, 'fromSecret')
        .mockReturnValue({ publicKey: () => mockPlatformAddress, sign: jest.fn() } as any);
      jest.spyOn(StellarSdk.Horizon.Server.prototype, 'loadAccount').mockResolvedValue({
        sequenceNumber: () => '1',
        accountId: () => mockPlatformAddress,
      } as any);
      jest.spyOn(StellarSdk.Operation, 'payment').mockReturnValue({} as any);
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'addOperation').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'setTimeout').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'build').mockReturnValue({
        sign: jest.fn(),
        hash: () => Buffer.from('cafebabe', 'hex'),
      } as any);
      jest
        .spyOn(StellarSdk.Horizon.Server.prototype, 'submitTransaction')
        .mockResolvedValue({ hash: 'cafebabe' } as any);

      stellarVerification.verifyPayoutTransaction.mockResolvedValue({
        outcome: 'confirmed',
        found: true,
        successful: true,
        confirmedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      const result = await service.processPayout(10);

      expect(result.status).toBe(PAYOUT_STATUSES.COMPLETED);
      expect(result.externalTransactionId).toBe('cafebabe');
      expect(earningsService.invalidateUserEarningsCache).toHaveBeenCalledWith(5);
      expect(prisma.earningsAuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ actionType: 'payout_verification_success' }),
        }),
      );
    });

    it('marks FAILED and schedules a retry when the Stellar submission itself fails', async () => {
      process.env.STELLAR_PLATFORM_SECRET =
        'SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
      retryStrategy.shouldRetry.mockReturnValue(true);

      jest
        .spyOn(StellarSdk.Keypair, 'fromSecret')
        .mockReturnValue({ publicKey: () => mockPlatformAddress, sign: jest.fn() } as any);
      jest.spyOn(StellarSdk.Horizon.Server.prototype, 'loadAccount').mockResolvedValue({
        sequenceNumber: () => '1',
        accountId: () => mockPlatformAddress,
      } as any);
      jest.spyOn(StellarSdk.Operation, 'payment').mockReturnValue({} as any);
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'addOperation').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'setTimeout').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'build').mockReturnValue({
        sign: jest.fn(),
        hash: () => Buffer.from('deadbeef', 'hex'),
      } as any);

      // Simulate the first update (set PROCESSING) succeeding, then submit throwing
      prisma.payout.update.mockResolvedValueOnce({ id: 10, status: PAYOUT_STATUSES.PROCESSING });
      jest
        .spyOn(StellarSdk.Horizon.Server.prototype, 'submitTransaction')
        .mockRejectedValue(new Error('connection reset'));

      prisma.payout.update.mockResolvedValue({ id: 10, status: 'pending_retry' });

      await expect(service.processPayout(10)).rejects.toThrow(InternalServerErrorException);

      expect(retryQueue.add).toHaveBeenCalledWith(
        'retry-payout',
        { payoutId: 10 },
        expect.any(Object),
      );
    });

    it('leaves payout in PROCESSING state when the transaction was submitted but not yet verified', async () => {
      process.env.STELLAR_PLATFORM_SECRET =
        'SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';

      jest
        .spyOn(StellarSdk.Keypair, 'fromSecret')
        .mockReturnValue({ publicKey: () => mockPlatformAddress, sign: jest.fn() } as any);
      jest.spyOn(StellarSdk.Horizon.Server.prototype, 'loadAccount').mockResolvedValue({
        sequenceNumber: () => '1',
        accountId: () => mockPlatformAddress,
      } as any);
      jest.spyOn(StellarSdk.Operation, 'payment').mockReturnValue({} as any);
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'addOperation').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'setTimeout').mockReturnThis();
      jest.spyOn(StellarSdk.TransactionBuilder.prototype, 'build').mockReturnValue({
        sign: jest.fn(),
        hash: () => Buffer.from('badc0ffe', 'hex'),
      } as any);
      jest
        .spyOn(StellarSdk.Horizon.Server.prototype, 'submitTransaction')
        .mockResolvedValue({ hash: 'badc0ffe' } as any);

      prisma.payout.update.mockResolvedValue({ id: 10, status: PAYOUT_STATUSES.PROCESSING });

      // After submit, verification shows "not found yet"
      stellarVerification.verifyPayoutTransaction.mockResolvedValue({
        outcome: 'unknown',
        found: false,
      });

      // Simulate a post-submit error (e.g., verification throws)
      stellarVerification.verifyPayoutTransaction.mockRejectedValue(
        new Error('horizon unavailable'),
      );

      const result = await service.processPayout(10);

      expect(result.status).toBe(PAYOUT_STATUSES.PROCESSING);
      expect(result.onChainTxHash).toBe('badc0ffe');
    });
  });

  // ─── retryPayout ─────────────────────────────────────────────────────────

  describe('retryPayout', () => {
    it('throws NotFoundException when the payout does not exist', async () => {
      prisma.payout.findFirst.mockResolvedValue(null);
      await expect(service.retryPayout(99)).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when the payout is not in a retryable state', async () => {
      prisma.payout.findFirst.mockResolvedValue({ id: 1, status: 'completed', retryCount: 0 });
      await expect(service.retryPayout(1)).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when max retries are exceeded', async () => {
      prisma.payout.findFirst.mockResolvedValue({ id: 2, status: 'failed', retryCount: 5 });
      retryStrategy.shouldRetry.mockReturnValue(false);
      await expect(service.retryPayout(2)).rejects.toThrow(BadRequestException);
    });

    it('schedules a retry job and returns pending_retry status', async () => {
      prisma.payout.findFirst.mockResolvedValue({ id: 3, status: 'failed', retryCount: 1 });
      retryStrategy.shouldRetry.mockReturnValue(true);
      prisma.payout.update.mockResolvedValue({ id: 3, status: 'pending_retry' });

      const result = await service.retryPayout(3);

      expect(result.status).toBe('pending_retry');
      expect(retryQueue.add).toHaveBeenCalledWith('retry-payout', { payoutId: 3 }, expect.any(Object));
    });

    it('scopes the query to the requesting user when userId is provided', async () => {
      prisma.payout.findFirst.mockResolvedValue({ id: 4, status: 'pending_retry', retryCount: 0 });
      retryStrategy.shouldRetry.mockReturnValue(true);
      prisma.payout.update.mockResolvedValue({ id: 4, status: 'pending_retry' });

      await service.retryPayout(4, 7);

      expect(prisma.payout.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 4, userId: 7 } }),
      );
    });
  });

  // ─── pollPendingStellarPayouts ────────────────────────────────────────────

  describe('pollPendingStellarPayouts', () => {
    it('does nothing when there are no unconfirmed payouts', async () => {
      prisma.payout.findMany.mockResolvedValue([]);
      await service.pollPendingStellarPayouts();
      expect(stellarVerification.verifyPayoutTransaction).not.toHaveBeenCalled();
    });

    it('marks a payout COMPLETED when Horizon confirms the transaction', async () => {
      prisma.payout.findMany.mockResolvedValue([
        {
          id: 20,
          onChainTxHash: 'abc123',
          confirmationPollCount: 0,
          userId: 5,
          amount: 100,
          finalAmount: null,
          currency: 'USD',
          method: 'stellar',
          feeAmount: null,
          feePercentage: null,
          transactionId: 'abc123',
          user: { email: 'user@example.com' },
          wallet: { address: 'GDEST...' },
        },
      ]);
      prisma.payout.updateMany.mockResolvedValue({ count: 1 });

      stellarVerification.verifyPayoutTransaction.mockResolvedValue({
        outcome: 'confirmed',
        found: true,
        confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
      });

      await service.pollPendingStellarPayouts();

      expect(prisma.payout.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: PAYOUT_STATUSES.COMPLETED }),
        }),
      );
      expect(earningsService.invalidateUserEarningsCache).toHaveBeenCalledWith(5);
    });

    it('marks a payout FAILED when Horizon rejects the transaction', async () => {
      prisma.payout.findMany.mockResolvedValue([
        {
          id: 21,
          onChainTxHash: 'bad999',
          confirmationPollCount: 1,
          userId: 6,
          amount: 50,
          finalAmount: null,
          currency: 'USD',
          method: 'stellar',
          feeAmount: null,
          feePercentage: null,
          transactionId: 'bad999',
          user: { email: 'other@example.com' },
          wallet: { address: 'GFAIL...' },
        },
      ]);
      prisma.payout.updateMany.mockResolvedValue({ count: 1 });

      stellarVerification.verifyPayoutTransaction.mockResolvedValue({
        outcome: 'failed',
        found: true,
      });

      await service.pollPendingStellarPayouts();

      expect(prisma.payout.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: PAYOUT_STATUSES.FAILED }),
        }),
      );
    });

    it('continues processing remaining payouts when one poll throws', async () => {
      prisma.payout.findMany.mockResolvedValue([
        {
          id: 30,
          onChainTxHash: 'err1',
          confirmationPollCount: 0,
          userId: 7,
          amount: 10,
          finalAmount: null,
          currency: 'USD',
          method: 'stellar',
          feeAmount: null,
          feePercentage: null,
          transactionId: 'err1',
          user: { email: 'a@a.com' },
          wallet: { address: 'GERR...' },
        },
        {
          id: 31,
          onChainTxHash: 'ok2',
          confirmationPollCount: 0,
          userId: 8,
          amount: 20,
          finalAmount: null,
          currency: 'USD',
          method: 'stellar',
          feeAmount: null,
          feePercentage: null,
          transactionId: 'ok2',
          user: { email: 'b@b.com' },
          wallet: { address: 'GOK...' },
        },
      ]);
      prisma.payout.updateMany.mockResolvedValue({ count: 1 });

      stellarVerification.verifyPayoutTransaction
        .mockRejectedValueOnce(new Error('network error'))
        .mockResolvedValueOnce({ outcome: 'confirmed', found: true, confirmedAt: new Date() });

      await expect(service.pollPendingStellarPayouts()).resolves.toBeUndefined();
      expect(stellarVerification.verifyPayoutTransaction).toHaveBeenCalledTimes(2);
    });
  });
});
