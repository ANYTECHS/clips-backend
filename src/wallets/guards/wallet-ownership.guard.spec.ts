import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WalletOwnershipGuard } from './wallet-ownership.guard';

jest.mock('../../prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

const mockPrisma = { wallet: { findUnique: jest.fn() } };

const ctx = (params: Record<string, string>, user?: { userId: number }) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ params, user }) }),
  }) as any;

describe('WalletOwnershipGuard', () => {
  let guard: WalletOwnershipGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new WalletOwnershipGuard(mockPrisma as any);
  });

  it('denies requests without an authenticated user', async () => {
    await expect(guard.canActivate(ctx({ id: '1' }))).resolves.toBe(false);
  });

  it.each(['abc', '0', '-1', '1.5', '1abc'])(
    'rejects malformed wallet id "%s" without querying the database',
    async (id) => {
      await expect(
        guard.canActivate(ctx({ id }, { userId: 42 })),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.wallet.findUnique).not.toHaveBeenCalled();
    },
  );

  it('throws NotFoundException when wallet belongs to another user', async () => {
    mockPrisma.wallet.findUnique.mockResolvedValue({ id: 1, userId: 99 });
    await expect(
      guard.canActivate(ctx({ id: '1' }, { userId: 42 })),
    ).rejects.toThrow(NotFoundException);
  });

  it('throws NotFoundException when wallet does not exist', async () => {
    mockPrisma.wallet.findUnique.mockResolvedValue(null);
    await expect(
      guard.canActivate(ctx({ id: '7' }, { userId: 42 })),
    ).rejects.toThrow(NotFoundException);
  });

  it('allows the wallet owner', async () => {
    mockPrisma.wallet.findUnique.mockResolvedValue({ id: 1, userId: 42 });
    await expect(
      guard.canActivate(ctx({ id: '1' }, { userId: 42 })),
    ).resolves.toBe(true);
    expect(mockPrisma.wallet.findUnique).toHaveBeenCalledWith({
      where: { id: 1 },
    });
  });
});
