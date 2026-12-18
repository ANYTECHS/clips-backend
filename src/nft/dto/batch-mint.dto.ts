import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  IsNestedArray,
  NoDuplicates,
} from '../../common/validators/array-validators';
import { RoyaltyRecipientDto } from './nft-swagger.dto';

export class BatchMintClipItemDto {
  @ApiProperty({
    description: 'Unique clip ID to mint',
    example: '101',
  })
  @IsNotEmpty()
  @IsString()
  clipId!: string;

  @ApiPropertyOptional({
    description: 'Optional pre-uploaded IPFS metadata URI for this clip',
    example: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  @IsOptional()
  @IsString()
  metadataUri?: string;

  @ApiPropertyOptional({
    description: 'Whether the clip NFT is soulbound (non-transferable)',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isSoulbound?: boolean;
}

export class BatchMintDto {
  @ApiProperty({
    description: 'Stellar wallet address of the creator / recipient',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsNotEmpty()
  @IsString()
  creatorWallet!: string;

  @IsNestedArray(BatchMintClipItemDto, {
    min: 1,
    max: 50,
    description: 'Clips to mint in batch. Maximum 50 per call.',
    allowDuplicates: false,
  })
  clips!: BatchMintClipItemDto[];

  @ApiPropertyOptional({
    description: 'Royalty rate in basis points (1 BPS = 0.01%). Range 0 - 10000',
    example: 500,
    default: 1000,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  royaltyBps?: number;

  @ApiPropertyOptional({
    description:
      'Optional additional royalty recipients applied to every clip in the batch. ' +
      'Combined BPS across creator, platform, and additional recipients must not exceed 10000.',
    type: [RoyaltyRecipientDto],
    example: [
      {
        wallet: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
        bps: 200,
        label: 'collaborator',
      },
    ],
  })
  @IsOptional()
  @IsArray({ message: 'recipients must be an array' })
  @ArrayMaxSize(10, { message: 'recipients must not contain more than 10 items' })
  @ValidateNested({ each: true })
  @Type(() => RoyaltyRecipientDto)
  @NoDuplicates({ message: 'recipients must not contain duplicate entries' })
  recipients?: RoyaltyRecipientDto[];
}

export class BatchMintPartialFailureDto {
  @ApiProperty({
    description: 'Clip ID that failed during processing',
    example: '102',
  })
  clipId!: string;

  @ApiProperty({
    description: 'Reason for clip processing failure',
    example: 'Posted clips cannot be minted',
  })
  reason!: string;
}

export class BatchMintResponseDto {
  @ApiProperty({
    description: 'Overall success status of batch operation',
    example: true,
  })
  success!: boolean;

  @ApiProperty({
    description: 'Total number of successfully minted clips',
    example: 2,
  })
  mintedCount!: number;

  @ApiProperty({
    description: 'List of minted token IDs / mint addresses',
    example: ['101', '103'],
    type: [String],
  })
  tokenIds!: string[];

  @ApiPropertyOptional({
    description: 'List of clips that failed during batch execution (partial failure response)',
    type: [BatchMintPartialFailureDto],
    example: [{ clipId: '102', reason: 'Posted clips cannot be minted' }],
  })
  partialFailures?: BatchMintPartialFailureDto[];

  @ApiPropertyOptional({
    description: 'Hash of the single transaction that minted the whole batch',
    example: 'sim_batch_3_1710000000000',
  })
  txHash?: string;

  @ApiPropertyOptional({
    description: 'Total gas consumed by the batch',
    example: 3750000,
  })
  gasUsed?: number;

  @ApiPropertyOptional({
    description: 'Name of the Soroban event emitted for this batch',
    example: 'BatchMint',
  })
  event?: string;

  @ApiPropertyOptional({
    description: 'Royalty recipient shares applied to the minted batch',
    type: [RoyaltyRecipientDto],
  })
  royalties?: RoyaltyRecipientDto[];
}
