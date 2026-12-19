import { IsNotEmpty } from 'class-validator';
import { PickType } from '@nestjs/swagger';
import { EmailFieldDto } from '../../common/dtos/field.dto';

/**
 * Magic-link request: reuses the shared email field via PickType so
 * validation rules stay in one place.
 */
export class MagicLinkRequestDto extends PickType(EmailFieldDto, [
  'email',
] as const) {
  @IsNotEmpty({ message: 'Email is required' })
  email: string;
}
