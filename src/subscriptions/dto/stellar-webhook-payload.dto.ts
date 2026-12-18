import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

/**
 * Describes the expected JSON payload for the Stellar payment webhook.
 *
 * The webhook listener accepts `transaction_hash` (or `hash` as a fallback)
 * to identify the on-chain transaction, then fetches the full transaction
 * from Horizon for processing.
 */
export class StellarWebhookPayloadDto {
  @ApiProperty({
    description: 'Stellar transaction hash (primary identifier)',
    example: 'b9d0b229...a1c3',
  })
  @IsOptional()
  @IsString()
  transaction_hash: string;

  @ApiPropertyOptional({
    description:
      'Fallback transaction hash field (used when transaction_hash is absent)',
    example: 'b9d0b229...a1c3',
  })
  @IsOptional()
  @IsString()
  hash?: string;

  @ApiPropertyOptional({
    description: 'Payment amount in the asset unit',
    example: '15.0000000',
  })
  @IsOptional()
  @IsString()
  amount?: string;

  @ApiPropertyOptional({
    description:
      'Asset type (native for XLM, or credit_alphanum4/credit_alphanum12)',
    example: 'native',
    enum: ['native', 'credit_alphanum4', 'credit_alphanum12'],
  })
  @IsOptional()
  @IsString()
  asset_type?: string;

  @ApiPropertyOptional({
    description: 'Asset code for non-native assets',
    example: 'USDC',
  })
  @IsOptional()
  @IsString()
  asset_code?: string;

  @ApiPropertyOptional({
    description: 'Stellar asset issuer public key for non-native assets',
    example: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  })
  @IsOptional()
  @IsString()
  asset_issuer?: string;

  @ApiPropertyOptional({
    description: 'Stellar address of the payment sender',
    example: 'GABC...XYZ',
  })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({
    description: 'Stellar destination address receiving the payment',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Alias for Stellar destination address',
    example: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsOptional()
  @IsString()
  destination?: string;

  @ApiPropertyOptional({
    description: 'Transaction memo text (used for subscription matching)',
    example: 'CLIPS-42-m1abc-x9z2y',
  })
  @IsOptional()
  @IsString()
  memo?: string;
}

export class StellarWebhookResponseDto {
  @ApiProperty({
    description: 'Whether the webhook was accepted',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: 'Status message indicating processing or idempotent duplicate',
    example: 'Webhook processed successfully',
  })
  message: string;
}
