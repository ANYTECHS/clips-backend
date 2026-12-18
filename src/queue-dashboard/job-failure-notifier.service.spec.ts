import { JobFailureNotifierService } from './job-failure-notifier.service';
import { CLIP_GENERATION_QUEUE } from '../clips/clip-generation.queue';
import { CLIP_POSTING_QUEUE } from '../clips/clip-posting.queue';
import { NFT_MINT_QUEUE } from '../clips/nft-mint.queue';
import { PAYOUT_RETRY_QUEUE } from '../payouts/payout-retry.queue';
import { EMAIL_DELIVERY_QUEUE } from '../auth/email-delivery.queue';

function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1',
    name: 'generate',
    data: { userId: 5, clipId: 9, apiToken: 'SUPERSECRET', note: '<b>hi</b>' },
    failedReason: 'Boom happened\n    at Secret.stack (/app/src/internal.ts:1:1)',
    stacktrace: ['Error: Boom\n    at Secret.stack (/app/src/internal.ts:1:1)'],
    attemptsMade: 3,
    opts: { attempts: 3 },
    getState: jest.fn().mockResolvedValue('failed'),
    ...overrides,
  };
}

function makeQueue(job: unknown, redisSet?: jest.Mock) {
  return {
    getJob: jest.fn().mockResolvedValue(job),
    client: Promise.resolve({ set: redisSet ?? jest.fn().mockResolvedValue('OK') }),
  } as any;
}

describe('JobFailureNotifierService (#1259, #1260)', () => {
  const OLD_ENV = process.env;
  let mail: { sendEmail: jest.Mock };
  let slack: { notify: jest.Mock };
  let prisma: any;
  let queues: Record<string, any>;
  let service: JobFailureNotifierService;

  const build = () =>
    new JobFailureNotifierService(
      queues[CLIP_GENERATION_QUEUE],
      queues[CLIP_POSTING_QUEUE],
      queues[PAYOUT_RETRY_QUEUE],
      queues[NFT_MINT_QUEUE],
      mail as any,
      prisma,
      slack as any,
    );

  beforeEach(() => {
    process.env = { ...OLD_ENV, ADMIN_ALERT_EMAIL: 'admin@example.com' };
    delete process.env.ADMIN_EMAIL;
    mail = { sendEmail: jest.fn().mockResolvedValue(undefined) };
    slack = { notify: jest.fn().mockResolvedValue(true) };
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 5, email: 'user@example.com', name: '<Eve>' }),
      },
      payout: {
        findUnique: jest.fn().mockResolvedValue({
          id: 11,
          amount: 20,
          currency: 'USD',
          status: 'failed',
          user: { id: 5, email: 'user@example.com', name: 'Eve' },
        }),
      },
    };
    queues = {
      [CLIP_GENERATION_QUEUE]: makeQueue(makeJob()),
      [CLIP_POSTING_QUEUE]: makeQueue(makeJob()),
      [PAYOUT_RETRY_QUEUE]: makeQueue(makeJob({ data: { payoutId: 11 } })),
      [NFT_MINT_QUEUE]: makeQueue(makeJob({ name: 'mint', data: { userId: 5, clipId: 2 } })),
    };
    service = build();
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('sends admin email, Slack and user email for a permanently failed job', async () => {
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');

    const recipients = mail.sendEmail.mock.calls.map((c) => c[0].to);
    expect(recipients).toEqual(expect.arrayContaining(['admin@example.com', 'user@example.com']));
    expect(slack.notify).toHaveBeenCalledTimes(1);
  });

  it('includes job name, id, redacted metadata and reason — but no stack trace or secrets', async () => {
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');

    const adminMail = mail.sendEmail.mock.calls.find((c) => c[0].to === 'admin@example.com')![0];
    expect(adminMail.html).toContain('generate');
    expect(adminMail.html).toContain('job-1');
    expect(adminMail.html).toContain('Boom happened');
    expect(adminMail.html).toContain('[REDACTED]');
    expect(adminMail.html).not.toContain('SUPERSECRET');
    expect(adminMail.html).not.toContain('internal.ts');
    expect(adminMail.html).not.toContain('<b>hi</b>'); // escaped

    const slackText = slack.notify.mock.calls[0][0] as string;
    expect(slackText).toContain('job-1');
    expect(slackText).toContain('Boom happened');
    expect(slackText).not.toContain('SUPERSECRET');
    expect(slackText).not.toContain('internal.ts');
  });

  it('escapes user-controlled values in the user email', async () => {
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
    const userMail = mail.sendEmail.mock.calls.find((c) => c[0].to === 'user@example.com')![0];
    expect(userMail.html).toContain('&lt;Eve&gt;');
    expect(userMail.html).not.toContain('Boom');
    expect(userMail.html).not.toContain('internal.ts');
  });

  it('ignores intermediate attempt failures (job will be retried)', async () => {
    queues[CLIP_GENERATION_QUEUE] = makeQueue(
      makeJob({ attemptsMade: 1, getState: jest.fn().mockResolvedValue('delayed') }),
    );
    service = build();
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
    expect(mail.sendEmail).not.toHaveBeenCalled();
    expect(slack.notify).not.toHaveBeenCalled();
  });

  it('alerts for unrecoverable failures that stop before max attempts', async () => {
    queues[CLIP_GENERATION_QUEUE] = makeQueue(
      makeJob({ attemptsMade: 1, getState: jest.fn().mockResolvedValue('failed') }),
    );
    service = build();
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
    expect(slack.notify).toHaveBeenCalledTimes(1);
  });

  it('falls back to comparing attempts when the state cannot be read', async () => {
    queues[CLIP_GENERATION_QUEUE] = makeQueue(
      makeJob({ getState: jest.fn().mockRejectedValue(new Error('redis')), attemptsMade: 3 }),
    );
    service = build();
    await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
    expect(slack.notify).toHaveBeenCalledTimes(1);
  });

  it('never alerts for the email delivery queue (loop prevention)', async () => {
    await service.handleFailed(EMAIL_DELIVERY_QUEUE, 'Email Delivery', 'job-1');
    expect(mail.sendEmail).not.toHaveBeenCalled();
    expect(slack.notify).not.toHaveBeenCalled();
  });

  it('ignores unknown queues and missing jobs', async () => {
    await service.handleFailed('some-other-queue', 'Other', 'job-1');
    queues[CLIP_POSTING_QUEUE] = makeQueue(null);
    service = build();
    await service.handleFailed(CLIP_POSTING_QUEUE, 'Clip Posting', 'missing');
    expect(slack.notify).not.toHaveBeenCalled();
  });

  describe('deduplication', () => {
    it('alerts once per job across instances (Redis SET NX)', async () => {
      const set = jest.fn().mockResolvedValueOnce('OK').mockResolvedValue(null);
      queues[CLIP_GENERATION_QUEUE] = makeQueue(makeJob(), set);
      service = build();

      await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
      await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');

      expect(set).toHaveBeenCalledWith(
        `job-failure-alert:${CLIP_GENERATION_QUEUE}:job-1`,
        '1',
        'EX',
        expect.any(Number),
        'NX',
      );
      expect(slack.notify).toHaveBeenCalledTimes(1);
    });

    it('falls back to an in-memory guard when Redis is unavailable', async () => {
      const set = jest.fn().mockRejectedValue(new Error('redis down'));
      queues[CLIP_GENERATION_QUEUE] = makeQueue(makeJob(), set);
      service = build();

      await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
      await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');

      expect(slack.notify).toHaveBeenCalledTimes(1);
    });
  });

  describe('failure isolation', () => {
    it('Slack failure does not block email and never throws', async () => {
      slack.notify.mockRejectedValue(new Error('Slack webhook responded with HTTP 500'));
      await expect(
        service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1'),
      ).resolves.toBeUndefined();
      expect(mail.sendEmail).toHaveBeenCalled();
    });

    it('email failure does not block Slack and never throws', async () => {
      mail.sendEmail.mockRejectedValue(new Error('smtp down'));
      await expect(
        service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1'),
      ).resolves.toBeUndefined();
      expect(slack.notify).toHaveBeenCalled();
    });

    it('missing admin email skips the admin message but still alerts Slack', async () => {
      delete process.env.ADMIN_ALERT_EMAIL;
      await service.handleFailed(CLIP_GENERATION_QUEUE, 'Clip Generation', 'job-1');
      expect(mail.sendEmail.mock.calls.every((c) => c[0].to !== 'admin@example.com')).toBe(true);
      expect(slack.notify).toHaveBeenCalledTimes(1);
    });
  });

  it('supports several comma-separated admin recipients (ADMIN_EMAIL fallback)', () => {
    delete process.env.ADMIN_ALERT_EMAIL;
    process.env.ADMIN_EMAIL = 'a@x.com, b@x.com ,invalid';
    expect(service.getAdminRecipients()).toEqual(['a@x.com', 'b@x.com']);
  });

  it('covers payout failures (resolves the user through the payout)', async () => {
    await service.handleFailed(PAYOUT_RETRY_QUEUE, 'Payout', 'job-1');
    expect(prisma.payout.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 11 } }));
    expect(mail.sendEmail.mock.calls.map((c) => c[0].subject)).toContain('Payout Processing Failed');
  });

  it('covers NFT mint failures (critical queue)', async () => {
    await service.handleFailed(NFT_MINT_QUEUE, 'NFT Mint', 'job-1');
    expect(slack.notify).toHaveBeenCalledTimes(1);
    expect(mail.sendEmail.mock.calls.map((c) => c[0].subject)).toContain('NFT Mint Failed');
  });

  describe('sendTestAlert', () => {
    it('reports per-channel outcomes and carries no job data', async () => {
      await expect(service.sendTestAlert()).resolves.toEqual({ email: 'sent', slack: 'sent' });
      const adminMail = mail.sendEmail.mock.calls[0][0];
      expect(adminMail.html).toContain('Test Alert');
      expect(adminMail.html).not.toContain('SUPERSECRET');
    });

    it('reports skipped / failed channels', async () => {
      delete process.env.ADMIN_ALERT_EMAIL;
      slack.notify.mockResolvedValue(false);
      await expect(service.sendTestAlert()).resolves.toEqual({ email: 'skipped', slack: 'skipped' });

      process.env.ADMIN_ALERT_EMAIL = 'admin@example.com';
      mail.sendEmail.mockRejectedValue(new Error('smtp'));
      slack.notify.mockRejectedValue(new Error('x'));
      await expect(service.sendTestAlert()).resolves.toEqual({ email: 'failed', slack: 'failed' });
    });
  });
});
