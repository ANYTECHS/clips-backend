import { IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { IsUserEmail } from '../../common/validators/decorators';

export class MagicLinkRequestDto {
  @ApiProperty({
    description: 'Registered user email address to receive passwordless login magic link',
    example: 'creator@example.com',
    format: 'email',
    required: true,
  })
  @IsUserEmail()
  @IsNotEmpty({ message: 'Email is required' })
  email: string;
}
