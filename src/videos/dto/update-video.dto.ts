import { IsString, IsOptional, IsInt, IsArray } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsValidPlatforms } from '../../common/validators/decorators';
import { TrimString } from '../../common/decorators/trim-string.decorator';
import type { SupportedPlatform } from '../../common/validators/is-valid-platform.validator';

export class UpdateVideoDto {
  @ApiPropertyOptional({
    description: 'Video title',
    example: 'Updated title',
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'title must be a string' })
  title?: string;

  @ApiPropertyOptional({
    description: 'Video description',
    example: 'Updated description',
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'description must be a string' })
  description?: string;

  @ApiPropertyOptional({
    description: 'Source type',
    example: 'upload',
    enum: ['upload', 'url', 'stream'],
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'sourceType must be a string' })
  sourceType?: string;

  @ApiPropertyOptional({
    description: 'Source URL',
    example: 'https://cdn.example.com/videos/abc.mp4',
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'sourceUrl must be a string' })
  sourceUrl?: string;

  @ApiPropertyOptional({
    description: 'Thumbnail URL',
    example: 'https://cdn.example.com/thumbs/abc.jpg',
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'thumbnail must be a string' })
  thumbnail?: string;

  @ApiPropertyOptional({
    description: 'Duration in seconds',
    example: 90,
  })
  @IsOptional()
  @IsInt({ message: 'duration must be an integer number of seconds' })
  duration?: number;

  @ApiPropertyOptional({
    description: 'Processing status',
    example: 'ready',
    enum: ['pending', 'processing', 'ready', 'failed'],
  })
  @IsOptional()
  @TrimString()
  @IsString({ message: 'status must be a string' })
  status?: string;

  @ApiPropertyOptional({
    description: 'Target social platforms',
    example: ['youtube', 'tiktok'],
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'targetPlatforms must be an array' })
  @IsValidPlatforms({
    message:
      'targetPlatforms contains unsupported values. Must be an array of supported platforms.',
  })
  @Transform(({ value }) => {
    if (!Array.isArray(value)) return value;
    const normalized = value.map((p: string) =>
      typeof p === 'string' ? p.toLowerCase() : p,
    );
    return [...new Set(normalized)];
  })
  targetPlatforms?: SupportedPlatform[];
}
