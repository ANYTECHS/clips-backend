import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { EmailFieldDto } from './field.dto';
import { ForgotPasswordDto } from '../../auth/dto/forgot-password.dto';
import {
  CreateUserPlatformDto,
  UpdateUserPlatformDto,
} from '../../user-platform/dto/user-platform-request.dto';

async function errorsFor<T extends object>(
  Cls: new () => T,
  plain: Record<string, unknown>,
) {
  return validate(plainToInstance(Cls as any, plain) as object);
}

describe('EmailFieldDto', () => {
  it('accepts a well-formed email', async () => {
    const errors = await errorsFor(EmailFieldDto, { email: 'user@example.com' });
    expect(errors).toHaveLength(0);
  });

  it('rejects a malformed email', async () => {
    const errors = await errorsFor(EmailFieldDto, { email: 'not-an-email' });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects an email exceeding 254 characters', async () => {
    const errors = await errorsFor(EmailFieldDto, {
      email: `${'a'.repeat(250)}@example.com`,
    });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('normalizes the email value to lowercase', async () => {
    const dto = plainToInstance(EmailFieldDto, {
      email: '  John.Doe@Example.COM  ',
    });
    expect(dto.email).toBe('john.doe@example.com');
  });
});

describe('PickType composition (ForgotPasswordDto)', () => {
  it('inherits the shared email validation rules', async () => {
    const valid = await errorsFor(ForgotPasswordDto, { email: 'user@example.com' });
    expect(valid).toHaveLength(0);

    const invalid = await errorsFor(ForgotPasswordDto, { email: 'nope' });
    expect(invalid.length).toBeGreaterThan(0);
  });
});

describe('OmitType + PartialType composition (UpdateUserPlatformDto)', () => {
  it('makes every field optional', async () => {
    const errors = await errorsFor(UpdateUserPlatformDto, {});
    expect(errors).toHaveLength(0);
  });

  it('omits stellarAddress (set at creation time only)', () => {
    const dto = plainToInstance(UpdateUserPlatformDto, {
      platform: 'youtube',
      stellarAddress: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
    });
    expect(dto).not.toHaveProperty('stellarAddress');
  });

  it('keeps module-specific validation on retained fields', async () => {
    const errors = await errorsFor(UpdateUserPlatformDto, {
      platform: 'not-a-real-platform',
    });
    expect(errors.length).toBeGreaterThan(0);
  });
});
