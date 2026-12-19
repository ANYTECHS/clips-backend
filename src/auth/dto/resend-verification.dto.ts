import { IsNotEmpty } from 'class-validator';
import { PickType } from '@nestjs/swagger';
import { EmailFieldDto } from '../../common/dtos/field.dto';

/**
 * Resend-verification request: reuses the shared email field via PickType so
 * validation rules stay in one place.
 */
export class ResendVerificationDto extends PickType(EmailFieldDto, [
  'email',
] as const) {
  @IsNotEmpty()
  email: string;
}
