import {
  IsInt,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  Min,
  Matches,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** @deprecated Use CreateMintPreparationDto */
export type PrepareMintDto = CreateMintPreparationDto;

export class CreateMintPreparationDto {
  @ApiPropertyOptional({
    description: 'NFT collection slug (lowercase letters, numbers and hyphens). Defaults to viral-clips.',
    example: 'viral-clips',
    pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
  })
  @IsOptional()
  @IsString({ message: 'collectionId must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'collectionId must be a lowercase slug (letters, numbers and hyphens only)',
  })
  collectionId?: string;

  @ApiProperty({
    description: 'Clip ID to prepare for minting',
    example: 42,
    minimum: 1,
  })
  @IsInt({ message: 'clipId must be an integer' })
  @Min(1, { message: 'clipId must be a positive integer (≥ 1)' })
  @Type(() => Number)
  clipId: number;

  @ApiProperty({
    description: 'Stellar wallet address that will sign the mint transaction',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString({ message: 'walletAddress must be a string' })
  @IsNotEmpty({ message: 'walletAddress (Stellar G-address) is required' })
  walletAddress: string;

  @ApiPropertyOptional({
    description: 'Mint this NFT as non-transferable (soulbound)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isSoulbound?: boolean;

  /**
   * Ed25519 signature over the canonical mint-authorization challenge message:
   *   "ClipCash mint authorization for clip <clipId> by <walletAddress>"
   *
   * When provided the backend verifies the signature before building the XDR,
   * ensuring the caller controls the private key for `walletAddress`.
   *
   * Encoding: 128-char lowercase hex or standard/URL-safe base64.
   * Produced by Freighter: stellarSdk.sign(challenge, privateKey)
   *       or Albedo:       albedo.signMessage({ message: challenge })
   */
  @ApiPropertyOptional({
    description:
      'Ed25519 signature (hex or base64) over the challenge message ' +
      '"ClipCash mint authorization for clip <clipId> by <walletAddress>". ' +
      'When supplied the server verifies wallet ownership before building the XDR. ' +
      'Omit during testing; required for production mints.',
    example:
      'a3f2c1d4e5b6a7f8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2' +
      'c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4',
  })
  @IsOptional()
  @IsString({ message: 'walletSignature must be a string' })
  walletSignature?: string;
}

/** Request body for POST /nfts/admin/pause and /nfts/admin/unpause. */
export class PrepareContractPauseDto {
  @ApiProperty({
    description:
      'Stellar wallet address of the contract admin that will sign the pause/unpause transaction',
    example: 'GADMIN6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString({ message: 'adminAddress must be a string' })
  @IsNotEmpty({ message: 'adminAddress (Stellar G-address) is required' })
  adminAddress: string;
}
