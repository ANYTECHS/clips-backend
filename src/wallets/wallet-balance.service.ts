import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StellarService } from '../stellar/stellar.service';
import { WalletBalanceResponseDto } from './dto/wallet-balance-response.dto';

@Injectable()
export class WalletBalanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stellarService: StellarService,
  ) {}

  async getBalance(
    walletId: number,
    userId: number,
  ): Promise<WalletBalanceResponseDto> {
    const wallet = await this.prisma.wallet.findUnique({
      where: { id: walletId },
      select: {
        id: true,
        userId: true,
        address: true,
        chain: true,
        deletedAt: true,
      },
    });

    if (!wallet || wallet.userId !== userId || wallet.deletedAt !== null) {
      throw new NotFoundException(`Wallet ${walletId} not found`);
    }

    if (wallet.chain && wallet.chain !== 'stellar') {
      throw new BadRequestException(
        `XLM balance check is only supported for Stellar wallets (wallet ${walletId} is on "${wallet.chain}")`,
      );
    }

    return this.stellarService.getWalletBalance(wallet.address);
  }
}
