import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import StellarSdk from '@stellar/stellar-sdk';
import { NftOwnershipVerificationService } from './nft-ownership-verification.service';
import { NftOwnershipService } from './nft-ownership.service';
import { StellarService } from '../stellar/stellar.service';
import { SorobanOwnerOfVerificationStrategy } from './strategies/nft-ownership-verification.strategy';

const OWNER_WALLET =
  'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3';
const OTHER_WALLET =
  'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN';
const CONTRACT_ID =
  'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4';

describe('NftOwnershipVerificationService (#1432)', () => {
  let service: NftOwnershipVerificationService;
  let nftOwnershipService: { verifyNFTOwnership: jest.Mock };
  let stellarService: { validateAddress: jest.Mock };

  beforeEach(async () => {
    nftOwnershipService = {
      verifyNFTOwnership: jest.fn(),
    };
    stellarService = {
      validateAddress: jest.fn().mockImplementation((addr: string) => ({
        valid: StellarSdk.StrKey.isValidEd25519PublicKey(addr),
        message: 'Invalid Stellar address format',
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NftOwnershipVerificationService,
        { provide: NftOwnershipService, useValue: nftOwnershipService },
        { provide: StellarService, useValue: stellarService },
      ],
    }).compile();

    service = module.get(NftOwnershipVerificationService);
  });

  it('returns { owner: true, valid: true } when the wallet owns the NFT on-chain', async () => {
    nftOwnershipService.verifyNFTOwnership.mockResolvedValue({
      isOwner: true,
      ownerAddress: OWNER_WALLET,
    });

    const result = await service.verifyNFTOwnership('42', OWNER_WALLET);

    expect(nftOwnershipService.verifyNFTOwnership).toHaveBeenCalledWith(
      '42',
      OWNER_WALLET,
    );
    expect(result).toEqual({
      owner: true,
      message: 'Wallet owns NFT',
      valid: true,
    });
  });

  it('returns { owner: false, valid: false } when another wallet owns the NFT', async () => {
    nftOwnershipService.verifyNFTOwnership.mockResolvedValue({
      isOwner: false,
      ownerAddress: OTHER_WALLET,
      error: 'Caller does not own the NFT on-chain',
    });

    const result = await service.verifyNFTOwnership('42', OWNER_WALLET);

    expect(result).toEqual({
      owner: false,
      message: 'Wallet does not own NFT',
      valid: false,
      error: 'NFT is not owned by the specified wallet',
    });
  });

  it('throws BadRequestException for non-positive or non-numeric mintAddress', async () => {
    await expect(
      service.verifyNFTOwnership('0', OWNER_WALLET),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.verifyNFTOwnership('abc', OWNER_WALLET),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws BadRequestException for invalid Stellar walletAddress', async () => {
    await expect(
      service.verifyNFTOwnership('42', 'invalid-wallet'),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when token is not found on-chain', async () => {
    nftOwnershipService.verifyNFTOwnership.mockResolvedValue({
      isOwner: false,
      error: 'NFT token not found on-chain',
    });

    await expect(
      service.verifyNFTOwnership('999', OWNER_WALLET),
    ).rejects.toThrow(NotFoundException);
  });

  it('throws ServiceUnavailableException when Soroban RPC circuit breaker is open', async () => {
    nftOwnershipService.verifyNFTOwnership.mockResolvedValue({
      isOwner: false,
      error: 'Soroban service temporarily unavailable. Please try again later.',
    });

    await expect(
      service.verifyNFTOwnership('42', OWNER_WALLET),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws InternalServerErrorException on unexpected contract query errors', async () => {
    nftOwnershipService.verifyNFTOwnership.mockResolvedValue({
      isOwner: false,
      error: 'Simulation failed: unexpected RPC timeout',
    });

    await expect(
      service.verifyNFTOwnership('42', OWNER_WALLET),
    ).rejects.toThrow(InternalServerErrorException);
  });
});

describe('SorobanOwnerOfVerificationStrategy (#1432)', () => {
  const simulateTransactionMock = jest.fn();

  beforeEach(() => {
    jest
      .spyOn(StellarSdk.rpc, 'Server')
      .mockImplementation(
        () => ({ simulateTransaction: simulateTransactionMock }) as any,
      );
    simulateTransactionMock.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('decodes Stellar SDK v13 result.retval owner address when wallet matches', async () => {
    const retval = StellarSdk.nativeToScVal(OWNER_WALLET, { type: 'address' });
    simulateTransactionMock.mockResolvedValue({
      result: { retval },
    });

    const strategy = new SorobanOwnerOfVerificationStrategy(
      'https://soroban-testnet.stellar.org',
      'Test SDF Network ; September 2015',
    );

    const res = await strategy.verifyOwnership(CONTRACT_ID, '42', OWNER_WALLET);
    expect(res).toEqual({
      isOwner: true,
      ownerAddress: OWNER_WALLET,
      error: undefined,
    });
  });

  it('returns not-found error when contract returns scvVoid()', async () => {
    simulateTransactionMock.mockResolvedValue({
      result: { retval: StellarSdk.xdr.ScVal.scvVoid() },
    });

    const strategy = new SorobanOwnerOfVerificationStrategy(
      'https://soroban-testnet.stellar.org',
      'Test SDF Network ; September 2015',
    );

    const res = await strategy.verifyOwnership(CONTRACT_ID, '42', OWNER_WALLET);
    expect(res).toEqual({
      isOwner: false,
      error: 'NFT token not found on-chain',
    });
  });

  it('returns invalid identifier error without throwing on non-numeric tokenId', async () => {
    const strategy = new SorobanOwnerOfVerificationStrategy(
      'https://soroban-testnet.stellar.org',
      'Test SDF Network ; September 2015',
    );

    const res = await strategy.verifyOwnership(
      CONTRACT_ID,
      'not-a-number',
      OWNER_WALLET,
    );
    expect(res.isOwner).toBe(false);
    expect(res.error).toContain('Invalid NFT identifier');
  });
});
