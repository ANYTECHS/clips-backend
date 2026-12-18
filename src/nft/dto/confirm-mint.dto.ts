import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Body for POST /nfts/confirm-mint
 * Called after the frontend submits a signed Soroban mint transaction.
 */
export class ConfirmMintDto {
  @ApiProperty({ description: 'Clip ID that was minted', example: 42 })
  @IsInt()
  @Min(1)
  @Type(() => Number)
  clipId: number;

  @ApiProperty({
    description: 'On-chain mint address / contract token identifier',
    example: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4',
  })
  @IsString()
  @IsNotEmpty()
  mintAddress: string;

  @ApiProperty({
    required: false,
    description:
      'Hash of the submitted Soroban mint transaction (64 hex characters). ' +
      'Stored on the clip for tracking; a hash can only ever be linked to one clip.',
    example: 'a'.repeat(64),
  })
  @IsOptional()
  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, {
    message: 'txHash must be a 64-character hex transaction hash',
  })
  txHash?: string;
}
