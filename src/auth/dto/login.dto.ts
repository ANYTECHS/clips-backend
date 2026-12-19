import {
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsUserEmail } from '../../common/validators/decorators';
import {
  IsLoginPassword,
  PASSWORD_MAX_LENGTH,
} from '../validators/password-policy';

export class LoginDto {
  @ApiProperty({
    description: 'User email address used during registration',
    example: 'john@example.com',
    format: 'email',
    required: true,
  })
  @IsUserEmail()
  email: string;

  @ApiProperty({
    description: 'User account password',
    example: 'SecurePass123!',
    maxLength: PASSWORD_MAX_LENGTH,
    required: true,
  })
  @IsLoginPassword()
  password: string;

  @ApiPropertyOptional({
    description: 'Optional 6-digit TOTP code if Multi-Factor Authentication is enabled',
    example: '123456',
    minLength: 6,
    maxLength: 6,
  })
  @IsOptional()
  @IsString({ message: 'TOTP code must be a string' })
  @Length(6, 6, { message: 'TOTP code must be 6 digits' })
  totpCode?: string;
}
