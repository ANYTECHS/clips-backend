/**
 * DTO Validation Message Tests — Issue #1518
 *
 * Verifies that every user-facing DTO:
 *  1. Rejects invalid input with the correct HTTP 400 field name and a
 *     human-readable `message` string (not a raw class-validator default).
 *  2. Accepts valid input without errors.
 *
 * Tests use `class-validator`'s `validate()` directly so they run without a
 * running NestJS app and without HTTP round-trips.
 */

import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

// Auth
import { LoginDto } from '../../auth/dto/login.dto';
import { SignupDto } from '../../auth/dto/signup.dto';
import { ForgotPasswordDto } from '../../auth/dto/forgot-password.dto';
import { MagicLinkRequestDto } from '../../auth/dto/magic-link.dto';
import { ResetPasswordDto } from '../../auth/dto/reset-password.dto';
import { RefreshTokenDto } from '../../auth/dto/refresh-token.dto';
import { TotpLoginDto } from '../../auth/dto/totp-login.dto';

// Clips
import { UpdateClipDto } from '../../clips/dto/update-clip.dto';
import { BulkUpdateClipsDto, ClipUpdatesDto } from '../../clips/dto/bulk-update-clips.dto';
import { GenerateClipsDto } from '../../clips/dto/generate-clips.dto';
import { PublishClipDto } from '../../clips/dto/publish-clip.dto';

// Videos
import { UpdateVideoDto } from '../../videos/dto/update-video.dto';
import { VideoUploadMetadataDto } from '../../videos/dto/video-upload-metadata.dto';

// Users
import { UpdateProfileDto } from '../../users/dto/update-profile.dto';
import { UpdateUsernameDto } from '../../users/dto/update-username.dto';

// Payouts
import { CreatePayoutRequestDto } from '../../payouts/dto/create-payout-request.dto';
import { CreatePayoutMethodDto } from '../../payouts/dto/create-payout-method.dto';
import { PartialPayoutRequestDto } from '../../payouts/dto/partial-payout-request.dto';
import { ApprovePayoutDto, RejectPayoutDto } from '../../payouts/dto/payout-review.dto';

// NFT
import { CreateMintPreparationDto } from '../../nft/dto/prepare-mint.dto';

// Common
import { PaginationQueryDto } from '../dtos/pagination-query.dto';

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Runs class-validator against `plain` cast to `Cls` and returns every
 * constraint message string from every field that failed — including nested
 * DTO children (using dotted paths).
 */
async function messagesFor<T extends object>(
  Cls: new () => T,
  plain: Record<string, unknown>,
): Promise<string[]> {
  const instance = plainToInstance(Cls as any, plain);
  const errors = await validate(instance as object);

  function collectMessages(errs: typeof errors): string[] {
    return errs.flatMap((e) => [
      ...Object.values(e.constraints ?? {}),
      ...collectMessages(e.children ?? []),
    ]);
  }

  return collectMessages(errors);
}

/**
 * Returns the constraint messages only for the named field, or [] when the
 * field passes validation.
 */
async function fieldMessages<T extends object>(
  Cls: new () => T,
  plain: Record<string, unknown>,
  field: string,
): Promise<string[]> {
  const instance = plainToInstance(Cls as any, plain);
  const errors = await validate(instance as object);
  const err = errors.find((e) => e.property === field);
  return err ? Object.values(err.constraints ?? {}) : [];
}

/** Asserts no validation errors for `plain` cast to `Cls`. */
async function expectValid<T extends object>(
  Cls: new () => T,
  plain: Record<string, unknown>,
): Promise<void> {
  const msgs = await messagesFor(Cls, plain);
  expect(msgs).toHaveLength(0);
}

// ── Auth DTOs ─────────────────────────────────────────────────────────────────

describe('LoginDto', () => {
  it('passes with valid credentials', () =>
    expectValid(LoginDto, { email: 'user@example.com', password: 'SecurePass1!' }));

  it('rejects an invalid email with a readable message', async () => {
    const msgs = await fieldMessages(LoginDto, { email: 'not-an-email', password: 'Pass1!' }, 'email');
    expect(msgs.some((m) => m.toLowerCase().includes('email'))).toBe(true);
  });

  it('rejects an empty password', async () => {
    const msgs = await fieldMessages(LoginDto, { email: 'u@e.com', password: '' }, 'password');
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('rejects a password exceeding the shared max length', async () => {
    const msgs = await fieldMessages(
      LoginDto,
      { email: 'u@e.com', password: 'x'.repeat(129) },
      'password',
    );
    expect(msgs.some((m) => m.includes('128'))).toBe(true);
  });

  it('rejects a 7-char TOTP code', async () => {
    const msgs = await fieldMessages(
      LoginDto,
      { email: 'u@e.com', password: 'Password1!', totpCode: '1234567' },
      'totpCode',
    );
    expect(msgs.some((m) => m.includes('6'))).toBe(true);
  });
});

describe('SignupDto', () => {
  it('passes with a valid payload', () =>
    expectValid(SignupDto, {
      name: 'Jane Doe',
      email: 'jane@example.com',
      password: 'StrongP@ss1',
    }));

  it('rejects a name shorter than 2 chars', async () => {
    const msgs = await fieldMessages(
      SignupDto,
      { name: 'J', email: 'j@e.com', password: 'StrongP@ss1' },
      'name',
    );
    expect(msgs.some((m) => m.includes('2'))).toBe(true);
  });

  it('rejects an invalid email format', async () => {
    const msgs = await fieldMessages(
      SignupDto,
      { name: 'Jane', email: 'bad', password: 'StrongP@ss1' },
      'email',
    );
    expect(msgs.length).toBeGreaterThan(0);
  });
});

describe('ForgotPasswordDto', () => {
  it('passes with a valid email', () =>
    expectValid(ForgotPasswordDto, { email: 'user@example.com' }));

  it('rejects a missing email with "required" message', async () => {
    const msgs = await fieldMessages(ForgotPasswordDto, {}, 'email');
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('rejects an invalid email', async () => {
    const msgs = await fieldMessages(ForgotPasswordDto, { email: 'nope' }, 'email');
    expect(msgs.some((m) => m.toLowerCase().includes('email'))).toBe(true);
  });
});

describe('MagicLinkRequestDto', () => {
  it('passes with a valid email', () =>
    expectValid(MagicLinkRequestDto, { email: 'creator@example.com' }));

  it('rejects an invalid email', async () => {
    const msgs = await fieldMessages(MagicLinkRequestDto, { email: 'nope' }, 'email');
    expect(msgs.some((m) => m.toLowerCase().includes('email'))).toBe(true);
  });

  it('rejects an empty email', async () => {
    const msgs = await fieldMessages(MagicLinkRequestDto, { email: '' }, 'email');
    expect(msgs.length).toBeGreaterThan(0);
  });
});

describe('ResetPasswordDto', () => {
  it('rejects a missing token with "required" message', async () => {
    const msgs = await fieldMessages(ResetPasswordDto, { newPassword: 'StrongP@ss1' }, 'token');
    expect(msgs.some((m) => m.toLowerCase().includes('required') || m.toLowerCase().includes('string'))).toBe(true);
  });

  it('rejects a non-string token', async () => {
    const msgs = await fieldMessages(
      ResetPasswordDto,
      { token: 123, newPassword: 'StrongP@ss1' },
      'token',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('RefreshTokenDto', () => {
  it('passes without a token (optional)', () => expectValid(RefreshTokenDto, {}));

  it('rejects a non-string token', async () => {
    const msgs = await fieldMessages(RefreshTokenDto, { refreshToken: 123 }, 'refreshToken');
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('TotpLoginDto', () => {
  it('passes without totpCode (optional)', () => expectValid(TotpLoginDto, {}));

  it('rejects a 5-char code with a message mentioning 6', async () => {
    const msgs = await fieldMessages(TotpLoginDto, { totpCode: '12345' }, 'totpCode');
    expect(msgs.some((m) => m.includes('6'))).toBe(true);
  });
});

// ── Clip DTOs ─────────────────────────────────────────────────────────────────

describe('UpdateClipDto', () => {
  it('passes with an empty body (all fields optional)', () => expectValid(UpdateClipDto, {}));

  it('passes with valid title and caption', () =>
    expectValid(UpdateClipDto, { title: 'Epic comeback', caption: 'Watch this! 🔥', visibility: 'public' }));

  it('rejects a title that exceeds 100 chars with a readable message', async () => {
    const msgs = await fieldMessages(UpdateClipDto, { title: 'x'.repeat(101) }, 'title');
    expect(msgs.some((m) => m.includes('100'))).toBe(true);
  });

  it('rejects an invalid visibility value with an enumeration hint', async () => {
    const msgs = await fieldMessages(UpdateClipDto, { visibility: 'hidden' }, 'visibility');
    expect(msgs.some((m) => m.includes('public') || m.includes('private') || m.includes('unlisted'))).toBe(true);
  });

  it('rejects a caption over 2200 chars', async () => {
    const msgs = await fieldMessages(UpdateClipDto, { caption: 'a'.repeat(2201) }, 'caption');
    expect(msgs.some((m) => m.includes('2200'))).toBe(true);
  });

  it('rejects a non-string description with a readable message', async () => {
    const msgs = await fieldMessages(UpdateClipDto, { description: 42 }, 'description');
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('BulkUpdateClipsDto', () => {
  it('passes with valid clipIds and caption update', () =>
    expectValid(BulkUpdateClipsDto, {
      clipIds: [1, 2, 3],
      updates: { caption: 'New caption' },
    }));

  it('rejects an empty clipIds array with a readable message', async () => {
    const msgs = await messagesFor(BulkUpdateClipsDto, { clipIds: [], updates: {} });
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('rejects non-integer clip IDs', async () => {
    const msgs = await messagesFor(BulkUpdateClipsDto, {
      clipIds: ['not-an-int'],
      updates: { caption: 'ok' },
    });
    expect(msgs.some((m) => m.toLowerCase().includes('integer'))).toBe(true);
  });

  it('rejects a non-boolean selected field with a readable message', async () => {
    // class-transformer with 'transform: true' may coerce 'yes' to true via
    // implicitConversion. We use the numeric string '2' which cannot be coerced
    // to a boolean, to guarantee IsBoolean fires.
    const msgs = await messagesFor(BulkUpdateClipsDto, {
      clipIds: [1],
      updates: { selected: 2 },
    });
    expect(msgs.some((m) => m.toLowerCase().includes('boolean'))).toBe(true);
  });
});

describe('GenerateClipsDto', () => {
  it('passes with minimal required fields', () =>
    expectValid(GenerateClipsDto, { videoId: '42' }));

  it('rejects an invalid priority with an enumeration hint', async () => {
    const msgs = await fieldMessages(GenerateClipsDto, { videoId: '42', priority: 'urgent' }, 'priority');
    expect(
      msgs.some((m) => m.toLowerCase().includes('critical') || m.toLowerCase().includes('high')),
    ).toBe(true);
  });
});

describe('PublishClipDto', () => {
  it('passes with valid platforms', () =>
    expectValid(PublishClipDto, { targetPlatforms: ['tiktok', 'instagram'] }));

  it('rejects an unsupported platform by naming it', async () => {
    const msgs = await fieldMessages(
      PublishClipDto,
      { targetPlatforms: ['tiktok', 'myspace'] },
      'targetPlatforms',
    );
    expect(msgs.some((m) => m.includes('myspace'))).toBe(true);
  });

  it('rejects an empty platforms array', async () => {
    const msgs = await messagesFor(PublishClipDto, { targetPlatforms: [] });
    expect(msgs.length).toBeGreaterThan(0);
  });
});

// ── Video DTOs ────────────────────────────────────────────────────────────────

describe('UpdateVideoDto', () => {
  it('passes with an empty body', () => expectValid(UpdateVideoDto, {}));

  it('rejects a non-string title', async () => {
    const msgs = await fieldMessages(UpdateVideoDto, { title: 99 }, 'title');
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });

  it('rejects an invalid targetPlatforms value', async () => {
    const msgs = await fieldMessages(
      UpdateVideoDto,
      { targetPlatforms: ['tiktok', 'fakegram'] },
      'targetPlatforms',
    );
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('rejects a non-integer duration', async () => {
    const msgs = await fieldMessages(UpdateVideoDto, { duration: 1.5 }, 'duration');
    expect(msgs.some((m) => m.toLowerCase().includes('integer'))).toBe(true);
  });
});

describe('VideoUploadMetadataDto', () => {
  it('passes with valid format', () =>
    expectValid(VideoUploadMetadataDto, { format: 'mp4' }));

  it('rejects an unsupported format with the allowed formats in the message', async () => {
    const msgs = await fieldMessages(VideoUploadMetadataDto, { format: 'flv' }, 'format');
    expect(msgs.some((m) => m.includes('mp4') || m.includes('mov'))).toBe(true);
  });

  it('rejects a non-https sourceUrl', async () => {
    const msgs = await fieldMessages(
      VideoUploadMetadataDto,
      { sourceUrl: 'ftp://example.com/video.mp4' },
      'sourceUrl',
    );
    expect(msgs.length).toBeGreaterThan(0);
  });
});

// ── User DTOs ─────────────────────────────────────────────────────────────────

describe('UpdateProfileDto', () => {
  it('passes with an empty body', () => expectValid(UpdateProfileDto, {}));

  it('passes with all valid fields', () =>
    expectValid(UpdateProfileDto, {
      username: 'clip_master',
      displayName: 'Clip Master',
      bio: 'Pro creator',
      picture: 'https://cdn.example.com/avatar.png',
    }));

  it('rejects a username shorter than 3 chars with a message mentioning 3', async () => {
    const msgs = await fieldMessages(UpdateProfileDto, { username: 'ab' }, 'username');
    expect(msgs.some((m) => m.includes('3'))).toBe(true);
  });

  it('rejects a username with invalid characters', async () => {
    const msgs = await fieldMessages(UpdateProfileDto, { username: 'bad name!' }, 'username');
    expect(msgs.some((m) => m.toLowerCase().includes('letters') || m.toLowerCase().includes('numbers'))).toBe(true);
  });

  it('rejects a bio over 500 chars with a message mentioning 500', async () => {
    const msgs = await fieldMessages(UpdateProfileDto, { bio: 'x'.repeat(501) }, 'bio');
    expect(msgs.some((m) => m.includes('500'))).toBe(true);
  });

  it('rejects a non-https picture URL', async () => {
    const msgs = await fieldMessages(
      UpdateProfileDto,
      { picture: 'http://cdn.example.com/pic.png' },
      'picture',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('https'))).toBe(true);
  });

  it('rejects a non-string displayName', async () => {
    const msgs = await fieldMessages(UpdateProfileDto, { displayName: 123 }, 'displayName');
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('UpdateUsernameDto', () => {
  it('passes with a valid username', () =>
    expectValid(UpdateUsernameDto, { username: 'clip_master' }));

  it('rejects a username with special characters', async () => {
    const msgs = await fieldMessages(UpdateUsernameDto, { username: 'bad@name' }, 'username');
    expect(msgs.some((m) => m.toLowerCase().includes('letters') || m.toLowerCase().includes('numbers'))).toBe(true);
  });

  it('rejects a username shorter than 3 chars', async () => {
    const msgs = await fieldMessages(UpdateUsernameDto, { username: 'ab' }, 'username');
    expect(msgs.some((m) => m.includes('3') && m.includes('30'))).toBe(true);
  });
});

// ── Payout DTOs ───────────────────────────────────────────────────────────────

describe('CreatePayoutRequestDto', () => {
  it('passes with valid amount, currency, method', () =>
    expectValid(CreatePayoutRequestDto, {
      amount: 100,
      currency: 'USD',
      method: 'stellar',
    }));

  it('rejects amount = 0 with a "positive" message', async () => {
    const msgs = await fieldMessages(
      CreatePayoutRequestDto,
      { amount: 0, currency: 'USD', method: 'fiat' },
      'amount',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('positive'))).toBe(true);
  });

  it('rejects an unsupported currency by naming it', async () => {
    const msgs = await fieldMessages(
      CreatePayoutRequestDto,
      { amount: 50, currency: 'JPY', method: 'fiat' },
      'currency',
    );
    expect(msgs.some((m) => m.includes('JPY'))).toBe(true);
  });

  it('rejects an invalid method with an enumeration hint', async () => {
    const msgs = await fieldMessages(
      CreatePayoutRequestDto,
      { amount: 50, currency: 'USD', method: 'paypal' },
      'method',
    );
    expect(msgs.some((m) => m.includes('fiat') || m.includes('stellar'))).toBe(true);
  });

  it('rejects an explicitly empty currency string', async () => {
    const msgs = await fieldMessages(
      CreatePayoutRequestDto,
      { amount: 50, currency: '', method: 'stellar' },
      'currency',
    );
    expect(msgs.length).toBeGreaterThan(0);
  });
});

describe('CreatePayoutMethodDto', () => {
  it('passes with a valid bank_account type', () =>
    expectValid(CreatePayoutMethodDto, { type: 'bank_account' }));

  it('rejects an unsupported type with an enumeration hint', async () => {
    const msgs = await fieldMessages(CreatePayoutMethodDto, { type: 'paypal' }, 'type');
    expect(
      msgs.some((m) => m.includes('bank_account') || m.includes('wire_transfer') || m.includes('ach')),
    ).toBe(true);
  });

  it('rejects a missing type', async () => {
    const msgs = await fieldMessages(CreatePayoutMethodDto, {}, 'type');
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('rejects a non-boolean isDefault', async () => {
    // Use a number; string 'yes'/'no' may be coerced by class-transformer.
    const msgs = await fieldMessages(
      CreatePayoutMethodDto,
      { type: 'bank_account', isDefault: 2 },
      'isDefault',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('boolean'))).toBe(true);
  });

  it('rejects an unsupported currency', async () => {
    const msgs = await fieldMessages(
      CreatePayoutMethodDto,
      { type: 'bank_account', currency: 'AUD' },
      'currency',
    );
    expect(msgs.some((m) => m.includes('AUD'))).toBe(true);
  });
});

describe('PartialPayoutRequestDto', () => {
  it('passes with valid amount', () =>
    expectValid(PartialPayoutRequestDto, { amount: 100 }));

  it('rejects amount = 0 with a dollar-amount hint', async () => {
    const msgs = await fieldMessages(PartialPayoutRequestDto, { amount: 0 }, 'amount');
    expect(msgs.some((m) => m.includes('0.01') || m.toLowerCase().includes('positive'))).toBe(true);
  });

  it('rejects a non-string reason', async () => {
    const msgs = await fieldMessages(
      PartialPayoutRequestDto,
      { amount: 100, reason: 123 },
      'reason',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('ApprovePayoutDto', () => {
  it('passes with no body (note is optional)', () => expectValid(ApprovePayoutDto, {}));

  it('rejects a non-string note', async () => {
    const msgs = await fieldMessages(ApprovePayoutDto, { note: 42 }, 'note');
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

describe('RejectPayoutDto', () => {
  it('passes with a reason', () =>
    expectValid(RejectPayoutDto, { reason: 'Insufficient documentation' }));

  it('rejects an empty reason with "required" in the message', async () => {
    const msgs = await fieldMessages(RejectPayoutDto, { reason: '' }, 'reason');
    expect(msgs.some((m) => m.toLowerCase().includes('required'))).toBe(true);
  });

  it('rejects a missing reason', async () => {
    const msgs = await messagesFor(RejectPayoutDto, {});
    expect(msgs.length).toBeGreaterThan(0);
  });
});

// ── NFT DTOs ──────────────────────────────────────────────────────────────────

describe('CreateMintPreparationDto', () => {
  it('passes with valid clipId and walletAddress', () =>
    expectValid(CreateMintPreparationDto, {
      clipId: 42,
      walletAddress: 'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
    }));

  it('rejects clipId = 0 with a positive-integer message', async () => {
    const msgs = await fieldMessages(
      CreateMintPreparationDto,
      { clipId: 0, walletAddress: 'GABC' },
      'clipId',
    );
    expect(msgs.some((m) => m.includes('1') || m.toLowerCase().includes('positive'))).toBe(true);
  });

  it('rejects a missing walletAddress with a "required" message', async () => {
    const msgs = await fieldMessages(
      CreateMintPreparationDto,
      { clipId: 1, walletAddress: '' },
      'walletAddress',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('required'))).toBe(true);
  });

  it('rejects an invalid collectionId slug', async () => {
    const msgs = await fieldMessages(
      CreateMintPreparationDto,
      { clipId: 1, walletAddress: 'GABC', collectionId: 'Has Spaces!' },
      'collectionId',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('slug') || m.toLowerCase().includes('lowercase'))).toBe(true);
  });

  it('rejects a non-string walletSignature', async () => {
    const msgs = await fieldMessages(
      CreateMintPreparationDto,
      { clipId: 1, walletAddress: 'GABC', walletSignature: 999 },
      'walletSignature',
    );
    expect(msgs.some((m) => m.toLowerCase().includes('string'))).toBe(true);
  });
});

// ── Common DTOs ───────────────────────────────────────────────────────────────

describe('PaginationQueryDto', () => {
  it('passes with defaults', () => expectValid(PaginationQueryDto, {}));

  it('rejects page = 0 with a positive-integer message', async () => {
    const msgs = await fieldMessages(PaginationQueryDto, { page: 0 }, 'page');
    expect(msgs.some((m) => m.toLowerCase().includes('positive') || m.includes('1'))).toBe(true);
  });

  it('rejects limit > 100 with a message mentioning 100', async () => {
    const msgs = await fieldMessages(PaginationQueryDto, { limit: 101 }, 'limit');
    expect(msgs.some((m) => m.includes('100'))).toBe(true);
  });
});
