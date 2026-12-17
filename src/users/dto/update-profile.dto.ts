import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Partial profile update. Every field is optional; omitted fields are left
 * untouched. Unknown fields are rejected by the global ValidationPipe
 * (whitelist + forbidNonWhitelisted).
 */
export class UpdateProfileDto {
  @ApiPropertyOptional({
    description: 'Unique username (3–30 chars: letters, numbers, underscore, dot)',
    example: 'john_doe',
    minLength: 3,
    maxLength: 30,
    pattern: '^[a-zA-Z0-9_.]+$',
  })
  @IsOptional()
  @IsString({ message: 'username must be a string' })
  @MinLength(3, { message: 'username must be at least 3 characters long' })
  @MaxLength(30, { message: 'username must not exceed 30 characters' })
  @Matches(/^[a-zA-Z0-9_.]+$/, {
    message: 'username may only contain letters, numbers, underscores and dots',
  })
  username?: string;

  @ApiPropertyOptional({
    description: 'Display name (1–50 characters)',
    example: 'John Doe',
    minLength: 1,
    maxLength: 50,
  })
  @IsOptional()
  @IsString({ message: 'displayName must be a string' })
  @MinLength(1, { message: 'displayName must not be empty' })
  @MaxLength(50, { message: 'displayName must not exceed 50 characters' })
  displayName?: string;

  @ApiPropertyOptional({
    description: 'Profile bio (max 500 characters)',
    example: 'Clip creator and streamer',
    maxLength: 500,
  })
  @IsOptional()
  @IsString({ message: 'bio must be a string' })
  @MaxLength(500, { message: 'bio must not exceed 500 characters' })
  bio?: string;

  @ApiPropertyOptional({
    description: 'Profile image URL (must be https)',
    example: 'https://cdn.example.com/avatar.png',
    maxLength: 2048,
  })
  @IsOptional()
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'picture must be a valid https URL' },
  )
  @MaxLength(2048, { message: 'picture URL must not exceed 2048 characters' })
  picture?: string;
}
