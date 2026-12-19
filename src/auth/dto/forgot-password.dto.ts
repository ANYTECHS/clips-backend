import { IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { IsUserEmail } from '../../common/validators/decorators';

export class ForgotPasswordDto {
  @ApiProperty({
    description: 'Registered user email address for password reset',
    example: 'user@example.com',
    format: 'email',
    required: true,
  })
  @IsUserEmail()
  @IsNotEmpty({ message: 'Email is required' })
  email: string;
}
