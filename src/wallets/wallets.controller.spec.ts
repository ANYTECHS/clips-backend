import { Test, TestingModule } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { WalletsController } from './wallets.controller';
import { WalletsService } from './wallets.service';
import { WalletBalanceService } from './wallet-balance.service';
import { NftOwnershipService } from '../nft/nft-ownership.service';
import { WalletOwnershipGuard } from './guards/wallet-ownership.guard';
import { WalletBalanceResponseDto } from './dto/wallet-balance-response.dto';

describe('WalletsController (#1435)', () => {
  let controller: WalletsController;

  const mockWalletsService = {
    getWalletsByUserId: jest.fn(),
    getWalletById: jest.fn(),
    connectWallet: jest.fn(),
    disconnectWallet: jest.fn(),
    setDefaultWallet: jest.fn(),
  };

  const mockWalletBalanceService = {
    getBalance: jest.fn(),
  };

  const mockNftOwnershipService = {
    getWalletTokenIds: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [WalletsController],
      providers: [
        { provide: WalletsService, useValue: mockWalletsService },
        { provide: WalletBalanceService, useValue: mockWalletBalanceService },
        { provide: NftOwnershipService, useValue: mockNftOwnershipService },
      ],
    })
      .overrideGuard(WalletOwnershipGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<WalletsController>(WalletsController);
  });

  describe('getBalance', () => {
    it('delegates to WalletBalanceService.getBalance with walletId and userId', async () => {
      const expected = { balance: 5.2, warning: false };
      mockWalletBalanceService.getBalance.mockResolvedValue(expected);

      const req = { user: { userId: 42, email: 'user@example.com' } } as any;
      const result = await controller.getBalance(7, req);

      expect(result).toEqual(expected);
      expect(mockWalletBalanceService.getBalance).toHaveBeenCalledWith(7, 42);
    });

    it('documents GET /wallets/{id}/balance and WalletBalanceResponseDto in Swagger', async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [WalletsController],
        providers: [
          { provide: WalletsService, useValue: mockWalletsService },
          { provide: WalletBalanceService, useValue: mockWalletBalanceService },
          { provide: NftOwnershipService, useValue: mockNftOwnershipService },
        ],
      })
        .overrideGuard(WalletOwnershipGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const app = moduleRef.createNestApplication();
      await app.init();

      const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('Clips API').build(),
      );
      await app.close();

      const balancePath = document.paths?.['/wallets/{id}/balance']?.get;
      expect(balancePath).toBeDefined();
      expect(balancePath?.responses?.['200']).toBeDefined();
      expect(balancePath?.responses?.['400']).toBeDefined();
      expect(balancePath?.responses?.['404']).toBeDefined();
      expect(balancePath?.responses?.['429']).toBeDefined();
      expect(balancePath?.responses?.['502']).toBeDefined();
      expect(balancePath?.responses?.['503']).toBeDefined();

      const balanceDtoSchema = document.components?.schemas
        ?.WalletBalanceResponseDto as Record<string, any>;
      expect(balanceDtoSchema).toBeDefined();
      expect(balanceDtoSchema.properties?.balance).toBeDefined();
      expect(balanceDtoSchema.properties?.warning).toBeDefined();
      expect(WalletBalanceResponseDto).toBeDefined();
    });
  });
});
