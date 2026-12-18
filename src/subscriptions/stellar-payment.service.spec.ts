import { Test, TestingModule } from '@nestjs/testing';
import { StellarPaymentService } from './stellar-payment.service';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { CreateStellarSubscriptionDto } from './dto/create-stellar-subscription.dto';
import { StellarService } from '../stellar/stellar.service';
import { CircuitBreakerService } from '../common/circuit-breaker/circuit-breaker.service';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

jest.mock('@stellar/stellar-sdk', () =>
  require('../../test/mocks/stellar-sdk.mock'),
);

describe('StellarPaymentService', () => {
  let service: StellarPaymentService;

  const mockPrismaService = {
    wallet: { findFirst: jest.fn() },
    stellarPaymentIntent: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    subscription: {
      updateMany: jest.fn(),
      create: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn().mockImplementation((key: string) => {
      if (key === 'STELLAR_WALLET_ADDRESS') return 'GDEST';
      return 'https://horizon-testnet.stellar.org';
    }),
  };

  const mockStellarService = {
    validateAddress: jest.fn().mockReturnValue({ valid: true }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StellarPaymentService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: StellarService, useValue: mockStellarService },
        CircuitBreakerService,
      ],
    }).compile();

    service = module.get<StellarPaymentService>(StellarPaymentService);
  });

  describe('createPaymentIntent', () => {
    it('validates destination address and creates intent', async () => {
      const userId = 1;
      const dto: CreateStellarSubscriptionDto = {
        plan: 'pro',
        asset: 'xlm',
        amount: 10,
        walletId: '1',
      };
      const mockWallet = { id: 1, userId: 1, address: 'GDEST' };
      const mockPaymentIntent = {
        id: 'intent-id',
        amount: 10,
        asset: 'XLM',
        destination: 'GDEST',
        memo: 'memo',
        status: 'pending',
        expiresAt: new Date(),
      };
      mockPrismaService.wallet.findFirst.mockResolvedValue(mockWallet);
      mockPrismaService.stellarPaymentIntent.create.mockResolvedValue(
        mockPaymentIntent,
      );

      const result = await service.createPaymentIntent(userId, dto);

      expect(result).toEqual({
        id: 'intent-id',
        amount: 10,
        asset: 'XLM',
        destination: 'GDEST',
        memo: expect.stringMatching(/^CLIPS-/),
        expiresAt: mockPaymentIntent.expiresAt,
        status: 'pending',
        assetIssuer: null,
      });
      expect(
        mockPrismaService.stellarPaymentIntent.create,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ asset: 'XLM' }),
        }),
      );
    });

    it('should throw error if wallet not found', async () => {
      const userId = 1;
      const dto: CreateStellarSubscriptionDto = {
        plan: 'pro',
        asset: 'xlm',
        amount: 10,
      };

      mockPrismaService.wallet.findFirst.mockResolvedValue(null);

      await expect(service.createPaymentIntent(userId, dto)).rejects.toThrow(
        'Stellar wallet not found',
      );
    });
  });

  describe('processDetectedPayment', () => {
    it('activates subscription on matching payment', async () => {
      mockPrismaService.stellarPaymentIntent.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'intent1',
          userId: 1,
          amount: 10,
          plan: 'pro',
          status: 'pending',
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });
      mockPrismaService.stellarPaymentIntent.update.mockResolvedValue({});
      mockPrismaService.subscription.updateMany.mockResolvedValue({ count: 0 });
      mockPrismaService.subscription.create.mockResolvedValue({});

      const ok = await service.processDetectedPayment({
        memo: 'memo1',
        amount: 10,
        transactionId: 'tx1',
      });

      expect(ok).toBe(true);
      expect(mockPrismaService.subscription.create).toHaveBeenCalled();
      expect(mockPrismaService.subscription.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 1,
          status: 'active',
        },
        data: {
          status: 'cancelled',
          endDate: expect.any(Date),
        },
      });
    });

    it('rejects payment when paid asset does not match intent asset', async () => {
      mockPrismaService.stellarPaymentIntent.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'intent-usdc',
          userId: 1,
          amount: 15,
          asset: 'USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
          destination: 'GDEST',
          plan: 'pro',
          status: 'pending',
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });

      const ok = await service.processDetectedPayment({
        memo: 'CLIPS-1-abc',
        amount: 15,
        transactionId: 'tx-wrong-asset',
        assetType: 'native',
        assetCode: 'XLM',
        destination: 'GDEST',
      });

      expect(ok).toBe(false);
      expect(mockPrismaService.subscription.create).not.toHaveBeenCalled();
    });

    it('accepts USDC payment when asset code and issuer match intent asset', async () => {
      const issuer = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
      mockPrismaService.stellarPaymentIntent.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'intent-usdc',
          userId: 1,
          amount: 15,
          asset: `USDC:${issuer}`,
          destination: 'GDEST',
          plan: 'pro',
          status: 'pending',
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });
      mockPrismaService.stellarPaymentIntent.update.mockResolvedValue({});
      mockPrismaService.subscription.updateMany.mockResolvedValue({ count: 0 });
      mockPrismaService.subscription.create.mockResolvedValue({});

      const ok = await service.processDetectedPayment({
        memo: 'CLIPS-1-usdc',
        amount: 15,
        transactionId: 'tx-usdc-ok',
        assetType: 'credit_alphanum4',
        assetCode: 'USDC',
        assetIssuer: issuer,
        destination: 'GDEST',
      });

      expect(ok).toBe(true);
      expect(mockPrismaService.subscription.create).toHaveBeenCalled();
    });

    it('rejects payment when destination address does not match intent destination', async () => {
      mockPrismaService.stellarPaymentIntent.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'intent-dest',
          userId: 1,
          amount: 10,
          asset: 'XLM',
          destination: 'GDEST_EXPECTED',
          plan: 'pro',
          status: 'pending',
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });

      const ok = await service.processDetectedPayment({
        memo: 'CLIPS-1-dest',
        amount: 10,
        transactionId: 'tx-wrong-dest',
        assetType: 'native',
        assetCode: 'XLM',
        destination: 'GDEST_OTHER',
      });

      expect(ok).toBe(false);
      expect(mockPrismaService.subscription.create).not.toHaveBeenCalled();
    });
  });
});
