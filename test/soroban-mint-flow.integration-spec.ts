import { Test } from '@nestjs/testing';
import { NftMintService } from '../src/clips/nft-mint.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { NftMetadataService } from '../src/nft/nft-metadata.service';
import { IpfsUploadService } from '../src/nft/ipfs-upload.service';
import { StellarService } from '../src/stellar/stellar.service';
import { NftConfig } from '../src/nft/nft.config';

describe('Backend-to-contract Soroban mint flow (integration)', () => {
  let service: NftMintService;

  const walletAddress = 'GCREATORADDRESSXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
  const clip = {
    id: 42,
    title: 'Creator Clip',
    caption: 'A mintable clip',
    clipUrl: 'https://cdn.example.com/clip-42.mp4',
    thumbnail: 'https://cdn.example.com/clip-42.jpg',
    duration: 30,
    viralityScore: 88,
    metadataUri: null,
    royaltyBps: 500,
    isNft: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    postStatus: {},
    collectionId: null,
    mintAddress: null,
    nftStatus: null,
    mintWalletAddress: null,
    isSoulbound: false,
    user: {
      id: 7,
      stellarWallet: walletAddress,
    },
    clipPosts: [{ platform: 'tiktok' }],
  };

  const collection = {
    collectionId: 'clipcash-default',
    name: 'ClipCash Default',
    description: 'Default collection',
    type: 'video',
    metadata: { category: 'highlights' },
    royaltyBps: 500,
    maxSupply: null,
  };

  const prismaMock = {
    clip: {
      findUnique: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    nftCollection: {
      findUnique: jest.fn(),
    },
    nftWalletMintCooldown: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
  };

  const nftMetadataServiceMock = {
    buildMetadata: jest.fn(),
  };

  const ipfsUploadServiceMock = {
    uploadMetadata: jest.fn(),
  };

  const stellarServiceMock = {
    validateAddress: jest.fn(),
    getAccount: jest.fn(),
    rpcUrl: 'https://soroban-testnet.stellar.org',
    network: 'testnet',
    networkPassphrase: 'Test SDF Network ; September 2015',
  };

  const nftConfigMock = {
    contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4',
    getMintFunctionName: jest.fn().mockReturnValue('mint'),
    platformRoyaltyBps: 100,
    platformWallet: 'GPLATFORMADDRESSXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
    nftMintWalletCooldownSeconds: 60,
  };

  const originalContractId = process.env.SOROBAN_NFT_CONTRACT_ID;

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.SOROBAN_NFT_CONTRACT_ID = nftConfigMock.contractId;

    prismaMock.clip.findUnique.mockResolvedValue({ ...clip });
    prismaMock.clip.update.mockResolvedValue({ ...clip, metadataUri: 'ipfs://cid-123' });
    prismaMock.clip.count.mockResolvedValue(0);
    prismaMock.nftCollection.findUnique.mockResolvedValue(collection);
    prismaMock.nftWalletMintCooldown.findUnique.mockResolvedValue(null);

    nftMetadataServiceMock.buildMetadata.mockReturnValue({
      name: 'Creator Clip',
      description: 'A mintable clip',
      image: 'https://cdn.example.com/clip-42.jpg',
      animation_url: 'https://cdn.example.com/clip-42.mp4',
      attributes: [{ trait_type: 'Duration (s)', value: 30 }],
      royalty: { bps: 500, percent: 5, recipient: walletAddress },
      seller_fee_basis_points: 500,
    });
    ipfsUploadServiceMock.uploadMetadata.mockResolvedValue({
      cid: 'cid-123',
      metadataUri: 'ipfs://cid-123',
    });
    stellarServiceMock.validateAddress.mockReturnValue({ valid: true });
    stellarServiceMock.getAccount.mockResolvedValue({
      accountId: () => walletAddress,
      sequenceNumber: () => '1',
      incrementSequenceNumber: () => undefined,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        NftMintService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NftMetadataService, useValue: nftMetadataServiceMock },
        { provide: IpfsUploadService, useValue: ipfsUploadServiceMock },
        { provide: StellarService, useValue: stellarServiceMock },
        { provide: NftConfig, useValue: nftConfigMock },
      ],
    }).compile();

    service = moduleRef.get(NftMintService);
  });

  afterEach(() => {
    if (originalContractId === undefined) {
      delete process.env.SOROBAN_NFT_CONTRACT_ID;
    } else {
      process.env.SOROBAN_NFT_CONTRACT_ID = originalContractId;
    }
  });

  it('covers metadata upload, mint authorization boundary, and unsigned Soroban mint XDR preparation', async () => {
    // 1) Metadata upload (backend -> IPFS)
    const upload = await service.uploadMetadataToIPFS(42, 'clipcash-default');

    expect(nftMetadataServiceMock.buildMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ id: 42, clipUrl: clip.clipUrl }),
      expect.objectContaining({ collection: expect.objectContaining({ collectionId: 'clipcash-default' }) }),
    );
    expect(ipfsUploadServiceMock.uploadMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Creator Clip',
        animation_url: clip.clipUrl,
      }),
    );
    expect(prismaMock.clip.update).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { metadataUri: 'ipfs://cid-123' },
    });
    expect(upload).toEqual({
      clipId: 42,
      cid: 'cid-123',
      metadataUri: 'ipfs://cid-123',
    });

    // 2) Contract mint preparation (backend -> Soroban tx build)
    // After upload, the clip is read again and now has metadata.
    prismaMock.clip.findUnique.mockResolvedValue({
      ...clip,
      metadataUri: 'ipfs://cid-123',
    });

    const prepared = await service.prepareMintTx(
      42,
      walletAddress,
      'clipcash-default',
    );

    expect(stellarServiceMock.validateAddress).toHaveBeenCalledWith(walletAddress);
    expect(stellarServiceMock.getAccount).toHaveBeenCalledWith(walletAddress);
    expect(prepared).toMatchObject({
      network: 'testnet',
      contractId: nftConfigMock.contractId,
      clipId: 42,
      collectionId: 'clipcash-default',
      walletAddress,
      metadataUri: 'ipfs://cid-123',
      royaltyBps: 500,
      isSoulbound: false,
    });
    expect(typeof prepared.xdr).toBe('string');
    expect(prepared.xdr.length).toBeGreaterThan(0);
  });

  it('blocks mint preparation for an already minted clip (contract/state safety boundary)', async () => {
    prismaMock.clip.findUnique.mockResolvedValue({
      ...clip,
      metadataUri: 'ipfs://cid-123',
      mintAddress: 'TOKEN-42',
      nftStatus: 'minted',
    });

    await expect(
      service.prepareMintTx(42, walletAddress, 'clipcash-default'),
    ).rejects.toThrow('already minted');
  });
});
