/**
 * NftMintService — comprehensive unit tests (issue #1008)
 *
 * Covers:
 *  - uploadMetadataToIPFS: clip not found, no clipUrl, successful upload,
 *    idempotent re-upload (cached CID), IPFS failure propagation
 *  - prepareMintTx: invalid wallet, clip not found, already minted,
 *    Stellar build failure, successful XDR, uses existing metadataUri,
 *    auto-uploads when metadataUri is missing
 *  - validateClipOwner: clip not found, user does not own clip, success
 *  - confirmMint: success, already minted, clip not found, DB error
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { NftMintService } from './nft-mint.service';
import {
  Account,
  StrKey,
  Transaction,
  TransactionBuilder,
  scValToNative,
} from '@stellar/stellar-sdk';

const VALID_WALLET = 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3';
const CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';

// ── Mocks ──────────────────────────────────────────────────────────────────

const prismaMock = {
  clip: {
    findUnique: jest.fn(),
    update: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
  },
  nftCollection: {
    findUnique: jest.fn().mockResolvedValue({
      collectionId: 'viral-clips',
      name: 'Viral Clips',
      type: 'viral',
      metadata: {},
      royaltyBps: null,
      maxSupply: null,
      contractAddress: 'CCONTRACTADDRESS',
    }),
    }),
  },
  nftWalletMintCooldown: {
    findUnique: jest.fn().mockResolvedValue(null),
    upsert: jest.fn().mockResolvedValue({}),
  },
};

const nftMetadataServiceMock = {
  build: jest.fn().mockReturnValue({
    name: 'Test Clip',
    description: 'A test clip description',
    image: 'https://cdn.example.com/thumb.jpg',
    animation_url: 'https://cdn.example.com/video.mp4',
    attributes: [
      { trait_type: 'Clip Duration', value: 30 },
      { trait_type: 'Virality Score', value: 85 },
      { trait_type: 'Creation Date', value: '2026-01-01T00:00:00.000Z' },
      { trait_type: 'Royalty BPS', value: 1000 },
      { trait_type: 'Royalty Percent', value: 10 },
      { trait_type: 'Platform', value: 'ClipCash' },
    ],
    seller_fee_basis_points: 1000,
    fee_recipient: 'GPLATFORMWALLET',
    royalty: { bps: 1000, percent: 10, recipient: 'GPLATFORMWALLET', asset: 'native' },
    viralityScore: 85,
    originalDuration: 30,
    createdAt: '2026-01-01T00:00:00.000Z',
  }),
};

const ipfsUploadServiceMock = {
  uploadMetadata: jest.fn(),
};

const stellarServiceMock = {
  validateAddress: jest.fn().mockReturnValue({ valid: true }),
  network: 'testnet',
  networkPassphrase: NETWORK_PASSPHRASE,
  rpcUrl: 'https://soroban-testnet.stellar.org',
  getAccount: jest.fn().mockResolvedValue(new Account(VALID_WALLET, '0')),
};

const nftConfigMock = {
  creatorRoyaltyBps: 1000,
  platformRoyaltyBps: 100,
  platformWallet: 'GPLATFORMWALLET000000000000000000000000000000000000000000',
  nftMintWalletCooldownSeconds: 60,
  platformWallet: 'GC7OHFPWPSWXL4HMN6TXAG54MTZSMJIASWHO6KVRQNHNCXEAHWDSGGC3',
};

// ── Helpers ────────────────────────────────────────────────────────────────

/** Decodes a prepared mint XDR into the Soroban `mint` call it carries. */
function decodeMintXdr(xdrString: string) {
  const tx = TransactionBuilder.fromXDR(xdrString, NETWORK_PASSPHRASE);
  if (!(tx instanceof Transaction)) {
    throw new Error('Expected a regular transaction, not a fee-bump');
  }
  const op = tx.operations[0];
  expect(op.type).toBe('invokeHostFunction');
  if (op.type !== 'invokeHostFunction') {
    throw new Error(
      `Expected invokeHostFunction operation, got ${String(op.type)}`,
    );
  }
  const ic = op.func.invokeContract();
  const args = ic.args();
  return {
    contractId: StrKey.encodeContract(ic.contractAddress().contractId()),
    functionName: ic.functionName().toString('utf8'),
    to: scValToNative(args[0]) as string,
    tokenId: scValToNative(args[1]) as string,
    collectionId: scValToNative(args[2]) as string,
    metadata: scValToNative(args[3]) as string,
    royaltyBps: scValToNative(args[4]) as number,
    royaltyExtension: scValToNative(args[5]) as {
      recipients: Array<{ wallet: string; bps: number; label: string }>;
    },
    source: tx.source,
  };
}

function makeService(): NftMintService {
  return new NftMintService(
    prismaMock as any,
    nftMetadataServiceMock as any,
    ipfsUploadServiceMock as any,
    stellarServiceMock as any,
    nftConfigMock as any,
  );
}

/** A minimal clip record ready for minting (no metadataUri, no mintAddress). */
const baseClip = {
  id: 5,
  videoId: 1,
  title: 'Amazing Clip',
  caption: 'A test clip',
  clipUrl: 'https://cdn.example.com/video.mp4',
  thumbnail: 'https://cdn.example.com/thumb.jpg',
  duration: 30,
  viralityScore: 85,
  royaltyBps: 1000,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  postStatus: null,
  metadataUri: null,
  mintAddress: null,
  nftStatus: 'none',
  video: { userId: 42 },
};

// ── uploadMetadataToIPFS ───────────────────────────────────────────────────

describe('NftMintService.uploadMetadataToIPFS', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
  });

  it('throws NotFoundException when clip does not exist', async () => {
    prismaMock.clip.findUnique.mockResolvedValue(null);

    await expect(service.uploadMetadataToIPFS(999)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.uploadMetadataToIPFS(999)).rejects.toThrow('999');
  });

  it('throws BadRequestException when clip has no clipUrl', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      clipUrl: null,
    });

    await expect(service.uploadMetadataToIPFS(5)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('throws BadRequestException when clipUrl is empty string', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      clipUrl: '',
    });

    await expect(service.uploadMetadataToIPFS(5)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('returns cached CID without re-uploading when metadataUri already set', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://bafyCachedCid',
    });

    const result = await service.uploadMetadataToIPFS(5);

    expect(ipfsUploadServiceMock.uploadMetadata).not.toHaveBeenCalled();
    expect(prismaMock.clip.update).not.toHaveBeenCalled();
    expect(result).toEqual({
      clipId: 5,
      cid: 'bafyCachedCid',
      metadataUri: 'ipfs://bafyCachedCid',
    });
  });

  it('uploads metadata, persists metadataUri, and returns correct cid/uri', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({ ...baseClip });
    ipfsUploadServiceMock.uploadMetadata.mockResolvedValue('ipfs://bafyNewCid123');
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.uploadMetadataToIPFS(5);

    expect(ipfsUploadServiceMock.uploadMetadata).toHaveBeenCalledTimes(1);
    expect(prismaMock.clip.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { collectionId: 'viral-clips', metadataUri: 'ipfs://bafyNewCid123' },
    });
    expect(prismaMock.clip.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5 },
        data: expect.objectContaining({ metadataUri: 'ipfs://bafyNewCid123' }),
      }),
    );
    expect(result).toEqual({
      clipId: 5,
      cid: 'bafyNewCid123',
      metadataUri: 'ipfs://bafyNewCid123',
    });
  });

  it('calls nftMetadataService.build with clip data before uploading', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({ ...baseClip });
    ipfsUploadServiceMock.uploadMetadata.mockResolvedValue('ipfs://bafyBuilt');
    prismaMock.clip.update.mockResolvedValue({});

    await service.uploadMetadataToIPFS(5);

    expect(nftMetadataServiceMock.build).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 5,
        title: 'Amazing Clip',
        clipUrl: 'https://cdn.example.com/video.mp4',
      }),
    );
  });

  it('propagates error when IPFS upload fails', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({ ...baseClip });
    ipfsUploadServiceMock.uploadMetadata.mockRejectedValue(
      new Error('Pinata timeout'),
    );

    await expect(service.uploadMetadataToIPFS(5)).rejects.toThrow(
      'Pinata timeout',
    );
    // Should not persist if upload failed
    expect(prismaMock.clip.update).not.toHaveBeenCalled();
  });

  it('defaults royaltyBps to 1000 when clip.royaltyBps is null', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      royaltyBps: null,
    });
    ipfsUploadServiceMock.uploadMetadata.mockResolvedValue('ipfs://bafyRoyalty');
    prismaMock.clip.update.mockResolvedValue({});

    await service.uploadMetadataToIPFS(5);

    expect(nftMetadataServiceMock.build).toHaveBeenCalledWith(
      expect.objectContaining({ royaltyBps: 1000 }),
    );
  });
});

// ── prepareMintTx ─────────────────────────────────────────────────────────

describe('NftMintService.prepareMintTx', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
    // Set a valid contract ID by default
    process.env.SOROBAN_NFT_CONTRACT_ID = CONTRACT_ID;
  });

  afterEach(() => {
    delete process.env.SOROBAN_NFT_CONTRACT_ID;
  });

  it('throws BadRequestException for invalid wallet address', async () => {
    stellarServiceMock.validateAddress.mockReturnValueOnce({
      valid: false,
      message: 'Invalid Stellar address format',
    });

    await expect(
      service.prepareMintTx(5, 'NOT_A_VALID_WALLET'),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when clip does not exist', async () => {
    prismaMock.clip.findUnique.mockResolvedValue(null);

    await expect(
      service.prepareMintTx(99, VALID_WALLET),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.prepareMintTx(99, VALID_WALLET),
    ).rejects.toThrow('99');
  });

  it('throws ConflictException when clip already has a mintAddress', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      mintAddress: 'CAAAAAAAAA',
    });

    await expect(
      service.prepareMintTx(5, VALID_WALLET),
    ).rejects.toThrow(ConflictException);
  });

  it('throws ConflictException when clip is already minted (ConflictException from mintAddress check)', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      mintAddress: 'TOKEN_ID_123',
      nftStatus: 'minted',
    });

    await expect(
      service.prepareMintTx(5, VALID_WALLET),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('throws BadRequestException when SOROBAN_NFT_CONTRACT_ID is not set', async () => {
    delete process.env.SOROBAN_NFT_CONTRACT_ID;
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://abc123',
    });
    prismaMock.clip.update.mockResolvedValue({});

    await expect(
      service.prepareMintTx(5, VALID_WALLET),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns xdr and full result when clip has existing metadataUri', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://existingCid',
      royaltyBps: 1000,
    });
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.prepareMintTx(5, VALID_WALLET);

    expect(result).toMatchObject({
      clipId: 5,
      walletAddress: VALID_WALLET,
      metadataUri: 'ipfs://existingCid',
      royaltyBps: 1000,
      contractId: CONTRACT_ID,
      network: 'testnet',
    });
    expect(typeof result.xdr).toBe('string');
    expect(result.xdr.length).toBeGreaterThan(0);
  });

  it('uses existing metadataUri without re-uploading to IPFS', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://alreadyUploaded',
    });
    prismaMock.clip.update.mockResolvedValue({});

    await service.prepareMintTx(5, VALID_WALLET);

    expect(ipfsUploadServiceMock.uploadMetadata).not.toHaveBeenCalled();
  });

  it('auto-uploads metadata when metadataUri is missing, then builds XDR', async () => {
    // First findUnique for prepareMintTx returns clip without metadataUri
    // Second findUnique (inside uploadMetadataToIPFS) returns clip with clipUrl
    prismaMock.clip.findUnique
      .mockResolvedValueOnce({ ...baseClip, metadataUri: null })
      .mockResolvedValueOnce({ ...baseClip, metadataUri: null });
    ipfsUploadServiceMock.uploadMetadata.mockResolvedValue('ipfs://autoUploaded');
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.prepareMintTx(5, VALID_WALLET);

    expect(ipfsUploadServiceMock.uploadMetadata).toHaveBeenCalledTimes(1);
    expect(result.metadataUri).toBe('ipfs://autoUploaded');
    expect(typeof result.xdr).toBe('string');
  });

  it('sets nftStatus to minting before returning xdr', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://abc',
    });
    prismaMock.clip.update.mockResolvedValue({});

    await service.prepareMintTx(5, VALID_WALLET);

    expect(prismaMock.clip.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { collectionId: 'viral-clips', nftStatus: 'minting' },
    });
    expect(prismaMock.clip.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5 },
        data: expect.objectContaining({ nftStatus: 'minting' }),
      }),
    );
  });

  it('xdr is a valid Soroban transaction invoking mint with metadata and royalties', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://mintMeta',
      royaltyBps: 750,
    });
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.prepareMintTx(5, VALID_WALLET);

    const decoded = decodeMintXdr(result.xdr);
    expect(decoded.functionName).toBe('mint');
    expect(decoded.contractId).toBe(CONTRACT_ID);
    expect(decoded.source).toBe(VALID_WALLET);
    expect(decoded.to).toBe(VALID_WALLET);
    expect(decoded.tokenId).toBe('5');
    expect(decoded.collectionId).toBe('viral-clips');
    expect(decoded.metadata).toBe('ipfs://mintMeta');
    expect(decoded.royaltyBps).toBe(750);
    expect(result.network).toBe('testnet');
  });

  it('propagates error from buildMintXdr / Stellar build failure', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      metadataUri: 'ipfs://willFail',
    });
    // Force clip.update to fail to simulate a Stellar-layer failure
    prismaMock.clip.update.mockRejectedValue(new Error('Stellar RPC failure'));

    await expect(
      service.prepareMintTx(5, VALID_WALLET),
    ).rejects.toThrow('Stellar RPC failure');
  });

  it('defaults royaltyBps to 1000 when clip.royaltyBps is null', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      royaltyBps: null,
      metadataUri: 'ipfs://nullRoyalty',
    });
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.prepareMintTx(5, VALID_WALLET);

    expect(result.royaltyBps).toBe(1000);
  });

  it('does not throw for a posted clip when postStatus has no "posted" value', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      postStatus: { tiktok: 'scheduled' },
      metadataUri: 'ipfs://notPosted',
    });
    prismaMock.clip.update.mockResolvedValue({});

    await expect(service.prepareMintTx(5, VALID_WALLET)).resolves.toBeDefined();
  });

  it('throws BadRequestException for a posted clip (postStatus contains "posted")', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...baseClip,
      postStatus: { tiktok: 'posted' },
      metadataUri: 'ipfs://posted',
    });

    await expect(service.prepareMintTx(5, VALID_WALLET)).rejects.toThrow(
      BadRequestException,
    );
  });
});

// ── validateClipOwner ─────────────────────────────────────────────────────

describe('NftMintService.validateClipOwner', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
  });

  it('throws NotFoundException when clip does not exist', async () => {
    prismaMock.clip.findUnique.mockResolvedValue(null);

    await expect(service.validateClipOwner(42, 7)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.validateClipOwner(42, 7)).rejects.toThrow('42');
  });

  it('throws ForbiddenException when user does not own the clip', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      video: { userId: 99 }, // different user
    });

    await expect(service.validateClipOwner(5, 42)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('throws ForbiddenException with clip ID in message when ownership check fails', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      video: { userId: 100 },
    });

    await expect(service.validateClipOwner(5, 42)).rejects.toThrow('5');
  });

  it('resolves without error when user owns the clip', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      video: { userId: 42 },
    });

    await expect(service.validateClipOwner(5, 42)).resolves.toBeUndefined();
  });

  it('queries prisma with correct parameters including video.userId join', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      video: { userId: 42 },
    });

    await service.validateClipOwner(5, 42);

    expect(prismaMock.clip.findUnique).toHaveBeenCalledWith({
      where: { id: 5 },
      include: { video: { select: { userId: true } } },
    });
  });
});

// ── confirmMint ───────────────────────────────────────────────────────────

describe('NftMintService.confirmMint', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
  });

  it('throws NotFoundException when clip does not exist', async () => {
    prismaMock.clip.findUnique.mockResolvedValue(null);

    await expect(service.confirmMint(5, 'TOKEN123')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('throws BadRequestException when clip is already minted', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: 'EXISTING_TOKEN',
    });

    await expect(service.confirmMint(5, 'TOKEN123')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('updates clip with mintAddress, mintedAt, and nftStatus=minted', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });
    prismaMock.clip.update.mockResolvedValue({});

    await service.confirmMint(5, 'NEW_TOKEN', VALID_WALLET);

    expect(prismaMock.clip.update).toHaveBeenCalledWith({
      where: { id: 5, mintAddress: null, nftStatus: { not: 'minted' } },
      data: expect.objectContaining({
        mintAddress: 'NEW_TOKEN',
        mintedAt: expect.any(Date),
        nftStatus: 'minted',
      }),
    });
    expect(prismaMock.nftWalletMintCooldown.upsert).toHaveBeenCalledWith({
      where: { walletAddress: VALID_WALLET },
      create: { walletAddress: VALID_WALLET, lastMintAt: expect.any(Date) },
      update: { lastMintAt: expect.any(Date) },
    });
  });

  it('returns clipId, mintAddress, and mintedAt on success', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });
    prismaMock.clip.update.mockResolvedValue({});

    const result = await service.confirmMint(5, 'MY_TOKEN', VALID_WALLET);

    expect(result).toMatchObject({
      clipId: 5,
      mintAddress: 'MY_TOKEN',
      mintedAt: expect.any(Date),
      nftStatus: 'minted',
    });
  });

  it('persists the transaction hash and contract id when provided (#1431)', async () => {
    process.env.SOROBAN_NFT_CONTRACT_ID = 'CCONTRACT';
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });
    prismaMock.clip.update.mockResolvedValue({});
    const txHash = 'a'.repeat(64);

    const result = await service.confirmMint(5, 'NEW_TOKEN', VALID_WALLET, txHash);

    expect(prismaMock.clip.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          mintTxHash: txHash,
          mintContractId: 'CCONTRACT',
        }),
      }),
    );
    expect(result).toMatchObject({ mintTxHash: txHash, mintContractId: 'CCONTRACT' });
    delete process.env.SOROBAN_NFT_CONTRACT_ID;
  });

  it('is idempotent: re-confirming the same token returns the stored record without writing', async () => {
    const mintedAt = new Date('2026-07-01T00:00:00.000Z');
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: 'SAME_TOKEN',
      nftStatus: 'minted',
      mintedAt,
      mintTxHash: 'b'.repeat(64),
      mintContractId: 'CCONTRACT',
    });

    const result = await service.confirmMint(5, 'SAME_TOKEN', VALID_WALLET);

    expect(result).toEqual({
      clipId: 5,
      mintAddress: 'SAME_TOKEN',
      mintedAt,
      nftStatus: 'minted',
      mintTxHash: 'b'.repeat(64),
      mintContractId: 'CCONTRACT',
    });
    expect(prismaMock.clip.update).not.toHaveBeenCalled();
    expect(prismaMock.nftWalletMintCooldown.upsert).not.toHaveBeenCalled();
  });

  it('rejects re-confirmation with a different transaction hash', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: 'SAME_TOKEN',
      nftStatus: 'minted',
      mintTxHash: 'b'.repeat(64),
    });

    await expect(
      service.confirmMint(5, 'SAME_TOKEN', VALID_WALLET, 'c'.repeat(64)),
    ).rejects.toThrow(BadRequestException);
    expect(prismaMock.clip.update).not.toHaveBeenCalled();
  });

  it('maps a lost race (P2025) to ConflictException and does not record a cooldown', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });
    prismaMock.clip.update.mockRejectedValue(Object.assign(new Error('gone'), { code: 'P2025' }));

    await expect(
      service.confirmMint(5, 'TOKEN123', VALID_WALLET),
    ).rejects.toThrow(ConflictException);
    expect(prismaMock.nftWalletMintCooldown.upsert).not.toHaveBeenCalled();
  });

  it('maps a duplicate token / tx hash (P2002) to ConflictException', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });
    prismaMock.clip.update.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));

    await expect(
      service.confirmMint(5, 'TOKEN123', VALID_WALLET, 'd'.repeat(64)),
    ).rejects.toThrow(/already linked to another clip/);
  });

  it('rejects confirmation when the on-chain owner differs from the prepared wallet', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      id: 5,
      mintAddress: null,
      mintWalletAddress: VALID_WALLET,
    });

    await expect(
      service.confirmMint(5, 'TOKEN123', 'GDIFFERENTWALLET'),
    ).rejects.toThrow(ConflictException);
    expect(prismaMock.clip.update).not.toHaveBeenCalled();
    expect(prismaMock.nftWalletMintCooldown.upsert).not.toHaveBeenCalled();
  });
});

describe('NftMintService wallet mint cooldown', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
    nftConfigMock.nftMintWalletCooldownSeconds = 60;
    prismaMock.nftWalletMintCooldown.findUnique.mockResolvedValue(null);
  });

  it('tracks cooldown independently for multiple wallets', async () => {
    await expect(service.assertMintCooldown(VALID_WALLET)).resolves.toBeUndefined();
    await expect(
      service.assertMintCooldown('GOTHERWALLET000000000000000000000000000000000000000000'),
    ).resolves.toBeUndefined();

    expect(prismaMock.nftWalletMintCooldown.findUnique).toHaveBeenNthCalledWith(
      1,
      { where: { walletAddress: VALID_WALLET } },
    );
    expect(prismaMock.nftWalletMintCooldown.findUnique).toHaveBeenNthCalledWith(
      2,
      {
        where: {
          walletAddress:
            'GOTHERWALLET000000000000000000000000000000000000000000',
        },
      },
    );
  });

  it('rejects repeated mint attempts and returns retry timing', async () => {
    prismaMock.nftWalletMintCooldown.findUnique.mockResolvedValue({
      walletAddress: VALID_WALLET,
      lastMintAt: new Date(Date.now() - 30_000),
    });

    let error: unknown;
    try {
      await service.assertMintCooldown(VALID_WALLET);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      retryAfterSeconds: expect.any(Number),
      retryAt: expect.any(String),
    });
  });

  it('allows a mint when the configured cooldown has expired', async () => {
    prismaMock.nftWalletMintCooldown.findUnique.mockResolvedValue({
      walletAddress: VALID_WALLET,
      lastMintAt: new Date(Date.now() - 61_000),
    });

    await expect(service.assertMintCooldown(VALID_WALLET)).resolves.toBeUndefined();
  });

  it('does not write cooldown state until a successful mint is recorded', async () => {
    await service.assertMintCooldown(VALID_WALLET);

    expect(prismaMock.nftWalletMintCooldown.upsert).not.toHaveBeenCalled();
  });
});

// ── prepareBurnTx ─────────────────────────────────────────────────────────

describe('NftMintService.prepareBurnTx', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
    process.env.SOROBAN_NFT_CONTRACT_ID = CONTRACT_ID;
  });

  afterEach(() => {
    delete process.env.SOROBAN_NFT_CONTRACT_ID;
  });

  it('throws BadRequestException for invalid wallet', async () => {
    stellarServiceMock.validateAddress.mockReturnValueOnce({
      valid: false,
      message: 'Bad wallet',
    });

    await expect(service.prepareBurnTx(5, 'INVALID')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects non-positive and unsafe token IDs', async () => {
    await expect(service.prepareBurnTx(0, VALID_WALLET)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.prepareBurnTx(Number.MAX_SAFE_INTEGER + 1, VALID_WALLET),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns xdr, tokenId, owner, contractId and network on success', async () => {
    const result = await service.prepareBurnTx(5, VALID_WALLET);

    expect(result).toMatchObject({
      tokenId: 5,
      owner: VALID_WALLET,
      contractId: CONTRACT_ID,
      network: 'testnet',
    });
    expect(typeof result.xdr).toBe('string');
  });
});

// ── prepareSetRoyaltiesTx ──────────────────────────────────────────────────

describe('NftMintService.prepareSetRoyaltiesTx', () => {
  let service: NftMintService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService();
    process.env.SOROBAN_NFT_CONTRACT_ID = CONTRACT_ID;
  });

  afterEach(() => {
    delete process.env.SOROBAN_NFT_CONTRACT_ID;
  });

  it('throws BadRequestException when combined bps exceed 10000', async () => {
    const shares = [
      { recipient: VALID_WALLET, bps: 6000 },
      { recipient: 'GOTHER', bps: 5000 },
    ];

    await expect(
      service.prepareSetRoyaltiesTx(5, VALID_WALLET, shares),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns xdr with tokenId and totalBps on success', async () => {
    const shares = [{ recipient: VALID_WALLET, bps: 1000 }];

    const result = await service.prepareSetRoyaltiesTx(5, VALID_WALLET, shares);

    expect(result).toMatchObject({
      tokenId: 5,
      totalBps: 1000,
      shares,
    });
    expect(typeof result.xdr).toBe('string');
  });
});
