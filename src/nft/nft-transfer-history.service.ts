import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  GetNftTransfersQueryDto,
  PaginatedNftTransfersResponseDto,
} from './dto/nft-transfer-history.dto';

/**
 * Serves paginated transfer history written by the durable Soroban indexer.
 */
@Injectable()
export class NftTransferHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Paginated transfer history for a token, ordered by transferredAt descending.
   */
  async getTransfers(
    tokenId: number,
    query: GetNftTransfersQueryDto,
  ): Promise<PaginatedNftTransfersResponseDto> {
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
    const cursor = Math.max(query.cursor ?? 0, 0);

    const [total, rows] = await Promise.all([
      this.prisma.nftTransfer.count({ where: { tokenId } }),
      this.prisma.nftTransfer.findMany({
        where: { tokenId },
        orderBy: [{ transferredAt: 'desc' }, { eventIndex: 'desc' }],
        skip: cursor,
        take: limit,
      }),
    ]);

    const end = cursor + rows.length;
    const nextCursor = end < total ? end : null;

    return {
      tokenId,
      transfers: rows.map((r) => ({
        id: r.id,
        tokenId: r.tokenId,
        fromAddress: r.fromAddress,
        toAddress: r.toAddress,
        txHash: r.txHash,
        transferredAt: r.transferredAt.toISOString(),
        salePrice: r.salePrice != null ? r.salePrice.toString() : null,
      })),
      nextCursor,
      total,
      limit,
      cursor,
    };
  }
}
