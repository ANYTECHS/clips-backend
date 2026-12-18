/**
 * NftMintService handles clip metadata uploads, ownership checks, and Soroban
 * mint transaction preparation.
 */
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { clipOwnerInclude } from '../prisma/query-helpers';
import {
  collectClipPlatforms,
  NftMetadataService,
} from '../nft/nft-metadata.service';
import { IpfsUploadService } from '../nft/ipfs-upload.service';
import {
  LOW_BALANCE_THRESHOLD_XLM,
  StellarService,
} from '../stellar/stellar.service';
import { NftConfig } from '../nft/nft.config';
import { ContractPauseService } from '../blockchain/contract-pause.service';
import { GasMetricsService } from '../nft/gas-metrics.service';
import {
  DEFAULT_NFT_COLLECTION_ID,
  isSupportedNftCollectionId,
} from '../nft/nft-collections.constants';
import {
  Contract,
  TransactionBuilder,
  TimeoutInfinite,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import type { RoyaltyRecipient } from '../nft/nft.service';
import { checkedBpsAdd } from '../common/helpers/safe-math.helper';

export interface UploadMetadataResult {
  clipId: number;
  cid: string;
  metadataUri: string;
}

export interface PrepareMintTxOptions {
  royaltyBps?: number;
  platformRoyaltyBps?: number;
  recipients?: RoyaltyRecipient[];
}

export interface PrepareMintTxResult {
  xdr: string;
  network: string;
  contractId: string;
  clipId: number;
  collectionId: string;
  walletAddress: string;
  metadataUri: string;
  royaltyBps: number;
  royalties: RoyaltyRecipient[];
  isSoulbound: boolean;
}

@Injectable()
export class NftMintService {
  private readonly logger = new Logger(NftMintService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly nftMetadataService: NftMetadataService,
    private readonly ipfsUploadService: IpfsUploadService,
    private readonly stellarService: StellarService,
    private readonly nftConfig: NftConfig,
    @Optional() private readonly contractPauseService?: ContractPauseService,
    @Optional() private readonly gasMetricsService?: GasMetricsService,
  ) {}

  // ──────────────────────────────────────────────────────────────────────────
  // Issue #748 — Upload clip metadata to IPFS
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Build NFT metadata JSON and upload it to IPFS (Pinata or nft.storage).
   *
   * Metadata fields:
   *  - name         → clip.title ?? `Clip #${id}`
   *  - description  → clip.caption ?? `ClipCash generated clip ${id}`
   *  - image        → clip.thumbnail (used as cover/poster image)
   *  - animation_url → clip.clipUrl (the video itself)
   *  - attributes   → duration, viralityScore, createdAt, royalty BPS/percent
   *  - royalty      → { bps, percent, recipient? } for marketplace integrations
   *  - seller_fee_basis_points → royaltyBps (OpenSea royalty field)
   *
   * Behaviour:
   *  - Idempotent: if Clip.metadataUri is already set, returns the existing
   *    CID without re-uploading.
   *  - Persists the returned CID to Clip.metadataUri in the database.
   *  - Delegates provider resolution (Pinata vs nft.storage) to IpfsUploadService.
   *
   * @param clipId       Clip whose metadata should be uploaded.
   * @param collectionId Collection the clip is being minted into (metadata is
   *                     stamped with the collection's name/type/category).
   * @returns            UploadMetadataResult with clipId, cid, and metadataUri.
   */
  async uploadMetadataToIPFS(
    clipId: number,
    collectionId: string = DEFAULT_NFT_COLLECTION_ID,
  ): Promise<UploadMetadataResult> {
    const collection = await this.requireCollection(collectionId);
    const clip = await this.prisma.clip.findUnique({
      where: { id: clipId },
      include: {
        ...clipOwnerInclude,
        clipPosts: { select: { platform: true } },
      },
    });

    if (!clip) throw new NotFoundException(`Clip ${clipId} not found`);
    if (!clip) {
      throw new NotFoundException(`Clip ${clipId} not found`);
    }
    if (!clip.clipUrl) {
      throw new BadRequestException(
        `Clip ${clipId} is missing a clip URL — metadata cannot be built until the clip has been generated`,
      );
    }

    if (clip.metadataUri) {
      if (clip.collectionId && clip.collectionId !== collectionId) {
        throw new BadRequestException(
          `Clip ${clipId} metadata already belongs to collection '${clip.collectionId}'`,
        );
      }
      const cid = clip.metadataUri.replace(/^ipfs:\/\//, '');
      this.logger.log(
        `Clip ${clipId} already has IPFS metadata — returning cached CID: ${cid}`,
      );
      return { clipId, cid, metadataUri: clip.metadataUri };
    }

    const metadata = this.nftMetadataService.build({
      id: clip.id,
      title: clip.title,
      caption: clip.caption,
      clipUrl: clip.clipUrl,
      thumbnail: clip.thumbnail,
      duration: clip.duration,
      viralityScore: clip.viralityScore,
      createdAt: clip.createdAt,
      royaltyBps: clip.royaltyBps ?? 1000,
      platforms: collectClipPlatforms(clip.platform, clip.clipPosts),
      collection: {
        collectionId: collection.collectionId,
        name: collection.name,
        type: collection.type,
        metadata: collection.metadata as Record<string, unknown>,
      },
    });
    // Upload to IPFS — provider (Pinata / nft.storage) resolved by config.

    const metadataUri = await this.ipfsUploadService.uploadMetadata(
      metadata,
      clipId,
    );

    // Persist the CID to the Clip record so subsequent mint calls can
    // skip the upload step.
    await this.prisma.clip.update({
      where: { id: clipId },
      data: {
        metadataUri,
        collectionId,
        ...(collection.royaltyBps !== null
          ? { royaltyBps: collection.royaltyBps }
          : {}),
      },
    });
    const cid = metadataUri.replace(/^ipfs:\/\//, '');
    this.logger.log(
      `Clip ${clipId} metadata uploaded to IPFS — CID: ${cid} | provider: ${process.env.IPFS_PROVIDER ?? 'pinata'}`,
    );
    return { clipId, cid, metadataUri };
  }

  async prepareMintTx(
    clipId: number,
    walletAddress: string,
    collectionId?: string,
    isSoulbound = false,
    options?: PrepareMintTxOptions,
  ): Promise<PrepareMintTxResult> {
    // Emergency pause blocks minting on the prepare/enqueue path too (#1465).
    await this.contractPauseService?.assertNotPaused();

    const addrValidation = this.stellarService.validateAddress(walletAddress);
    if (!addrValidation.valid) {
      throw new BadRequestException(
        addrValidation.message ?? `Invalid Stellar wallet: ${walletAddress}`,
      );
    }
    await this.assertMintCooldown(walletAddress);

    const clip = await this.prisma.clip.findUnique({ where: { id: clipId } });
    if (!clip) throw new NotFoundException(`Clip ${clipId} not found`);
    if (clip.mintAddress || clip.nftStatus === 'minted')
      throw new ConflictException(`Clip ${clipId} is already minted`);
    if (clip.nftStatus === 'minting')
      throw new ConflictException(
        `Clip ${clipId} is currently being minted. Please wait.`,
      );
    if (this.isPosted(clip.postStatus)) {
      throw new BadRequestException(
        `Posted clips cannot be minted. Clip ${clipId} has already been posted.`,
      );
    }

    const selectedCollectionId =
      collectionId ?? clip.collectionId ?? DEFAULT_NFT_COLLECTION_ID;
    const collection = await this.requireCollection(selectedCollectionId);
    if (
      clip.metadataUri &&
      clip.collectionId &&
      clip.collectionId !== selectedCollectionId
    ) {
      throw new BadRequestException(
        `Clip ${clipId} metadata already belongs to collection '${clip.collectionId}'`,
      );
    }
    if (collection.maxSupply !== null) {
      const supply = await this.getCollectionSupply(selectedCollectionId);
      if (supply >= collection.maxSupply) {
        throw new BadRequestException(
          `Collection '${selectedCollectionId}' has reached its maximum supply`,
        );
      }
    }

    let metadataUri = clip.metadataUri;
    if (!metadataUri) {
      this.logger.log(
        `Clip ${clipId} has no metadataUri — uploading to IPFS before building XDR`,
      );
      metadataUri = (
        await this.uploadMetadataToIPFS(clipId, selectedCollectionId)
      ).metadataUri;
    }

    const royaltyBps =
      options?.royaltyBps ?? collection.royaltyBps ?? clip.royaltyBps ?? 1000;
    const creatorRoyaltyBps = royaltyBps;
    const platformRoyaltyBps =
      options?.platformRoyaltyBps ?? this.nftConfig.platformRoyaltyBps;

    const royalties = this.buildAndValidateRoyalties(
      walletAddress,
      creatorRoyaltyBps,
      platformRoyaltyBps,
      options?.recipients,
    );

    const contractId = process.env.SOROBAN_NFT_CONTRACT_ID ?? '';
    if (!contractId) {
      throw new BadRequestException(
        'SOROBAN_NFT_CONTRACT_ID is not configured — cannot prepare mint transaction',
      );
    }

    await this.prisma.clip.update({
      where: { id: clipId },
      data: {
        collectionId: selectedCollectionId,
        nftStatus: 'minting',
        mintWalletAddress: walletAddress,
        isSoulbound,
        ...(collection.royaltyBps !== null
          ? { royaltyBps: collection.royaltyBps }
          : options?.royaltyBps !== undefined
            ? { royaltyBps: options.royaltyBps }
            : {}),
      },
    });

    const xdr = await this.buildMintXdr({
      clipId,
      collectionId: selectedCollectionId,
      walletAddress,
      contractId,
      metadataUri,
      royaltyBps,
      royalties,
      network: this.stellarService.network,
      isSoulbound,
    });

    this.logger.log(
      `Mint XDR prepared — clip: ${clipId}, collection: ${selectedCollectionId}, wallet: ${walletAddress}, network: ${this.stellarService.network}, royaltyBps: ${royaltyBps}, recipients: ${royalties.length}`,
    );

    // Issue #1482 — record gas usage for mint operations.
    this.gasMetricsService?.recordBenchmark('mint');

    return {
      xdr,
      network: this.stellarService.network,
      contractId,
      clipId,
      collectionId: selectedCollectionId,
      walletAddress,
      metadataUri,
      royaltyBps,
      royalties,
      isSoulbound,
    };
  }

  async validateClipOwner(clipId: number, userId: number): Promise<void> {
    const clip = await this.prisma.clip.findUnique({
      where: { id: clipId },
      include: clipOwnerInclude,
    });
    if (!clip) throw new NotFoundException(`Clip ${clipId} not found`);
    if (clip.video.userId !== userId) {
      throw new ForbiddenException(`You do not own clip ${clipId}`);
    }
  }

  async assertSufficientBalance(walletAddress: string): Promise<void> {
    if (typeof this.stellarService.getWalletBalance !== 'function') {
      return;
    }
    const validation = this.stellarService.validateAddress(walletAddress);
    if (!validation.valid) {
      return;
    }
    try {
      let balance: number;
      try {
        const res = await this.stellarService.getWalletBalance(walletAddress);
        balance = res.balance;
      } catch (err) {
        if (err instanceof NotFoundException) {
          balance = 0;
        } else {
          throw err;
        }
      }
      if (balance < LOW_BALANCE_THRESHOLD_XLM) {
        throw new BadRequestException(
          `Insufficient wallet balance to cover minting fees. ` +
            `Your wallet has ${balance.toFixed(2)} XLM but at least ${LOW_BALANCE_THRESHOLD_XLM} XLM is recommended. ` +
            `Top up your wallet and try again.`,
        );
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.warn(
        `Balance pre-check skipped for wallet ${walletAddress}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async assertMintCooldown(walletAddress: string): Promise<void> {
    const cooldownSeconds = this.nftConfig.nftMintWalletCooldownSeconds ?? 60;
    if (cooldownSeconds <= 0) return;

    const lastMint = await this.prisma.nftWalletMintCooldown.findUnique({
      where: { walletAddress },
    });
    if (!lastMint) return;

    const retryAt = new Date(
      lastMint.lastMintAt.getTime() + cooldownSeconds * 1000,
    );
    const retryAfterSeconds = Math.ceil(
      (retryAt.getTime() - Date.now()) / 1000,
    );
    if (retryAfterSeconds <= 0) return;

    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: `Wallet mint cooldown is active. Retry in ${retryAfterSeconds} second(s).`,
        error: 'Too Many Requests',
        retryAfterSeconds,
        retryAt: retryAt.toISOString(),
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async recordSuccessfulMint(walletAddress: string): Promise<void> {
    const lastMintAt = new Date();
    await this.prisma.nftWalletMintCooldown.upsert({
      where: { walletAddress },
      create: { walletAddress, lastMintAt },
      update: { lastMintAt },
    });
  }

  /**
   * Record a confirmed on-chain mint on the clip (#1431).
   *
   * Idempotent and duplicate-safe:
   *  - repeating the call for a clip already confirmed with the same token
   *    returns the stored record instead of failing, so client/webhook retries
   *    are harmless;
   *  - a clip already minted with a *different* token is rejected;
   *  - the write is a conditional update (`mintAddress IS NULL` and not yet
   *    `minted`), so two concurrent confirmations cannot both win;
   *  - `mintAddress` and `mintTxHash` are unique, so the same token or
   *    transaction can never be attached to two clips.
   */
  async confirmMint(
    clipId: number,
    mintAddress: string,
    onChainOwnerAddress: string,
    txHash?: string,
  ): Promise<{
    clipId: number;
    mintAddress: string;
    mintedAt: Date;
    nftStatus: string;
    mintTxHash?: string | null;
    mintContractId?: string | null;
  }> {
    const clip = await this.prisma.clip.findUnique({ where: { id: clipId } });
    if (!clip) throw new NotFoundException(`Clip ${clipId} not found`);
    if (clip.mintAddress || clip.nftStatus === 'minted') {
      const sameToken = clip.mintAddress === mintAddress;
      const sameTx = !txHash || !clip.mintTxHash || clip.mintTxHash === txHash;
      if (sameToken && sameTx) {
        // Idempotent replay of an already-recorded confirmation.
        return {
          clipId,
          mintAddress,
          mintedAt: clip.mintedAt ?? new Date(),
          nftStatus: 'minted',
          mintTxHash: clip.mintTxHash ?? null,
          mintContractId: clip.mintContractId ?? null,
        };
      }
      throw new BadRequestException(`Clip ${clipId} already minted`);
    }
    if (
      !clip.mintWalletAddress ||
      clip.mintWalletAddress !== onChainOwnerAddress
    ) {
      throw new ConflictException(
        `On-chain owner does not match the wallet used to prepare clip ${clipId} mint`,
      );
    }

    const mintedAt = new Date();
    const mintContractId = process.env.SOROBAN_NFT_CONTRACT_ID || null;
    try {
      await this.prisma.clip.update({
        where: { id: clipId, mintAddress: null, nftStatus: { not: 'minted' } },
        data: {
          mintAddress,
          mintedAt,
          nftStatus: 'minted',
          ...(txHash ? { mintTxHash: txHash } : {}),
          ...(mintContractId ? { mintContractId } : {}),
        },
      });
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'P2025') {
        throw new ConflictException(
          `Clip ${clipId} was already confirmed by a concurrent request`,
        );
      }
      if (code === 'P2002') {
        throw new ConflictException(
          'This token or transaction hash is already linked to another clip',
        );
      }
      throw err;
    }
    if (clip.mintWalletAddress) {
      await this.recordSuccessfulMint(clip.mintWalletAddress);
    }
    this.logger.log(
      `Clip ${clipId} confirmed as minted — token: ${mintAddress}` +
        (txHash ? `, tx: ${txHash}` : ''),
    );
    return {
      clipId,
      mintAddress,
      mintedAt,
      nftStatus: 'minted',
      mintTxHash: txHash ?? null,
      mintContractId,
    };
  }

  async prepareBurnTx(
    clipId: number,
    walletAddress: string,
    refundRoyalties = false,
  ) {
    if (!Number.isSafeInteger(clipId) || clipId <= 0) {
      throw new BadRequestException('Token ID must be a positive safe integer');
    }
    const addrValidation = this.stellarService.validateAddress(walletAddress);
    if (!addrValidation.valid)
      throw new BadRequestException(addrValidation.message);
    const contractId = process.env.SOROBAN_NFT_CONTRACT_ID ?? '';
    if (!contractId)
      throw new BadRequestException('SOROBAN_NFT_CONTRACT_ID not configured');
    return {
      xdr: Buffer.from(
        JSON.stringify({
          contract: contractId,
          function: 'burn',
          args: { owner: walletAddress, token_id: String(clipId) },
          network: this.stellarService.network,
        }),
      ).toString('base64'),
      tokenId: clipId,
      owner: walletAddress,
      contractId,
      network: this.stellarService.network,
    };
  }

  async prepareSetRoyaltiesTx(
    clipId: number,
    walletAddress: string,
    shares: Array<{ recipient: string; bps: number }>,
  ) {
    if (!this.stellarService.validateAddress(walletAddress).valid) {
      throw new BadRequestException(`Invalid wallet: ${walletAddress}`);
    }
    const totalBps = shares.reduce((sum, share) => sum + share.bps, 0);
    if (totalBps > 10000) {
      throw new BadRequestException(
        `Combined royalty shares (${totalBps} bps) exceed 10000 bps`,
      );
    }
    const contractId = process.env.SOROBAN_NFT_CONTRACT_ID ?? '';
    if (!contractId)
      throw new BadRequestException('SOROBAN_NFT_CONTRACT_ID not configured');
    return {
      xdr: Buffer.from(
        JSON.stringify({
          contract: contractId,
          function: 'set_royalties',
          args: { token_id: String(clipId), royalties: shares },
          network: this.stellarService.network,
        }),
      ).toString('base64'),
      tokenId: clipId,
      shares,
      totalBps,
    };
  }

  async prepareClaimRoyaltiesTx(
    clipId: number,
    walletAddress: string,
    assetContractId?: string,
  ) {
    if (!this.stellarService.validateAddress(walletAddress).valid) {
      throw new BadRequestException(`Invalid wallet: ${walletAddress}`);
    }
    const contractId = process.env.SOROBAN_NFT_CONTRACT_ID ?? '';
    if (!contractId)
      throw new BadRequestException('SOROBAN_NFT_CONTRACT_ID not configured');
    return {
      xdr: Buffer.from(
        JSON.stringify({
          contract: contractId,
          function: 'claim_royalties',
          args: {
            recipient: walletAddress,
            token_id: String(clipId),
            ...(assetContractId ? { asset_contract_id: assetContractId } : {}),
          },
          network: this.stellarService.network,
        }),
      ).toString('base64'),
      tokenId: clipId,
      recipient: walletAddress,
      claimableBalance: 0,
      contractId,
      network: this.stellarService.network,
    };
  }

  private isPosted(postStatus: unknown): boolean {
    if (!postStatus || typeof postStatus !== 'object') return false;
    return Object.values(postStatus as Record<string, unknown>).some(
      (value) => value === 'posted',
    );
  }

  private async requireCollection(collectionId: string) {
    if (!isSupportedNftCollectionId(collectionId)) {
      throw new BadRequestException(
        `Unsupported collectionId: ${collectionId}`,
      );
    }
    const collection = await this.prisma.nftCollection.findUnique({
      where: { collectionId },
    });
    if (!collection) {
      throw new BadRequestException(
        `Unsupported collectionId: ${collectionId}`,
      );
    }
    return collection;
  }

  private async getCollectionSupply(collectionId: string): Promise<number> {
    return this.prisma.clip.count({
      where: {
        collectionId,
        mintAddress: { not: null },
        nftStatus: { not: 'burned' },
      },
    });
  }

  private buildAndValidateRoyalties(
    creatorWallet: string,
    creatorRoyaltyBps: number,
    platformRoyaltyBps: number,
    additionalRecipients?: RoyaltyRecipient[],
  ): RoyaltyRecipient[] {
    if (!Number.isSafeInteger(creatorRoyaltyBps) || creatorRoyaltyBps < 0) {
      throw new BadRequestException(
        `Invalid creator royalty BPS: ${creatorRoyaltyBps}`,
      );
    }
    if (!Number.isSafeInteger(platformRoyaltyBps) || platformRoyaltyBps < 0) {
      throw new BadRequestException(
        `Invalid platform royalty BPS: ${platformRoyaltyBps}`,
      );
    }

    const royalties: RoyaltyRecipient[] = [
      { wallet: creatorWallet, bps: creatorRoyaltyBps, label: 'creator' },
      {
        wallet: this.nftConfig.platformWallet,
        bps: platformRoyaltyBps,
        label: 'platform',
      },
    ];

    const seenAdditional = new Set<string>();
    for (const recipient of additionalRecipients ?? []) {
      const addrCheck = this.stellarService.validateAddress(recipient.wallet);
      if (!addrCheck.valid) {
        throw new BadRequestException(
          addrCheck.message ??
            `Invalid royalty recipient Stellar address: ${recipient.wallet}`,
        );
      }
      if (!recipient.label || !recipient.label.trim()) {
        throw new BadRequestException(
          `Royalty recipient label is required for wallet ${recipient.wallet}`,
        );
      }
      if (!Number.isSafeInteger(recipient.bps) || recipient.bps < 0) {
        throw new BadRequestException(
          `Invalid royalty BPS for ${recipient.label}: ${recipient.bps}. Must be a non-negative integer.`,
        );
      }
      if (
        recipient.wallet === creatorWallet ||
        recipient.wallet === this.nftConfig.platformWallet ||
        seenAdditional.has(recipient.wallet)
      ) {
        throw new BadRequestException(
          `Duplicate royalty recipient wallet: ${recipient.wallet}`,
        );
      }
      seenAdditional.add(recipient.wallet);
      royalties.push({
        wallet: recipient.wallet,
        bps: recipient.bps,
        label: recipient.label.trim(),
      });
    }

    let totalBps = 0;
    for (const r of royalties) {
      totalBps = checkedBpsAdd(totalBps, r.bps);
    }
    if (totalBps > 10000) {
      throw new BadRequestException(
        `Combined royalty (${totalBps} bps) exceeds maximum of 10000 bps`,
      );
    }

    return royalties;
  }

  private async buildMintXdr(params: {
    clipId: number;
    collectionId: string;
    walletAddress: string;
    contractId: string;
    metadataUri: string;
    royaltyBps: number;
    isSoulbound: boolean;
    royalties: RoyaltyRecipient[];
    network: string;
  }): Promise<string> {
    const mapOf = (entries: Array<[string, xdr.ScVal]>): xdr.ScVal =>
      xdr.ScVal.scvMap(
        entries.map(
          ([k, v]) =>
            new xdr.ScMapEntry({
              key: nativeToScVal(k, { type: 'string' }),
              val: v,
            }),
        ),
      );

    const recipientsVec = xdr.ScVal.scvVec(
      params.royalties.map((recipient) =>
        mapOf([
          ['wallet', nativeToScVal(recipient.wallet, { type: 'address' })],
          ['bps', nativeToScVal(recipient.bps, { type: 'u32' })],
          ['label', nativeToScVal(recipient.label, { type: 'string' })],
        ]),
      ),
    );

    // TokenData extension stored on-chain. The original backend Clip ID is
    // persisted alongside royalties so every NFT has a direct, queryable link
    // back to its ClipCash database record (Issue #1472).
    const royaltyExtension = mapOf([
      ['clip_id', nativeToScVal(String(params.clipId), { type: 'string' })],
      ['recipients', recipientsVec],
      ['is_soulbound', nativeToScVal(params.isSoulbound, { type: 'bool' })],
    ]);

    const args: xdr.ScVal[] = [
      nativeToScVal(params.walletAddress, { type: 'address' }),
      nativeToScVal(String(params.clipId), { type: 'string' }),
      nativeToScVal(params.collectionId, { type: 'string' }),
      nativeToScVal(params.metadataUri, { type: 'string' }),
      nativeToScVal(params.royaltyBps, { type: 'u32' }),
      royaltyExtension,
    ];

    const sourceAccount = await this.stellarService.getAccount(
      params.walletAddress,
    );
    const contract = new Contract(params.contractId);
    const operation = contract.call('mint', ...args);

    const tx = new TransactionBuilder(sourceAccount, {
      fee: '10000',
      networkPassphrase: this.stellarService.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(TimeoutInfinite)
      .build();

    return tx.toXDR();
  }
}
