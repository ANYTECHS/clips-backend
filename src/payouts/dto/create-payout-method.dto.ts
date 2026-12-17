import { IsString, IsOptional, IsBoolean, IsIn, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsSupportedCurrency,
  CURRENCY_API_PROPERTY_OPTIONAL,
} from '../../common/validators/decorators';

const PAYOUT_METHOD_TYPES = ['bank_account', 'wire_transfer', 'ach'] as const;

export class CreatePayoutMethodDto {
  @ApiProperty({
    description: 'Type of payout method',
    enum: PAYOUT_METHOD_TYPES,
    example: 'bank_account',
  })
  @IsString({ message: 'type must be a string' })
  @IsIn(PAYOUT_METHOD_TYPES, {
    message: `type must be one of: ${PAYOUT_METHOD_TYPES.join(', ')}`,
  })
  type: string;

  @ApiPropertyOptional({
    description: 'Bank account number (stored encrypted)',
    example: '1234567890',
  })
  @IsOptional()
  @IsString({ message: 'accountNumber must be a string' })
  @MaxLength(50, { message: 'accountNumber must not exceed 50 characters' })
  accountNumber?: string;

  @ApiPropertyOptional({
    description: 'Bank routing number (stored encrypted)',
    example: '021000021',
  })
  @IsOptional()
  @IsString({ message: 'routingNumber must be a string' })
  @MaxLength(20, { message: 'routingNumber must not exceed 20 characters' })
  routingNumber?: string;

  @ApiPropertyOptional({
    description: 'SWIFT/BIC code for international transfers (stored encrypted)',
    example: 'CHASUS33',
  })
  @IsOptional()
  @IsString({ message: 'swiftCode must be a string' })
  @MaxLength(11, { message: 'swiftCode must not exceed 11 characters' })
  swiftCode?: string;

  @ApiPropertyOptional({
    description: 'IBAN for international transfers (stored encrypted)',
    example: 'GB29NWBK60161331926819',
  })
  @IsOptional()
  @IsString({ message: 'iban must be a string' })
  @MaxLength(34, { message: 'iban must not exceed 34 characters' })
  iban?: string;

  @ApiPropertyOptional({
    description: 'Name of the bank',
    example: 'Chase Bank',
  })
  @IsOptional()
  @IsString({ message: 'bankName must be a string' })
  @MaxLength(100, { message: 'bankName must not exceed 100 characters' })
  bankName?: string;

  @ApiPropertyOptional({
    description: 'Full legal name of the account holder',
    example: 'John Doe',
  })
  @IsOptional()
  @IsString({ message: 'accountHolderName must be a string' })
  @MaxLength(100, { message: 'accountHolderName must not exceed 100 characters' })
  accountHolderName?: string;

  @ApiPropertyOptional({
    description: 'Country code (ISO 3166-1 alpha-2)',
    example: 'US',
  })
  @IsOptional()
  @IsString({ message: 'country must be a string' })
  @MaxLength(2, { message: 'country must be a 2-letter ISO country code' })
  country?: string;

  @ApiPropertyOptional({
    ...CURRENCY_API_PROPERTY_OPTIONAL,
    description: 'ISO 4217 currency code. Supported: USD, EUR, GBP, XLM, USDC. Defaults to USD.',
    default: 'USD',
  })
  @IsOptional()
  @IsString({ message: 'currency must be a string' })
  @IsSupportedCurrency()
  currency?: string;

  @ApiPropertyOptional({
    description: 'Set this method as the default payout destination',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'isDefault must be true or false' })
  isDefault?: boolean;
}
