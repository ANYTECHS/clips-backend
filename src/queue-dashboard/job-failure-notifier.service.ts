import { Injectable, Logger } from '@nestjs/common';
import {
  InjectQueue,
  OnQueueEvent,
  QueueEventsHost,
  QueueEventsListener,
} from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { CLIP_GENERATION_QUEUE } from '../clips/clip-generation.queue';
import { CLIP_POSTING_QUEUE } from '../clips/clip-posting.queue';
import { NFT_MINT_QUEUE } from '../clips/nft-mint.queue';
import { PAYOUT_RETRY_QUEUE } from '../payouts/payout-retry.queue';
import { MailService } from '../auth/mail.service';
import { EMAIL_DELIVERY_QUEUE } from '../auth/email-delivery.queue';
import { PrismaService } from '../prisma/prisma.service';
import { SlackNotificationService } from '../queue/slack-notification.service';
import {
  escapeHtml,
  safeFailureReason,
  summarizeJobData,
} from './job-failure-alert.util';

/** Job payload fields needed to identify the affected user and render alerts. */
interface CriticalJobData {
  userId?: number;
  payoutId?: number;
  clipId?: number;
  videoId?: string;
  [key: string]: unknown;
}

/**
 * Queues that belong to the alerting pipeline itself and must never raise an
 * alert when they fail. Otherwise a failing notification would enqueue/resend
 * another notification, which could fail again and so on — an unbounded
 * notification loop (Issue #1535).
 */
const ALERT_EXCLUDED_QUEUES: ReadonlySet<string> = new Set([
  EMAIL_DELIVERY_QUEUE,
]);

/** How long a job's "already alerted" marker is kept (seconds). */
const DEDUPE_TTL_SECONDS = 24 * 60 * 60;
/** Upper bound for the in-memory fallback dedupe set. */
const MAX_LOCAL_DEDUPE_ENTRIES = 1000;

export type AlertChannelResult = 'sent' | 'skipped' | 'failed';

/**
 * Sends email (and Slack) alerts when a critical background job permanently
 * fails — i.e. after every configured retry attempt has been exhausted
 * (Issues #1259, #1260, #1534).
 *
 * Notifications are driven by the per-queue {@link QueueEventsHost} listeners
 * declared at the bottom of this file. `QueueEvents` is required here because a
 * BullMQ `Queue` instance does not emit job lifecycle events (`failed`,
 * `completed`, ...); only a `QueueEvents` subscription sees them, including
 * jobs processed by a different worker process.
 *
 * Safety properties:
 *  - Only *permanent* failures alert (intermediate retries are ignored).
 *  - One alert per job, deduplicated across API instances via Redis
 *    (`SET NX`), with a bounded in-memory fallback if Redis is unreachable.
 *  - Alert queues (email delivery) are excluded to prevent notification loops,
 *    and alert delivery never enqueues anything or re-throws.
 *  - Alerts contain the job name, id, a redacted metadata summary and a single
 *    line failure reason — never stack traces or credentials.
 *
 * Configuration: `ADMIN_ALERT_EMAIL` (or `ADMIN_EMAIL`), comma-separated;
 * `SLACK_WEBHOOK_URL` / `SLACK_CHANNEL` (see {@link SlackNotificationService}).
 */
@Injectable()
export class JobFailureNotifierService {
  private readonly logger = new Logger(JobFailureNotifierService.name);

  /** Fallback guard against duplicate notifications (bounded). */
  private readonly notifiedJobs = new Set<string>();

  constructor(
    @InjectQueue(CLIP_GENERATION_QUEUE)
    private clipGenerationQueue: Queue,
    @InjectQueue(CLIP_POSTING_QUEUE)
    private clipPostingQueue: Queue,
    @InjectQueue(PAYOUT_RETRY_QUEUE)
    private payoutRetryQueue: Queue,
    @InjectQueue(NFT_MINT_QUEUE)
    private nftMintQueue: Queue,
    private mailService: MailService,
    private prisma: PrismaService,
    private readonly slackNotificationService: SlackNotificationService,
  ) {}

  private get slackChannel(): string | undefined {
    return process.env.SLACK_CHANNEL || process.env.SLACK_DEFAULT_CHANNEL || undefined;
  }

  /** Admin recipients from `ADMIN_ALERT_EMAIL` / `ADMIN_EMAIL` (comma-separated). */
  getAdminRecipients(): string[] {
    const raw = process.env.ADMIN_ALERT_EMAIL || process.env.ADMIN_EMAIL || '';
    return raw
      .split(',')
      .map((e) => e.trim())
      .filter((e) => e.length > 0 && e.includes('@'));
  }

  /**
   * Handle a BullMQ `failed` event relayed by a queue's `QueueEvents` listener.
   * Intermediate attempt failures are ignored; only a job that has exhausted all
   * configured attempts (or failed unrecoverably) triggers notifications, and
   * each job is notified once.
   */
  async handleFailed(
    queueName: string,
    jobType: string,
    jobId: string,
  ): Promise<void> {
    // Loop prevention: failures originating from the alerting pipeline itself
    // must not trigger another alert (Issue #1535).
    if (ALERT_EXCLUDED_QUEUES.has(queueName)) {
      this.logger.debug(
        `Ignoring failure in notification pipeline queue "${queueName}" to avoid a notification loop`,
      );
      return;
    }

    try {
      const queue = this.queueFor(queueName);
      if (!queue) {
        return;
      }

      const job = await queue.getJob(jobId);
      if (!job) {
        return;
      }

      if (!(await this.isPermanentlyFailed(job))) {
        return;
      }

      if (!(await this.claimNotification(queue, queueName, job))) {
        return;
      }

      await this.handleCriticalFailure(jobType, job);
    } catch (err) {
      this.logger.error(
        `Failed to process failure event for ${jobType} job ${jobId}: ${(err as Error)?.message ?? err}`,
      );
    }
  }

  /**
   * A job is permanently failed once BullMQ has parked it in the `failed` set
   * (retries exhausted or `UnrecoverableError`). If the state cannot be read,
   * fall back to comparing attempts with the configured maximum.
   */
  private async isPermanentlyFailed(job: Job): Promise<boolean> {
    try {
      const state = await job.getState();
      if (state === 'failed') return true;
      if (state && state !== 'unknown') return false;
    } catch {
      // fall through to the attempts comparison
    }
    const maxAttempts = job.opts?.attempts ?? 3;
    return (job.attemptsMade ?? 0) >= maxAttempts;
  }

  /**
   * Returns true exactly once per job. Uses a Redis `SET NX EX` marker so the
   * guarantee holds across API instances and restarts; if Redis is
   * unavailable it falls back to a bounded in-process set.
   */
  private async claimNotification(
    queue: Queue,
    queueName: string,
    job: Job,
  ): Promise<boolean> {
    const key = `job-failure-alert:${queueName}:${job.id}`;
    try {
      const client = await queue.client;
      const result = await (client as unknown as {
        set: (...args: unknown[]) => Promise<string | null>;
      }).set(key, '1', 'EX', DEDUPE_TTL_SECONDS, 'NX');
      return result === 'OK';
    } catch (err) {
      this.logger.debug(
        `Redis dedupe unavailable for ${key}, using in-memory fallback: ${(err as Error)?.message}`,
      );
      if (this.notifiedJobs.has(key)) return false;
      if (this.notifiedJobs.size >= MAX_LOCAL_DEDUPE_ENTRIES) {
        const oldest = this.notifiedJobs.values().next().value;
        if (oldest !== undefined) this.notifiedJobs.delete(oldest);
      }
      this.notifiedJobs.add(key);
      return true;
    }
  }

  private queueFor(queueName: string): Queue | undefined {
    switch (queueName) {
      case CLIP_GENERATION_QUEUE:
        return this.clipGenerationQueue;
      case CLIP_POSTING_QUEUE:
        return this.clipPostingQueue;
      case PAYOUT_RETRY_QUEUE:
        return this.payoutRetryQueue;
      case NFT_MINT_QUEUE:
        return this.nftMintQueue;
      default:
        return undefined;
    }
  }

  private async handleCriticalFailure(jobType: string, job: Job) {
    const jobId = job.id;
    const jobName = job.name;
    const jobData = job.data as CriticalJobData | undefined;
    const reason = safeFailureReason(job.failedReason);

    // Log only the sanitised one-line reason; stack traces stay in the job record.
    this.logger.error(`Critical failure in ${jobType} job ${jobId}: ${reason}`);

    // Each channel is isolated: one failing must not block the others and none
    // may throw out of the event handler.
    await Promise.allSettled([
      this.sendAdminNotification(jobType, jobName, jobId, jobData, reason),
      this.sendSlackNotification(jobType, jobName, jobId, jobData, reason),
      this.sendUserNotification(jobType, jobData),
    ]);
  }

  private async sendAdminNotification(
    jobType: string,
    jobName: string | undefined,
    jobId: string | undefined,
    jobData: CriticalJobData | undefined,
    reason: string,
  ): Promise<AlertChannelResult> {
    const recipients = this.getAdminRecipients();
    if (recipients.length === 0) {
      this.logger.warn(
        'ADMIN_ALERT_EMAIL / ADMIN_EMAIL not set – admin failure email skipped',
      );
      return 'skipped';
    }

    const subject = `Critical Job Failure: ${jobType}`;
    const html = `
      <h2>Job Failure Alert</h2>
      <p><strong>Job Type:</strong> ${escapeHtml(jobType)}</p>
      <p><strong>Job Name:</strong> ${escapeHtml(jobName || 'Unknown')}</p>
      <p><strong>Job ID:</strong> ${escapeHtml(jobId || 'Unknown')}</p>
      <p><strong>Failure Reason:</strong> ${escapeHtml(reason)}</p>
      <p><strong>Job Metadata (sensitive fields redacted):</strong></p>
      <pre>${escapeHtml(summarizeJobData(jobData))}</pre>
    `;

    let delivered = 0;
    for (const to of recipients) {
      try {
        await this.mailService.sendEmail({ to, subject, html });
        delivered++;
      } catch (err) {
        this.logger.error(
          `Failed to send admin failure email for ${jobType} job ${jobId}: ${(err as Error)?.message}`,
        );
      }
    }
    if (delivered > 0) {
      this.logger.log(`Admin notification sent for ${jobType} job ${jobId}`);
      return 'sent';
    }
    return 'failed';
  }

  private async sendSlackNotification(
    jobType: string,
    jobName: string | undefined,
    jobId: string | undefined,
    jobData: CriticalJobData | undefined,
    reason: string,
  ): Promise<AlertChannelResult> {
    const summary = [
      '🚨 *FINAL FAILURE*',
      `*Queue:* ${jobType}`,
      `*Job:* ${jobName || 'Unknown'} (ID ${jobId || 'Unknown'})`,
      `*Failure Reason:* ${reason}`,
    ].join('\n');

    const metadata = summarizeJobData(jobData);
    const payloadBody =
      jobData && Object.keys(jobData).length > 0
        ? `\n*Job Data (redacted):*\n\`\`\`${metadata}\`\`\``
        : '';

    try {
      const sent = await this.slackNotificationService.notify(
        `${summary}${payloadBody}`,
        this.slackChannel,
      );
      return sent ? 'sent' : 'skipped';
    } catch (err) {
      this.logger.warn(`Slack notification error: ${(err as Error).message}`);
      return 'failed';
    }
  }

  /**
   * Send a clearly-marked test alert through the configured channels. Used by
   * the admin-only test endpoint; contains no job data and never enqueues work.
   */
  async sendTestAlert(): Promise<{
    email: AlertChannelResult;
    slack: AlertChannelResult;
  }> {
    const email = await this.sendAdminNotification(
      'Test Alert',
      'test-alert',
      'test',
      undefined,
      'This is a test alert triggered by an administrator. No action is required.',
    );
    const slack = await this.sendSlackNotification(
      'Test Alert',
      'test-alert',
      'test',
      undefined,
      'This is a test alert triggered by an administrator. No action is required.',
    );
    return { email, slack };
  }

  /**
   * Identify the affected user from the job payload and email them.
   *  - Payout jobs carry `payoutId` → resolved via the Payout's user relation.
   *  - Clip generation / posting / NFT mint jobs carry `userId` → resolved directly.
   * The user email deliberately contains no internal error details.
   */
  private async sendUserNotification(
    jobType: string,
    jobData: CriticalJobData | undefined,
  ) {
    if (jobType === 'Payout') {
      if (jobData?.payoutId) {
        await this.sendPayoutUserNotification(jobData.payoutId);
      }
      return;
    }

    const userId = jobData?.userId;
    if (!userId) {
      return;
    }

    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true },
      });

      if (!user?.email) {
        return;
      }

      const reference = jobData?.clipId ?? jobData?.videoId ?? userId;
      const subject = `${jobType} Failed`;
      const html = `
        <h2>We hit a snag</h2>
        <p>Dear ${escapeHtml(user.name || 'User')},</p>
        <p>We were unable to complete your ${escapeHtml(jobType.toLowerCase())} request after several attempts.</p>
        <p><strong>Reference:</strong> ${escapeHtml(reference)}</p>
        <p>Our team has been notified and is investigating. No action is required from you right now — we will reach out with an update.</p>
        <p>If you have any questions, please contact our support team.</p>
        <p>Best regards,<br>The Team</p>
      `;

      await this.mailService.sendEmail({
        to: user.email,
        subject,
        html,
      });

      this.logger.log(`User notification sent for ${jobType} (user ${userId})`);
    } catch (err) {
      this.logger.error(
        `Failed to send user notification for ${jobType} (user ${userId}): ${(err as Error)?.message}`,
      );
    }
  }

  private async sendPayoutUserNotification(payoutId: number) {
    try {
      const payout = await this.prisma.payout.findUnique({
        where: { id: payoutId },
        include: { user: { select: { id: true, email: true, name: true } } },
      });

      if (!payout || !payout.user.email) {
        return;
      }

      const subject = 'Payout Processing Failed';
      const html = `
        <h2>Payout Processing Issue</h2>
        <p>Dear ${escapeHtml(payout.user.name || 'User')},</p>
        <p>We encountered an issue processing your payout request (ID: ${escapeHtml(payoutId)}).</p>
        <p><strong>Amount:</strong> ${escapeHtml(payout.amount)} ${escapeHtml(payout.currency)}</p>
        <p><strong>Status:</strong> ${escapeHtml(payout.status)}</p>
        <p>Our team has been notified and is working to resolve this issue. We will contact you shortly with an update.</p>
        <p>If you have any questions, please contact our support team.</p>
        <p>Best regards,<br>The Team</p>
      `;

      await this.mailService.sendEmail({
        to: payout.user.email,
        subject,
        html,
      });

      this.logger.log(`User notification sent for payout ${payoutId}`);
    } catch (err) {
      this.logger.error(
        `Failed to send user notification for payout ${payoutId}: ${(err as Error)?.message}`,
      );
    }
  }
}

/**
 * `QueueEvents` listeners. One class per queue is required because the
 * `@QueueEventsListener` decorator binds a single queue name per class.
 * Each listener simply relays the failed-job id to {@link JobFailureNotifierService}.
 */
@QueueEventsListener(CLIP_GENERATION_QUEUE)
export class ClipGenerationFailureListener extends QueueEventsHost {
  constructor(private readonly notifier: JobFailureNotifierService) {
    super();
  }

  @OnQueueEvent('failed')
  async onFailed({ jobId }: { jobId: string }): Promise<void> {
    await this.notifier.handleFailed(
      CLIP_GENERATION_QUEUE,
      'Clip Generation',
      jobId,
    );
  }
}

@QueueEventsListener(CLIP_POSTING_QUEUE)
export class ClipPostingFailureListener extends QueueEventsHost {
  constructor(private readonly notifier: JobFailureNotifierService) {
    super();
  }

  @OnQueueEvent('failed')
  async onFailed({ jobId }: { jobId: string }): Promise<void> {
    await this.notifier.handleFailed(CLIP_POSTING_QUEUE, 'Clip Posting', jobId);
  }
}

@QueueEventsListener(PAYOUT_RETRY_QUEUE)
export class PayoutFailureListener extends QueueEventsHost {
  constructor(private readonly notifier: JobFailureNotifierService) {
    super();
  }

  @OnQueueEvent('failed')
  async onFailed({ jobId }: { jobId: string }): Promise<void> {
    await this.notifier.handleFailed(PAYOUT_RETRY_QUEUE, 'Payout', jobId);
  }
}

@QueueEventsListener(NFT_MINT_QUEUE)
export class NftMintFailureListener extends QueueEventsHost {
  constructor(private readonly notifier: JobFailureNotifierService) {
    super();
  }

  @OnQueueEvent('failed')
  async onFailed({ jobId }: { jobId: string }): Promise<void> {
    await this.notifier.handleFailed(NFT_MINT_QUEUE, 'NFT Mint', jobId);
  }
}
