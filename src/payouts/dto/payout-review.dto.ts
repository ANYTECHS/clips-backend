import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class ApprovePayoutDto {
  @ApiPropertyOptional({
    description: 'Optional note from the admin',
    example: 'Verified earnings, approved for processing',
  })
  @IsOptional()
  @IsString({ message: 'note must be a string' })
  note?: string;
}

export class RejectPayoutDto {
  @ApiProperty({
    description: 'Required reason for rejecting the payout',
    example: 'Insufficient documentation',
  })
  @IsString({ message: 'reason must be a string' })
  @MinLength(1, { message: 'Rejection reason is required' })
  reason: string;
}
