import { Prisma } from '@prisma/client';
import { RoyaltyClaimHistoryService } from './royalty-claim-history.service';

describe('RoyaltyClaimHistoryService', () => {
  const prisma = {
    royaltyClaim: {
      create: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
    },
  };

  let service: RoyaltyClaimHistoryService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new RoyaltyClaimHistoryService(prisma as any);
  });

  it('ignores duplicate claim transactions', async () => {
    prisma.royaltyClaim.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.recordClaim({
        tokenId: 42,
        recipient: 'GRECIPIENT',
        amount: '50000',
        assetContractId: 'CASSET',
        txHash: 'tx-claim',
        claimedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    ).resolves.toBe(false);
  });
});
