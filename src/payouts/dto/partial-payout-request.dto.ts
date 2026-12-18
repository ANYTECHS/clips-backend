import { IsNumber, IsPositive, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PartialPayoutRequestDto {
  @ApiProperty({
    description: 'Amount to withdraw in USD',
    example: 200,
    type: 'number',
    minimum: 0.01,
  })
  @Type(() => Number)
  @IsNumber({}, { message: 'amount must be a valid number' })
  @IsPositive({ message: 'amount must be a positive number' })
  @Min(0.01, { message: 'Minimum payout amount is $0.01' })
  amount: number;

  @ApiPropertyOptional({
    description: 'Payout method ID for bank transfer',
    example: 1,
    type: 'number',
  })
  @IsOptional()
  @IsNumber({}, { message: 'payoutMethodId must be a number' })
  payoutMethodId?: number;

  @ApiPropertyOptional({
    description: 'Wallet ID for Stellar payout',
    example: 1,
    type: 'number',
  })
  @IsOptional()
  @IsNumber({}, { message: 'walletId must be a number' })
  walletId?: number;

  @ApiPropertyOptional({
    description: 'Optional reason for the payout request',
    example: 'Monthly withdrawal',
    type: 'string',
  })
  @IsOptional()
  @IsString({ message: 'reason must be a string' })
  @MaxLength(500, { message: 'reason must not exceed 500 characters' })
  reason?: string;
}
