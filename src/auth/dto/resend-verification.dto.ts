import { IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { IsUserEmail } from '../../common/validators/decorators';

export class ResendVerificationDto {
  @ApiProperty({
    description: 'Registered user email address',
    example: 'john@example.com',
  })
  @IsUserEmail()
  @IsNotEmpty()
  email: string;
}
