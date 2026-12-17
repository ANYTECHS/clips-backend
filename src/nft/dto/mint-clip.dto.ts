import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUrl,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsValidRoyaltyBps,
  CLIP_ROYALTY_BPS_MAX,
} from '../../common/validators/decorators';

/** @deprecated Use CreateMintDto */
export type MintClipDto = CreateMintDto;

export class CreateMintDto {
  @ApiPropertyOptional({
    description: 'Slug of the NFT collection. Defaults to viral-clips.',
    example: 'viral-clips',
  })
  @IsOptional()
  @IsString()
  collectionId?: string;

  @ApiProperty({
    description: 'ID of the clip being minted',
    example: '42',
  })
  @IsString()
  @IsNotEmpty()
  clipId: string;

  @ApiProperty({
    description:
      "Creator's wallet address — receives the creator royalty share",
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString()
  @IsNotEmpty()
  creatorWallet: string;

  @ApiPropertyOptional({
    description: 'Optional on-chain metadata URI (IPFS / Arweave)',
    example: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  @IsOptional()
  @IsUrl()
  metadataUri?: string;

  @ApiPropertyOptional({
    description:
      'NFT royalty in Basis Points (BPS). 0–1500 (0–15%). Defaults to 1000 (10%).',
    example: 1000,
    minimum: 0,
    maximum: 1500,
  })
  @IsOptional()
  @Type(() => Number)
  @IsValidRoyaltyBps({ max: CLIP_ROYALTY_BPS_MAX })
  royaltyBps?: number;

  @ApiPropertyOptional({
    description:
      'Platform royalty share in basis points (BPS). Defaults to platform configured value.',
    example: 100,
    minimum: 0,
    maximum: 10000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsValidRoyaltyBps()
  platformRoyaltyBps?: number;

  @ApiPropertyOptional({
    description: 'Optional additional royalty recipients.',
  })
  @IsOptional()
  recipients?: Array<{ wallet: string; bps: number; label: string }>;

  @ApiPropertyOptional({
    description: 'Mint this NFT as non-transferable (soulbound)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isSoulbound?: boolean;
}
