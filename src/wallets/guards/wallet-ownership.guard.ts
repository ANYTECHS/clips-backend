import {
  Injectable,
  CanActivate,
  ExecutionContext,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WalletOwnershipGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const userId = request.user?.userId;
    const walletId = request.params.id;

    if (!userId) {
      return false;
    }

    if (!walletId) {
      return true;
    }

    // Guards run before pipes, so reject malformed IDs here instead of
    // passing NaN to Prisma (Issue #1429).
    if (!/^[1-9]\d*$/.test(String(walletId))) {
      throw new BadRequestException('Wallet ID must be a positive integer');
    }

    const wallet = await this.prisma.wallet.findUnique({
      where: { id: Number(walletId) },
    });

    if (!wallet || wallet.userId !== userId) {
      // Return 404 to avoid leaking existence of wallets belonging to others
      throw new NotFoundException(`Wallet ${walletId} not found`);
    }

    return true;
  }
}
