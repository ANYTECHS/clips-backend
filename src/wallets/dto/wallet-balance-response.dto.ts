import { ApiProperty } from '@nestjs/swagger';

export class WalletBalanceResponseDto {
  @ApiProperty({
    description: 'Available native XLM balance returned by Stellar Horizon',
    example: 5.2,
  })
  balance: number;

  @ApiProperty({
    description:
      'True when balance is below the 2 XLM minimum threshold recommended for NFT minting fees',
    example: false,
  })
  warning: boolean;
}
