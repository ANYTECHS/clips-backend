import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ConnectWalletDto } from './dto/connect-wallet.dto';
import { WalletValidationService } from './wallet-validation.service';
import {
  DEFAULT_CHAIN,
  SUPPORTED_CHAINS,
  isSupportedChain,
} from './chain.constants';
import { maskAddress } from '@clipcash/shared';
import {
  activeWalletWhere,
  clipOwnerWhere,
} from '../prisma/query-helpers';

export interface DisconnectResult {
  message: string;
  walletId: number;
}

@Injectable()
export class WalletManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly walletValidationService: WalletValidationService,
  ) {}

  /**
   * Masks sensitive wallet information before returning to client
   * @param wallet Wallet object from database
   * @returns Wallet with masked address
   */
  private maskWallet(wallet: any): any {
    return {
      ...wallet,
      address: maskAddress(wallet.address),
    };
  }

  async disconnect(
    walletId: number,
    userId: number,
  ): Promise<DisconnectResult> {
    const wallet = await this.prisma.wallet.findUnique({
      where: { id: walletId },
    });

    if (!wallet || wallet.userId !== userId) {
      throw new NotFoundException(`Wallet ${walletId} not found`);
    }

    if (wallet.deletedAt !== null) {
      throw new ConflictException('Wallet is already disconnected');
    }

    // Check for any open payouts tied to this specific wallet (excluding
    // soft-deleted payout records so that historical data does not block
    // future disconnects).
    const pendingPayout = await this.prisma.payout.findFirst({
      where: {
        walletId,
        status: { in: ['pending', 'pending_approval', 'approved', 'processing'] },
        deletedAt: null,
      },
      select: { id: true, status: true },
    });

    if (pendingPayout) {
      throw new ConflictException(
        `Cannot disconnect wallet: payout ${pendingPayout.id} is still ${pendingPayout.status}`,
      );
    }

    const activeNft = await this.prisma.clip.findFirst({
      where: clipOwnerWhere(userId, {
        OR: [
          { nftStatus: 'minting' },
          { nftStatus: 'minted' },
          { mintAddress: { not: null } },
        ],
      }),
      select: {
        id: true,
      },
    });

    if (activeNft) {
      throw new ConflictException(
        'Cannot disconnect wallet: active NFTs are still associated with this account',
      );
    }

    // Conditional update scoped to the owner and to still-connected wallets so
    // concurrent disconnect requests cannot both succeed (Issue #1429).
    const now = new Date();
    const { count } = await this.prisma.wallet.updateMany({
      where: { id: walletId, userId, deletedAt: null },
      data: { deletedAt: now, updatedAt: now },
    });

    if (count === 0) {
      throw new ConflictException('Wallet is already disconnected');
    }

    return {
      message: 'Wallet disconnected successfully',
      walletId,
    };
  }

  async connect(userId: number, dto: ConnectWalletDto) {
    const chain = dto.chain ?? DEFAULT_CHAIN;
    if (!isSupportedChain(chain)) {
      throw new BadRequestException(
        `Unsupported chain "${chain}". Supported chains: ${SUPPORTED_CHAINS.join(', ')}`,
      );
    }

    this.walletValidationService.validateAddressForChain(dto.address, chain);

    // Signature verification is only supported for Stellar wallets today;
    // Solana and Base/EVM wallets will need their own verification flow.
    if (chain === 'stellar') {
      if (dto.publicKey !== dto.address) {
        throw new BadRequestException(
          'Stellar publicKey must match the wallet address',
        );
      }

      this.walletValidationService.verifySignatureOwnership(
        dto.publicKey,
        dto.signature,
        dto.signedMessage,
      );
    }

    const existingWallet = await this.prisma.wallet.findUnique({
      where: {
        address_chain: {
          address: dto.address,
          chain,
        },
      },
    });
    if (existingWallet && existingWallet.userId !== userId) {
      throw new ConflictException('Wallet is already connected to another user');
    }

    const wallet = await this.prisma.wallet.upsert({
      where: {
        address_chain: {
          address: dto.address,
          chain,
        },
      },
      update: {
        type: dto.type,
        deletedAt: null,
        updatedAt: new Date(),
      },
      create: {
        userId,
        address: dto.address,
        chain,
        type: dto.type,
      },
    });

    return this.maskWallet(wallet);
  }

  async listWallets(userId: number): Promise<any[]> {
    const wallets = await this.prisma.wallet.findMany({
      where: activeWalletWhere(userId),
      orderBy: { connectedAt: 'desc' },
    });
    return wallets.map((w) => this.maskWallet(w));
  }

  async getWalletById(walletId: number, userId: number): Promise<any> {
    const wallet = await this.prisma.wallet.findFirst({
      where: activeWalletWhere(userId, { id: walletId }),
    });

    if (!wallet) {
      throw new NotFoundException(`Wallet ${walletId} not found`);
    }

    return this.maskWallet(wallet);
  }
}
