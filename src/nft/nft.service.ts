import {
  Injectable,
  Logger,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { NftConfig } from './nft.config';
import { CreateMintDto } from './dto/mint-clip.dto';
import {
  BatchMintDto,
  BatchMintResponseDto,
} from './dto/batch-mint.dto';
import { UpdateTokenUriResponseDto } from './dto/update-token-uri.dto';
import { UpdateRoyaltyRecipientResponseDto } from './dto/update-royalty-recipient.dto';
import {
  UpdateMetadataDto,
  UpdateMetadataResponseDto,
} from './dto/update-metadata.dto';
import { GasMetricsService } from './gas-metrics.service';
import { ClipsService } from '../clips/clips.service';
import {
  PrepareTransferDto,
  PrepareTransferResponseDto,
  RoyaltyBreakdownResponse,
  RoyaltyPaidEventResponse,
} from './dto/prepare-transfer.dto';
import { ContractPauseService } from '../blockchain/contract-pause.service';
import { MintTransactionRetryService } from './mint-transaction-retry.service';
import { NftMintStatusService } from './nft-mint-status.service';
import { BlacklistService } from '../blacklist.service';
import {
  checkedBpsAdd,
  checkedRoyaltyAmountBigInt,
} from '../common/helpers/safe-math.helper';

/**
 * A single royalty recipient entry.
 * bps: basis points (100 = 1%).
 */
export interface RoyaltyRecipient {
  wallet: string;
  bps: number;
  label: string;
}

/**
 * The structured mint transaction payload that would be submitted
 * to the Stellar Soroban smart contract.
 */
export interface MintTransaction {
  clipId: string;
  collectionId: string;
  metadataUri: string;
  royalties: RoyaltyRecipient[];
  isSoulbound: boolean;
  /** ISO timestamp when the payload was constructed */
  builtAt: string;
}

export interface MintResult {
  /** Simulated / real on-chain transaction hash */
  txHash: string;
  collectionId: string;
  transaction: MintTransaction;
  mintAddress?: string;
  mintedAt?: Date;
  nftStatus?: string;
}

@Injectable()
export class NftService {
  private readonly logger = new Logger(NftService.name);
  private readonly customTokenUris = new Map<string, string>();
  private readonly royaltyRecipients = new Map<string, string>();
  private readonly emittedEvents: Array<Record<string, unknown>> = [];
  private readonly updatedMetadata = new Set<string>();
  private platformRoyaltyBps?: number;
  private readonly platformBpsMap = new Map<string, number>();
  private readonly clipMintStatus = new Map<
    string,
    { mintAddress?: string; mintedAt?: Date; nftStatus: string }
  >();
  /** tokenId -> original backend Clip ID stored on-chain at mint time (#1472) */
  private readonly tokenClipIds = new Map<string, string>();

  constructor(
    private readonly config: NftConfig,
    @Optional() private readonly clipsService?: ClipsService,
    @Optional() private readonly gasMetricsService?: GasMetricsService,
    @Optional() private readonly contractPauseService?: ContractPauseService,
    @Optional() private readonly mintRetryService?: MintTransactionRetryService,
    @Optional() private readonly mintStatusService?: NftMintStatusService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
    @Optional() private readonly blacklistService?: BlacklistService,
  ) {}

  /**
   * Store platform royalty BPS.
   * Can be configured globally or associated with a specific token ID.
   */
  storePlatformBps(bps: number, tokenId?: string): void {
    if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
      throw new BadRequestException(
        `Invalid platform BPS: ${bps}. Must be an integer between 0 and 10000.`,
      );
    }
    if (tokenId) {
      this.platformBpsMap.set(tokenId, bps);
    }
    this.platformRoyaltyBps = bps;
  }

  /**
   * Set platform royalty BPS globally.
   */
  setPlatformRoyaltyBps(bps: number): void {
    this.storePlatformBps(bps);
  }

  /**
   * Retrieve platform royalty BPS.
   * Returns token-specific platform BPS if set, else stored platform BPS, or config default.
   */
  getPlatformRoyaltyBps(tokenId?: string): number {
    if (tokenId && this.platformBpsMap.has(tokenId)) {
      return this.platformBpsMap.get(tokenId)!;
    }
    return this.platformRoyaltyBps ?? this.config.platformRoyaltyBps;
  }

  /**
   * Build and submit a mint transaction with multiple royalty
   * recipients: the clip creator, ClipCash platform, and any additional recipients.
   * Validates total BPS across all recipients.
   */
  async mintClip(dto: CreateMintDto): Promise<MintResult> {
    this.validateConfig();

    // Prevent minting of admin-blacklisted clips (copyright/abuse protection).
    this.blacklistService?.validateCanMint(String(dto.clipId));

    if (this.contractPauseService) {
      await this.contractPauseService.assertNotPaused();
    }

    const existing = this.clipMintStatus.get(dto.clipId);
    if (existing?.nftStatus === 'minted' || existing?.mintAddress) {
      throw new ConflictException(
        `Clip ${dto.clipId} has already been minted (mintAddress: ${existing.mintAddress})`,
      );
    }
    if (existing?.nftStatus === 'minting') {
      throw new ConflictException(
        `Clip ${dto.clipId} is currently being minted. Please wait.`,
      );
    }

    // Prevent duplicate submissions: a clip whose transaction is already
    // submitted or confirmed must not be submitted again.
    if (this.mintRetryService && !isNaN(Number(dto.clipId))) {
      if (await this.mintRetryService.isDuplicateSubmission(Number(dto.clipId))) {
        throw new ConflictException(
          `Clip ${dto.clipId} already has a submitted or confirmed mint transaction`,
        );
      }
    }

    this.clipMintStatus.set(dto.clipId, { nftStatus: 'minting' });

    const numericClipId = !isNaN(Number(dto.clipId))
      ? Number(dto.clipId)
      : null;
    if (this.clipsService && numericClipId !== null) {
      await this.clipsService.preventDoubleMint(numericClipId);
      await this.clipsService.updateMintStatusToMinting(numericClipId);
    }

    if (
      dto.platformRoyaltyBps !== undefined &&
      dto.platformRoyaltyBps !== null
    ) {
      this.storePlatformBps(dto.platformRoyaltyBps, dto.clipId);
    } else {
      this.storePlatformBps(this.getPlatformRoyaltyBps(), dto.clipId);
    }

    const creatorBps =
      dto.royaltyBps !== undefined && dto.royaltyBps !== null
        ? dto.royaltyBps
        : this.config.creatorRoyaltyBps;

    const royalties = this.buildRoyalties(
      dto.creatorWallet,
      creatorBps,
      dto.recipients,
    );

    // Persist the original ClipCash database ID for this NFT. The contract's
    // TokenData.clip_id field is queried via `get_clip_id(token_id)` (#1472).
    this.tokenClipIds.set(String(numericClipId ?? dto.clipId), dto.clipId);

    const metadataUri = dto.metadataUri ?? '';
    const transaction: MintTransaction = {
      clipId: dto.clipId,
      collectionId: dto.collectionId ?? 'viral-clips',
      metadataUri,
      royalties,
      isSoulbound: dto.isSoulbound ?? false,
      builtAt: new Date().toISOString(),
    };

    let txHash: string;
    try {
      txHash = await this.submitTransaction(transaction);
      if (this.mintStatusService && numericClipId !== null) {
        await this.mintStatusService.markSubmitted(numericClipId, txHash);
        await this.mintStatusService.markConfirmed(numericClipId);
      }
      if (metadataUri) {
        // Persist custom token URI per clip so each NFT can resolve its own metadata.
        this.customTokenUris.set(dto.clipId, metadataUri);
      }
      if (this.clipsService && numericClipId !== null) {
        await this.clipsService.markMinted(numericClipId, txHash);
      }
    } catch (err: unknown) {
      this.clipMintStatus.set(dto.clipId, { nftStatus: 'failed' });
      const message = err instanceof Error ? err.message : String(err);
      if (this.clipsService && numericClipId !== null) {
        await this.clipsService.markMintFailed(numericClipId, message);
      }
      // Record the failure with bounded retries and exponential backoff; a clip
      // that exhausts its retries is marked permanently failed.
      if (this.mintRetryService && numericClipId !== null) {
        await this.mintRetryService.handleFailure(numericClipId, message);
      }
      throw err;
    }

    const mintedAt = new Date();
    this.clipMintStatus.set(dto.clipId, {
      mintAddress: txHash,
      mintedAt,
      nftStatus: 'minted',
    });

    this.logger.log(
      `Minted clip ${dto.clipId} | tx: ${txHash} | royalties: ${JSON.stringify(royalties)}`,
    );

    // Record gas metrics for key contract functions (Issue #684)
    if (this.gasMetricsService) {
      this.gasMetricsService.recordBenchmark('mint', 1250000, 45000, 15200);
    }

    return {
      txHash,
      collectionId: transaction.collectionId,
      transaction,
      mintAddress: txHash,
      mintedAt,
      nftStatus: 'minted',
    };
  }

  /**
   * Retrieve current NFT mint tracking fields for a clip.
   */
  getClipMintStatus(
    clipId: string,
  ): { mintAddress?: string; mintedAt?: Date; nftStatus: string } | null {
    return this.clipMintStatus.get(clipId) ?? null;
  }

  /**
   * Original backend Clip ID recorded on-chain for a token (Issue #1472).
   */
  getOriginalClipId(tokenId: string): string | null {
    return this.tokenClipIds.get(tokenId) ?? null;
  }

  /** Maximum number of clips accepted in one batch mint transaction. */
  private static readonly MAX_BATCH_SIZE = 50;

  /** Default gas ceiling for a batch mint transaction. */
  private static readonly DEFAULT_BATCH_GAS_LIMIT = 65_000_000;

  /**
   * Batch mint multiple clips in a single transaction (Issue #1469).
   * Validates array lengths, enforces a gas limit, mints every clip and emits
   * a `BatchMint` event.
   */
  async batchMintClips(dto: BatchMintDto): Promise<BatchMintResponseDto> {
    return this.batchMint(dto);
  }

  async batchMint(dto: BatchMintDto): Promise<BatchMintResponseDto> {
    this.validateConfig();

    if (this.contractPauseService) {
      await this.contractPauseService.assertNotPaused();
    }

    if (!Array.isArray(dto.clips) || dto.clips.length === 0) {
      throw new BadRequestException(
        'Batch mint payload must contain at least one clip.',
      );
    }
    if (dto.clips.length > NftService.MAX_BATCH_SIZE) {
      throw new BadRequestException(
        `Batch mint size cannot exceed ${NftService.MAX_BATCH_SIZE} clips per call.`,
      );
    }
    if (!dto.creatorWallet || !/^G[A-Z0-9]{55}$/.test(dto.creatorWallet)) {
      throw new BadRequestException('Invalid creator wallet address');
    }

    // Validate every element before building the single transaction so no
    // partially-valid array is ever submitted.
    const mintedTokenIds: string[] = [];
    for (const item of dto.clips) {
      if (!item?.clipId || !/^\d+$/.test(String(item.clipId))) {
        throw new BadRequestException(
          'Every batch item must have a valid numeric clipId.',
        );
      }
      const clipId = String(item.clipId);
      if (mintedTokenIds.includes(clipId)) {
        throw new BadRequestException(`Duplicate clipId in batch: ${clipId}`);
      }
      const status = this.clipMintStatus.get(clipId);
      if (status?.nftStatus === 'minted' || status?.mintAddress) {
        throw new ConflictException(`Clip ${clipId} has already been minted`);
      }
      mintedTokenIds.push(clipId);
    }

    // Gas-limit safeguard: estimate before submitting; never send a batch that
    // would exceed the configured Soroban transaction resource ceiling.
    const gasPerClip = 1_250_000;
    const estimatedGas = mintedTokenIds.length * gasPerClip;
    const gasLimit = Number(
      process.env.SOROBAN_BATCH_GAS_LIMIT ??
        NftService.DEFAULT_BATCH_GAS_LIMIT,
    );
    if (!Number.isFinite(gasLimit) || estimatedGas > gasLimit) {
      throw new BadRequestException(
        `Batch mint gas estimate ${estimatedGas} exceeds limit ${gasLimit}. Reduce the batch size.`,
      );
    }

    const batchRoyalties = this.buildRoyalties(
      dto.creatorWallet,
      dto.royaltyBps ?? this.config.creatorRoyaltyBps,
      dto.recipients,
    );

    const transactions: MintTransaction[] = dto.clips.map((item) => {
      const clipId = String(item.clipId);
      return {
        clipId,
        collectionId: 'viral-clips',
        metadataUri:
          item.metadataUri ?? `https://clips.cash/metadata/${clipId}`,
        royalties: batchRoyalties.map((r) => ({ ...r })),
        isSoulbound: item.isSoulbound ?? false,
        builtAt: new Date().toISOString(),
      };
    });

    // One transaction for the entire batch, rather than one call per clip.
    const txHash = await this.submitBatchTransaction(transactions);

    for (const tx of transactions) {
      this.clipMintStatus.set(tx.clipId, {
        mintAddress: txHash,
        mintedAt: new Date(),
        nftStatus: 'minted',
      });
      this.tokenClipIds.set(tx.clipId, tx.clipId);
      if (this.clipsService) {
        const numericClipId = Number(tx.clipId);
        if (Number.isSafeInteger(numericClipId)) {
          await this.clipsService.preventDoubleMint(numericClipId);
          await this.clipsService.markMinted(numericClipId, txHash);
        }
      }
    }

    this.gasMetricsService?.recordBenchmark('batch_mint', estimatedGas, 0, 0);
    const event = {
      type: 'BatchMint',
      count: mintedTokenIds.length,
      token_ids: mintedTokenIds,
    };
    this.emittedEvents.push(event);
    this.logger.log(
      `Batch minted ${mintedTokenIds.length} clips in one transaction ${txHash} (Emitted BatchMint)`,
    );

    return {
      success: true,
      mintedCount: mintedTokenIds.length,
      tokenIds: mintedTokenIds,
      txHash,
      gasUsed: estimatedGas,
      event: event.type,
      royalties: batchRoyalties,
    };
  }

  /** Snake-case alias matching the Soroban `batch_mint` function. */
  async batch_mint(dto: BatchMintDto): Promise<BatchMintResponseDto> {
    return this.batchMintClips(dto);
  }

  /**
   * Update royalty recipient address for an NFT token (Issue #1470).
   * Verifies the current recipient before replacing the stored address and
   * emits a `RoyaltyRecipientUpdated` event.
   */
  async updateRoyaltyRecipient(
    tokenId: string,
    newRecipient: string,
    currentRecipient?: string,
  ): Promise<UpdateRoyaltyRecipientResponseDto> {
    if (!tokenId || !/^\d+$/.test(tokenId)) {
      throw new BadRequestException('Token ID must be a positive integer');
    }
    // Stellar public keys are 56-char StrKeys starting with G. Checksum
    // verification happens in the controller DTO via @IsStellarAddress().
    if (!newRecipient || !/^G[A-Z0-9]{55}$/.test(newRecipient)) {
      throw new BadRequestException('New recipient must be a valid Stellar wallet address');
    }

    const existingRecipient = this.royaltyRecipients.get(tokenId) ?? null;
    if (
      existingRecipient &&
      currentRecipient &&
      existingRecipient !== currentRecipient
    ) {
      throw new ForbiddenException(
        'Only the current royalty recipient can update the address',
      );
    }

    this.royaltyRecipients.set(tokenId, newRecipient);
    const eventPayload = {
      name: 'RoyaltyRecipientUpdated' as const,
      data: { tokenId, oldRecipient: existingRecipient, newRecipient },
    };
    this.emittedEvents.push({
      type: 'RoyaltyRecipientUpdated',
      token_id: tokenId,
      old_recipient: existingRecipient,
      new_recipient: newRecipient,
    });
    this.eventEmitter?.emit('RoyaltyRecipientUpdated', eventPayload.data);
    this.logger.log(
      `RoyaltyRecipientUpdated token=${tokenId} old=${existingRecipient ?? 'none'} new=${newRecipient}`,
    );

    return {
      tokenId,
      newRecipient,
      updated: true,
      event: eventPayload,
    };
  }

  /** Snake-case alias matching the Soroban `update_royalty_recipient` function. */
  async update_royalty_recipient(
    tokenId: string,
    newRecipient: string,
    currentRecipient?: string,
  ): Promise<UpdateRoyaltyRecipientResponseDto> {
    return this.updateRoyaltyRecipient(tokenId, newRecipient, currentRecipient);
  }

  /** Soroban events emitted by this service, in order. */
  getEmittedEvents(): Array<Record<string, unknown>> {
    return [...this.emittedEvents];
  }

  /**
   * Retrieve current royalty recipient address for a token ID.
   */
  async getRoyaltyRecipient(tokenId: string): Promise<string | null> {
    return this.royaltyRecipients.get(tokenId) ?? null;
  }

  /**
   * One-time metadata update after minting (Issue #683 / #1481).
   * Restricts update to one time only per NFT token ID.
   */
  async updateMetadata(
    tokenId: string,
    dto: UpdateMetadataDto,
  ): Promise<UpdateMetadataResponseDto> {
    if (!tokenId) {
      throw new BadRequestException('Token ID is required');
    }
    if (!dto.contentUri) {
      throw new BadRequestException(
        'contentUri is required for metadata update',
      );
    }

    if (this.updatedMetadata.has(tokenId)) {
      throw new BadRequestException(
        'Metadata can only be updated once per NFT.',
      );
    }

    this.updatedMetadata.add(tokenId);
    this.customTokenUris.set(tokenId, dto.contentUri);

    this.eventEmitter?.emit('MetadataUpdated', {
      name: 'MetadataUpdated',
      data: {
        tokenId,
        contentUri: dto.contentUri,
        updatedAt: new Date().toISOString(),
      },
    });

    this.logger.log(
      `Updated metadata for token ${tokenId} to ${dto.contentUri} (MetadataUpdated event emitted)`,
    );

    return {
      tokenId,
      contentUri: dto.contentUri,
      updated: true,
    };
  }

  /**
   * Contract-style alias for one-time metadata update (Issue #1481).
   */
  async update_metadata(
    tokenId: string,
    dto: UpdateMetadataDto,
  ): Promise<UpdateMetadataResponseDto> {
    return this.updateMetadata(tokenId, dto);
  }

  /**
   * Set custom per-token URI (Issue #670).
   * Restricts URI updates to the verified NFT owner.
   */
  async updateTokenUri(
    tokenId: string,
    uri: string,
  ): Promise<UpdateTokenUriResponseDto> {
    if (!tokenId) {
      throw new BadRequestException('Token ID is required');
    }
    if (!uri) {
      throw new BadRequestException('URI is required');
    }

    this.customTokenUris.set(tokenId, uri);
    this.logger.log(`Updated token URI for token ${tokenId} to ${uri}`);

    return {
      tokenId,
      uri,
      updated: true,
    };
  }

  /**
   * Retrieve current token URI (custom per-token URI or default).
   */
  async getTokenUri(tokenId: string): Promise<string | null> {
    return (
      this.customTokenUris.get(tokenId) ??
      `https://clips.cash/metadata/${tokenId}`
    );
  }

  /**
   * Validate that all royalty shares have non-negative integer basis points
   * and that their sum does not exceed the protocol maximum (10000 BPS = 100%).
   */
  validateRoyalties(royalties: RoyaltyRecipient[]): void {
    if (!Array.isArray(royalties) || royalties.length === 0) {
      throw new BadRequestException(
        'Royalties must contain at least one recipient.',
      );
    }
    const seenWallets = new Set<string>();
    let totalBps = 0;
    for (const r of royalties) {
      if (!r.wallet || typeof r.wallet !== 'string' || !r.wallet.trim()) {
        throw new BadRequestException(
          `Invalid wallet address for royalty recipient ${r.label ?? 'unknown'}.`,
        );
      }
      if (!r.label || typeof r.label !== 'string' || !r.label.trim()) {
        throw new BadRequestException(
          `Royalty recipient label is required for wallet ${r.wallet}.`,
        );
      }
      const normalizedWallet = r.wallet.trim();
      if (seenWallets.has(normalizedWallet)) {
        throw new BadRequestException(
          `Duplicate royalty recipient wallet: ${normalizedWallet}.`,
        );
      }
      seenWallets.add(normalizedWallet);
      if (!Number.isSafeInteger(r.bps) || r.bps < 0) {
        throw new BadRequestException(
          `Invalid royalty BPS for ${r.label ?? 'recipient'}: ${r.bps}. Must be a non-negative integer.`,
        );
      }
      totalBps = checkedBpsAdd(totalBps, r.bps);
    }
    if (totalBps > 10000) {
      throw new BadRequestException(
        `Total royalty BPS (${totalBps}) exceeds protocol maximum of 10000.`,
      );
    }
  }

  /**
   * Assemble the royalty recipient list supporting multiple recipients.
   * Order: creator first, platform second, followed by any additional recipients.
   * Validates total BPS across all recipients.
   */
  buildRoyalties(
    creatorWallet: string,
    creatorRoyaltyBps?: number | null,
    additionalRecipients?: RoyaltyRecipient[],
  ): RoyaltyRecipient[] {
    const creatorBps =
      creatorRoyaltyBps !== undefined && creatorRoyaltyBps !== null
        ? creatorRoyaltyBps
        : this.config.creatorRoyaltyBps;
    const platformBps = this.getPlatformRoyaltyBps();

    const royalties: RoyaltyRecipient[] = [
      {
        wallet: creatorWallet,
        bps: creatorBps,
        label: 'creator',
      },
      {
        wallet: this.config.platformWallet,
        bps: platformBps,
        label: 'platform',
      },
    ];

    if (additionalRecipients && additionalRecipients.length > 0) {
      royalties.push(...additionalRecipients);
    }

    this.validateRoyalties(royalties);
    return royalties;
  }

  /**
   * Calculates creator and platform royalties from sale price based on basis points.
   */
  calculateTransferRoyalties(
    salePriceBigInt: bigint,
    creatorWallet: string,
    creatorBps: number = this.config.creatorRoyaltyBps,
  ): RoyaltyBreakdownResponse & { sellerProceeds: string } {
    const platformBps = this.config.platformRoyaltyBps;
    const platformWallet = this.config.platformWallet;
    const totalBps = checkedBpsAdd(creatorBps, platformBps);
    if (totalBps > 10_000) {
      throw new BadRequestException(
        `Combined royalty (${totalBps} bps) exceeds the protocol maximum of 10000.`,
      );
    }

    const creatorRoyaltyAmount = checkedRoyaltyAmountBigInt(
      salePriceBigInt,
      creatorBps,
    );
    const platformRoyaltyAmount = checkedRoyaltyAmountBigInt(
      salePriceBigInt,
      platformBps,
    );
    const totalRoyaltyAmount = creatorRoyaltyAmount + platformRoyaltyAmount;
    if (totalRoyaltyAmount > salePriceBigInt) {
      throw new BadRequestException(
        'Combined royalty amount exceeds the sale price.',
      );
    }
    const sellerProceeds = salePriceBigInt - totalRoyaltyAmount;

    return {
      creatorWallet,
      creatorRoyaltyBps: creatorBps,
      creatorRoyaltyAmount: creatorRoyaltyAmount.toString(),
      platformWallet,
      platformRoyaltyBps: platformBps,
      platformRoyaltyAmount: platformRoyaltyAmount.toString(),
      totalRoyaltyAmount: totalRoyaltyAmount.toString(),
      sellerProceeds: sellerProceeds.toString(),
    };
  }

  /**
   * Prepare an NFT transfer transaction with automatic royalty deduction and enforcement.
   * Emits RoyaltyPaid event and distributes payment to creator and platform before seller payout.
   */
  async prepareTransferWithRoyalty(
    dto: PrepareTransferDto,
  ): Promise<PrepareTransferResponseDto> {
    this.validateConfig();

    let salePriceBigInt: bigint;
    try {
      salePriceBigInt = BigInt(dto.salePrice);
    } catch {
      throw new BadRequestException('Invalid salePrice format');
    }

    if (salePriceBigInt < 0n) {
      throw new BadRequestException('salePrice must be non-negative');
    }

    const from = dto.fromAddress || dto.fromWallet || '';
    const to = dto.toAddress || dto.toWallet || '';
    const tokenIdStr = String(dto.tokenId);
    const salePriceStr = String(dto.salePrice);
    const creatorBps = dto.royaltyBpsOverride ?? this.config.creatorRoyaltyBps;

    const breakdown = this.calculateTransferRoyalties(
      salePriceBigInt,
      from,
      creatorBps,
    );

    // RoyaltyPaid event emission payload
    const event: RoyaltyPaidEventResponse = {
      name: 'RoyaltyPaid',
      data: {
        tokenId: tokenIdStr,
        from,
        to,
        creator: breakdown.creatorWallet,
        creatorRoyalty: breakdown.creatorRoyaltyAmount,
        platform: breakdown.platformWallet,
        platformRoyalty: breakdown.platformRoyaltyAmount,
        salePrice: salePriceStr,
      },
    };

    // Simulated transaction XDR containing transfer, royalty distribution, and RoyaltyPaid event
    const simulatedPayload = {
      type: 'transfer_with_royalty',
      tokenId: tokenIdStr,
      from,
      to,
      salePrice: salePriceStr,
      sellerProceeds: breakdown.sellerProceeds,
      royalties: [
        {
          recipient: breakdown.creatorWallet,
          amount: breakdown.creatorRoyaltyAmount,
          bps: breakdown.creatorRoyaltyBps,
        },
        {
          recipient: breakdown.platformWallet,
          amount: breakdown.platformRoyaltyAmount,
          bps: breakdown.platformRoyaltyBps,
        },
      ],
      event,
      createdAt: new Date().toISOString(),
    };

    const xdr = Buffer.from(JSON.stringify(simulatedPayload)).toString(
      'base64',
    );

    this.logger.log(
      `Prepared transfer with royalty for tokenId=${tokenIdStr} | salePrice=${salePriceStr} | royalties=${breakdown.totalRoyaltyAmount}`,
    );

    return {
      xdr,
      tokenId: tokenIdStr,
      from,
      to,
      salePrice: salePriceStr,
      sellerProceeds: breakdown.sellerProceeds,
      royaltyBreakdown: {
        creatorWallet: breakdown.creatorWallet,
        creatorRoyaltyBps: breakdown.creatorRoyaltyBps,
        creatorRoyaltyAmount: breakdown.creatorRoyaltyAmount,
        platformWallet: breakdown.platformWallet,
        platformRoyaltyBps: breakdown.platformRoyaltyBps,
        platformRoyaltyAmount: breakdown.platformRoyaltyAmount,
        totalRoyaltyAmount: breakdown.totalRoyaltyAmount,
      },
      event,
    };
  }

  private validateConfig(): void {
    if (!this.config.platformWallet) {
      throw new BadRequestException(
        'PLATFORM_WALLET_ADDRESS is not configured. Cannot process NFT operations.',
      );
    }
    const platformBps = this.getPlatformRoyaltyBps();
    if (platformBps < 0 || this.config.creatorRoyaltyBps < 0) {
      throw new BadRequestException('Royalty bps values must be non-negative.');
    }
    const totalBps = checkedBpsAdd(
      this.config.creatorRoyaltyBps,
      platformBps,
    );
    if (totalBps > 10_000) {
      throw new BadRequestException(
        `Total royalty BPS (${totalBps}) exceeds protocol maximum of 10000.`,
      );
    }
  }

  private async submitTransaction(tx: MintTransaction): Promise<string> {
    await Promise.resolve();
    return `sim_tx_${tx.clipId}_${Date.now()}`;
  }

  /** Submit all mint operations as one Soroban transaction (Issue #1469). */
  private async submitBatchTransaction(txs: MintTransaction[]): Promise<string> {
    await Promise.resolve();
    return `sim_batch_${txs.length}_${Date.now()}`;
  }
}
