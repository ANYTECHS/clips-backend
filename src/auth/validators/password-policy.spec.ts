import { validate } from 'class-validator';
import {
  IsValidPassword,
  IsLoginPassword,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_PATTERN,
} from './password-policy';

class FullPolicyDto {
  @IsValidPassword()
  password: string;
}

class LoginPolicyDto {
  @IsLoginPassword()
  password: string;
}

async function errorsFor(Dto: new () => { password: string }, value: string) {
  const dto = new Dto();
  dto.password = value;
  return validate(dto);
}

describe('password-policy', () => {
  it('defines shared bounds used by every auth endpoint', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });

  it('requires a combination of character types', () => {
    expect(PASSWORD_PATTERN.test('Str0ngP@ssw0rd!')).toBe(true);
    expect(PASSWORD_PATTERN.test('alllowercase1!')).toBe(false);
    expect(PASSWORD_PATTERN.test('ALLUPPERCASE1!')).toBe(false);
    expect(PASSWORD_PATTERN.test('NoDigitsHere!!')).toBe(false);
    expect(PASSWORD_PATTERN.test('NoSpecial1Chars')).toBe(false);
  });

  describe('IsValidPassword (registration and password changes)', () => {
    it('accepts a strong password', async () => {
      const errors = await errorsFor(FullPolicyDto, 'Str0ngP@ssw0rd!2026');
      expect(errors).toHaveLength(0);
    });

    it('rejects an empty password', async () => {
      const errors = await errorsFor(FullPolicyDto, '');
      expect(errors.length).toBeGreaterThan(0);
    });

    it('rejects a password that is too short', async () => {
      const errors = await errorsFor(FullPolicyDto, 'Sh0rt!');
      expect(errors.length).toBeGreaterThan(0);
    });

    it('rejects an excessively long password', async () => {
      const errors = await errorsFor(FullPolicyDto, `Aa1!${'x'.repeat(PASSWORD_MAX_LENGTH)}`);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('never echoes the submitted password in error messages', async () => {
      const secret = 'Sup3rSecret!Value';
      const errors = await errorsFor(FullPolicyDto, secret);
      const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
      for (const message of messages) {
        expect(message).not.toContain(secret);
      }
    });
  });

  describe('IsLoginPassword (login)', () => {
    it('accepts a non-empty password within bounds', async () => {
      const errors = await errorsFor(LoginPolicyDto, 'whatever-the-user-has');
      expect(errors).toHaveLength(0);
    });

    it('rejects an empty password', async () => {
      const errors = await errorsFor(LoginPolicyDto, '');
      expect(errors.length).toBeGreaterThan(0);
    });

    it('rejects an excessively long password', async () => {
      const errors = await errorsFor(LoginPolicyDto, 'x'.repeat(PASSWORD_MAX_LENGTH + 1));
      expect(errors.length).toBeGreaterThan(0);
    });

    it('never echoes the submitted password in error messages', async () => {
      const secret = 'Sup3rSecret!Value';
      const errors = await errorsFor(LoginPolicyDto, secret.repeat(20));
      const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
      for (const message of messages) {
        expect(message).not.toContain(secret);
      }
    });
  });
});
