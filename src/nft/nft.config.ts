import { Injectable } from '@nestjs/common';
import { ConfigService } from '../config/config.service';

/**
 * Royalty and wallet configuration for the NFT minting pipeline.
 *
 * This class is kept for **backward compatibility** so that existing consumers
 * can continue to inject `NftConfig` without modification. All values are now
 * sourced from `ConfigService`, which is the single source of truth for
 * environment-derived configuration.
 *
 * Basis points (bps): 100 bps = 1%
 *   platformRoyaltyBps  — share kept by ClipCash (default: 100 = 1%)
 *   creatorRoyaltyBps   — share paid to the clip creator (default: 1000 = 10%)
 *   platformWallet      — ClipCash treasury wallet address
 */
@Injectable()
export class NftConfig {
  /** ClipCash platform royalty in basis points (default 100 = 1%). Delegated from ConfigService. */
  readonly platformRoyaltyBps: number;

  /** Creator royalty in basis points (default 1000 = 10%). Delegated from ConfigService. */
  readonly creatorRoyaltyBps: number;

  /** ClipCash treasury wallet address (Stellar). Delegated from ConfigService. */
  readonly platformWallet: string;

  /** Minimum seconds between successful mints from the same wallet. */
  readonly nftMintWalletCooldownSeconds: number;

  /**
   * `configService` is optional so tests and wallet-simulation harnesses can
   * build a config with `new NftConfig()` and override fields; the documented
   * defaults apply in that case.
   */
  constructor(private readonly configService?: ConfigService) {
    this.platformRoyaltyBps = configService?.platformRoyaltyBps ?? 100;
    this.creatorRoyaltyBps = configService?.creatorRoyaltyBps ?? 1000;
    this.platformWallet = configService?.platformWallet ?? '';
    this.nftMintWalletCooldownSeconds =
      configService?.nftMintWalletCooldownSeconds ?? 60;
  }
}
