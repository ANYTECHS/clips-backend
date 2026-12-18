import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Matches, Max, Min } from 'class-validator';
import { IsStellarAddress } from '../../common/validators/decorators';

export class VerifyNftOwnershipDto {
  @ApiProperty({
    description: 'NFT mint address / numeric token ID',
    example: '42',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[1-9]\d*$/, {
    message: 'mintAddress must be a positive integer token ID',
  })
  mintAddress: string;

  @ApiProperty({
    description: 'Stellar wallet address to verify as owner',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString()
  @IsNotEmpty()
  @IsStellarAddress()
  walletAddress: string;
}

export class NftOwnershipResultDto {
  @ApiProperty({
    description: 'Whether the wallet owns the NFT',
    example: true,
  })
  owner: boolean;

  @ApiProperty({
    description: 'Human-readable result message',
    example: 'Wallet owns NFT',
  })
  message: string;

  @ApiPropertyOptional({
    description: 'Whether the wallet owns the NFT (backward-compatible field)',
    example: true,
  })
  valid?: boolean;

  @ApiPropertyOptional({
    description: 'Error message when valid is false',
    example: 'NFT is not owned by the specified wallet',
  })
  error?: string;
}

export class NftOwnerResponseDto {
  @ApiProperty({
    description:
      'The Stellar wallet address of the owner, or null if not minted',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
    nullable: true,
  })
  owner: string | null;

  @ApiProperty({
    description:
      'ClipCash database Clip ID stored on-chain inside `TokenData.clip_id`, ' +
      'linking this NFT back to its original clip. Null when the token does not exist.',
    example: 42,
    nullable: true,
  })
  clipId: number | null;
}

export class WalletNftsResponseDto {
  @ApiProperty({
    description: 'The Stellar wallet address',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  address: string;

  @ApiProperty({
    description: 'Array of numeric token IDs owned by the wallet',
    type: [Number],
    example: [42, 51],
  })
  tokenIds: number[];

  @ApiProperty({
    description: 'Total number of NFTs owned by the wallet',
    example: 2,
  })
  balance: number;

  @ApiPropertyOptional({
    description:
      'Cursor (offset) for the next page. Null when no more pages exist.',
    example: 20,
    nullable: true,
  })
  nextCursor?: number | null;

  @ApiPropertyOptional({
    description: 'Total number of tokens across all pages',
    example: 45,
  })
  total?: number;

  @ApiPropertyOptional({
    description: 'Requested page size',
    example: 20,
  })
  limit?: number;

  @ApiPropertyOptional({
    description: 'Current offset (cursor) used for this page',
    example: 0,
  })
  cursor?: number;
}

export class NftRoyaltyResponseDto {
  @ApiProperty({ example: 1000, description: 'Royalty in basis points' })
  royaltyBps: number;

  @ApiProperty({
    description: 'Masked Stellar wallet address of the royalty recipient',
    example: 'GABF...KJ93XD',
  })
  recipient: string;
}

export class RoyaltyRecipientDto {
  @ApiProperty({
    description: 'Stellar wallet address of the royalty recipient',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString({ message: 'wallet must be a string' })
  @IsNotEmpty({ message: 'wallet is required' })
  @IsStellarAddress()
  wallet: string;

  @ApiProperty({
    description:
      'Royalty share in basis points (100 = 1%). Valid range: 0–10000.',
    example: 250,
    minimum: 0,
    maximum: 10000,
  })
  @Type(() => Number)
  @IsInt({ message: 'bps must be an integer' })
  @Min(0, { message: 'bps must be at least 0' })
  @Max(10000, { message: 'bps must not exceed 10000 (100%)' })
  bps: number;

  @ApiProperty({
    description:
      'Human-readable label identifying this recipient (e.g. "creator", "platform", "collaborator", "charity")',
    example: 'collaborator',
  })
  @IsString({ message: 'label must be a string' })
  @IsNotEmpty({ message: 'label is required' })
  label: string;
}

export class NftMintResponseDto {
  @ApiProperty({
    example: 'viral-clips',
    description: 'NFT collection containing this token',
  })
  collectionId: string;

  @ApiProperty({ example: '42', description: 'Clip ID that was minted' })
  clipId: string;

  @ApiProperty({
    description: 'Creator wallet address (may be masked in API responses)',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  creatorWallet: string;

  @ApiProperty({
    description: 'On-chain metadata URI',
    example: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  metadataUri: string;

  @ApiProperty({
    description: 'Creator royalty in basis points',
    example: 1000,
  })
  royaltyBps: number;

  @ApiProperty({
    description:
      'Array of royalty recipients with wallet, bps, and label. ' +
      'The combined total of all recipient bps must not exceed 10000 (100%).',
    type: [RoyaltyRecipientDto],
    example: [
      {
        wallet: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
        bps: 800,
        label: 'creator',
      },
      {
        wallet: 'GC7OHFPWPSWXL4HMN6TXAG54MTZSMJIASWHO6KVRQNHNCXEAHWDSGGC3',
        bps: 100,
        label: 'platform',
      },
      {
        wallet: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
        bps: 200,
        label: 'collaborator',
      },
    ],
  })
  royalties: RoyaltyRecipientDto[];

  @ApiProperty({ example: 'minted' })
  status: string;
}

export class NftPrepareMintResponseDto {
  @ApiProperty({
    description: 'Whether this token is non-transferable (soulbound)',
    example: false,
  })
  isSoulbound: boolean;

  @ApiProperty({
    description: 'NFT collection slug associated with this token',
    example: 'viral-clips',
  })
  collectionId: string;

  @ApiProperty({
    description:
      'Unsigned Soroban transaction XDR for the client wallet to sign',
    example:
      'AAAAAgAAAABjc+6XXsdHPixc8hbEdqMxK3+GpP9M7FLQ8kG2fH3+AAAAAGQAAAAAAAAAAQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABjc+6XXsdHPixc8hbEdqMxK3+GpP9M7FLQ8kG2fH3+',
  })
  xdr: string;

  @ApiProperty({
    description:
      'ClipCash database Clip ID — stored on-chain inside `TokenData.clip_id` ' +
      'so every NFT carries a verifiable link back to the backend record. ' +
      'Query the on-chain value at any time via the `get_clip_id(token_id)` ' +
      'contract view function (Issue #674).',
    example: 42,
  })
  clipId: number;

  @ApiProperty({
    description: 'On-chain token ID (equals clip ID)',
    example: 42,
  })
  tokenId: number;

  @ApiProperty({
    description: 'IPFS metadata URI embedded in the mint call',
    example: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  metadataUri: string;

  @ApiProperty({
    description: 'Creator royalty in basis points applied to the mint',
    example: 1000,
    minimum: 0,
    maximum: 1500,
  })
  royaltyBps: number;

  @ApiPropertyOptional({
    description:
      'Royalty recipients encoded into the Soroban mint transaction (creator, platform, and any additional recipients)',
    type: [RoyaltyRecipientDto],
    example: [
      {
        wallet: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
        bps: 800,
        label: 'creator',
      },
      {
        wallet: 'GC7OHFPWPSWXL4HMN6TXAG54MTZSMJIASWHO6KVRQNHNCXEAHWDSGGC3',
        bps: 100,
        label: 'platform',
      },
      {
        wallet: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
        bps: 200,
        label: 'collaborator',
      },
    ],
  })
  royalties?: RoyaltyRecipientDto[];

  @ApiProperty({
    description: 'Stellar wallet that will receive the NFT',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  to: string;

  @ApiProperty({
    description: 'Soroban NFT contract ID',
    example: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4',
  })
  contractId: string;

  @ApiProperty({
    description: 'Stellar network the XDR was built for',
    example: 'testnet',
  })
  network: string;
}

/** 409 body when the clip is already minting or minted. */
export class NftMintConflictDto {
  @ApiProperty({ example: 409 })
  statusCode: number;

  @ApiProperty({
    example: 'Clip is already being minted or has been minted',
  })
  message: string;

  @ApiProperty({ example: 'Conflict' })
  error: string;
}

/** 404 body when the clip cannot be found for mint preparation. */
export class NftMintNotFoundDto {
  @ApiProperty({ example: 404 })
  statusCode: number;

  @ApiProperty({ example: 'Clip with ID 42 not found' })
  message: string;

  @ApiProperty({ example: 'Not Found' })
  error: string;
}

/** 400 body for invalid prepare-mint payloads or non-conflict mint rejections. */
export class NftPrepareMintBadRequestDto {
  @ApiProperty({ example: 400 })
  statusCode: number;

  @ApiProperty({
    example: 'Invalid wallet address: Invalid Stellar address checksum',
  })
  message: string;

  @ApiProperty({ example: 'Bad Request' })
  error: string;
}

/**
 * Response after uploading clip NFT metadata to IPFS (before minting).
 * Swagger documents metadataUri, IPFS CID, and a full example response.
 */
export class NftUploadMetadataResponseDto {
  @ApiProperty({
    description: 'Clip ID whose metadata was uploaded',
    example: 42,
  })
  clipId: number;

  @ApiProperty({
    description: 'IPFS content identifier (CID) for the pinned metadata JSON',
    example: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  cid: string;

  @ApiProperty({
    description: 'IPFS metadata URI persisted on the clip (ipfs://<cid>)',
    example: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  })
  metadataUri: string;
}

export class NftMetadataAttributeDto {
  @ApiProperty({ example: 'Virality Score' })
  trait_type: string;

  @ApiProperty({
    example: 87,
    description: 'String or numeric attribute value',
  })
  value: string | number;
}

export class NftRoyaltyInfoDto {
  @ApiProperty({ example: 1000, description: 'Royalty in basis points' })
  bps: number;

  @ApiProperty({ example: 10, description: 'Royalty as a percentage' })
  percent: number;

  @ApiPropertyOptional({
    description: 'Masked Stellar wallet address of the royalty recipient',
    example: 'GABF...KJ93XD',
  })
  recipient?: string;
}

export class NftMetadataResponseDto {
  @ApiProperty({ example: 'Game-winning goal' })
  name: string;

  @ApiProperty({ example: 'ClipCash generated clip 42' })
  description: string;

  @ApiProperty({ example: 'https://cdn.example.com/thumbs/42.jpg' })
  image: string;

  @ApiProperty({
    example: 'https://cdn.example.com/thumbs/42.jpg',
    description: 'Thumbnail image URI for the clip',
  })
  thumbnail: string;

  @ApiProperty({ example: 'https://cdn.example.com/clips/42.mp4' })
  animation_url: string;

  @ApiProperty({
    type: [NftMetadataAttributeDto],
    description: 'OpenSea-compatible trait list for the clip',
    example: [
      { trait_type: 'Clip Duration', value: 34 },
      { trait_type: 'Virality Score', value: 87 },
      { trait_type: 'Creation Date', value: '2026-07-20T09:30:00.000Z' },
      { trait_type: 'Posted Platforms', value: 'tiktok, youtube' },
      { trait_type: 'Royalty BPS', value: 1000 },
      { trait_type: 'Royalty Percent', value: 10 },
    ],
  })
  attributes: NftMetadataAttributeDto[];

  @ApiProperty({
    example: 1000,
    description: 'Creator royalty in basis points',
  })
  seller_fee_basis_points: number;

  @ApiPropertyOptional({
    description: 'Masked Stellar wallet address receiving the fee',
    example: 'GABF...KJ93XD',
  })
  fee_recipient?: string;

  @ApiProperty({
    type: NftRoyaltyInfoDto,
    description: 'Explicit royalty block for marketplaces / mint clients',
    example: {
      bps: 1000,
      percent: 10,
      recipient: 'GABC...X92K',
    },
  })
  royalty: NftRoyaltyInfoDto;

  @ApiProperty({ example: 34, description: 'Clip duration in seconds' })
  duration: number;

  @ApiProperty({ example: 87, description: 'Clip virality score' })
  viralityScore: number;

  @ApiPropertyOptional({
    example: 34,
    description: 'Original clip duration in seconds',
  })
  originalDuration?: number;

  @ApiProperty({
    example: '2026-07-20T09:30:00.000Z',
    description: 'Creation timestamp',
  })
  createdAt: string;

  @ApiProperty({
    example: ['tiktok', 'youtube'],
    description: 'Platforms the clip targets',
    type: [String],
  })
  platforms: string[];
}
