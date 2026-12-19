import { ApiProperty } from '@nestjs/swagger';
import { IsUserEmail } from '../validators/decorators';

/**
 * Reusable email field used by registration, login, account updates, and
 * password recovery. Apply `PickType(EmailFieldDto, ['email'])` when a DTO
 * only needs the email, or extend/compose it alongside module-specific
 * fields so the validation rules stay in one place.
 */
export class EmailFieldDto {
  @ApiProperty({
    description: 'User email address (normalized to lowercase, max 254 characters)',
    example: 'john@example.com',
    format: 'email',
    maxLength: 254,
    required: true,
  })
  @IsUserEmail()
  email: string;
}
