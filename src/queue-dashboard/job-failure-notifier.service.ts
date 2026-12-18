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
import { PAYOUT_RETRY_QUEUE } from '../payouts/payout-retry.queue';
import { MailService } from '../auth/mail.service';
import { EMAIL_DELIVERY_QUEUE } from '../auth/email-delivery.queue';
import { PrismaService } from '../prisma/prisma.service';
import { SlackNotificationService } from '../queue/slack-notification.service';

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

/**
 * Sends email (and Slack) alerts when a critical background job permanently
 * fails — i.e. after every configured retry attempt has been exhausted
 * (Issue #1534).
 *
 * Notifications are driven by the per-queue {@link QueueEventsHost} listeners
 * declared at the bottom of this file. `QueueEvents` is required here because a
 * BullMQ `Queue` instance does not emit job lifecycle events (`failed`,
 * `completed`, ...); only a `QueueEvents` subscription sees them, including
 * jobs processed by a different worker process.
 */
@Injectable()
export class JobFailureNotifierService {
  private readonly logger = new Logger(JobFailureNotifierService.name);
  private readonly adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
  private readonly slackChannel =
    process.env.SLACK_CHANNEL || process.env.SLACK_DEFAULT_CHANNEL;

  /** Guards against duplicate notifications for the same job. */
  private readonly notifiedJobs = new Set<string>();

  constructor(
    @InjectQueue(CLIP_GENERATION_QUEUE)
    private clipGenerationQueue: Queue,
    @InjectQueue(CLIP_POSTING_QUEUE)
    private clipPostingQueue: Queue,
    @InjectQueue(PAYOUT_RETRY_QUEUE)
    private payoutRetryQueue: Queue,
    private mailService: MailService,
    private prisma: PrismaService,
    private readonly slackNotificationService: SlackNotificationService,
  ) {}

  /**
   * Handle a BullMQ `failed` event relayed by a queue's `QueueEvents` listener.
   * Intermediate attempt failures are ignored; only a job that has exhausted all
   * configured attempts triggers notifications, and each job is notified once.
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

      const maxAttempts = job.opts?.attempts ?? 3;
      if ((job.attemptsMade ?? 0) < maxAttempts) {
        return;
      }

      const notificationKey = `${jobType}:${job.id}`;
      if (this.notifiedJobs.has(notificationKey)) {
        return;
      }
      this.notifiedJobs.add(notificationKey);

      await this.handleCriticalFailure(jobType, job);
    } catch (err) {
      this.logger.error(
        `Failed to process failure event for ${jobType} job ${jobId}`,
        err as Error,
      );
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
      default:
        return undefined;
    }
  }

  private async handleCriticalFailure(jobType: string, job: Job) {
    const jobId = job.id;
    const jobName = job.name;
    const jobData = job.data as CriticalJobData | undefined;
    const reason = job.failedReason || 'Unknown error';
    const stack = job.stacktrace?.join('\n') || 'No stack trace available';

    this.logger.error(`Critical failure in ${jobType} job ${jobId}: ${reason}`);

    try {
      await Promise.all([
        this.sendAdminNotification(
          jobType,
          jobName,
          jobId,
          jobData,
          reason,
          stack,
        ),
        this.sendSlackNotification(jobType, jobId, jobData, reason),
      ]);

      await this.sendUserNotification(jobType, jobData);
    } catch (notificationError) {
      this.logger.error(
        'Failed to send failure notification',
        notificationError,
      );
    }
  }

  private async sendAdminNotification(
    jobType: string,
    jobName: string | undefined,
    jobId: string | undefined,
    jobData: CriticalJobData | undefined,
    reason: string,
    stack: string,
  ) {
    const subject = `Critical Job Failure: ${jobType}`;
    const html = `
      <h2>Job Failure Alert</h2>
      <p><strong>Job Type:</strong> ${jobType}</p>
      <p><strong>Job Name:</strong> ${jobName || 'Unknown'}</p>
      <p><strong>Job ID:</strong> ${jobId || 'Unknown'}</p>
      <p><strong>Failure Reason:</strong> ${reason}</p>
      <p><strong>Stack:</strong></p>
      <pre>${stack}</pre>
      <p><strong>Job Data:</strong></p>
      <pre>${JSON.stringify(jobData ?? {}, null, 2)}</pre>
    `;

    await this.mailService.sendEmail({
      to: this.adminEmail,
      subject,
      html,
    });

    this.logger.log(`Admin notification sent for ${jobType} job ${jobId}`);
  }

  private async sendSlackNotification(
    jobType: string,
    jobId: string | undefined,
    jobData: CriticalJobData | undefined,
    reason: string,
  ) {
    const summary = [
      '🚨 *FINAL FAILURE*',
      `*Queue:* ${jobType}`,
      `*Job ID:* ${jobId || 'Unknown'}`,
      `*Failure Reason:* ${reason}`,
    ].join('\n');

    const payloadBody =
      jobData && Object.keys(jobData).length > 0
        ? `\n*Job Data:*\n\`\`\`${JSON.stringify(jobData).slice(0, 500)}\`\`\``
        : '';

    try {
      await this.slackNotificationService.notify(
        `${summary}${payloadBody}`,
        this.slackChannel,
      );
    } catch (err) {
      this.logger.warn(`Slack notification error: ${(err as Error).message}`);
    }
  }

  /**
   * Identify the affected user from the job payload and email them.
   *  - Payout jobs carry `payoutId` → resolved via the Payout's user relation.
   *  - Clip generation / posting jobs carry `userId` → resolved directly.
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
        <p>Dear ${user.name || 'User'},</p>
        <p>We were unable to complete your ${jobType.toLowerCase()} request after several attempts.</p>
        <p><strong>Reference:</strong> ${reference}</p>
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
        `Failed to send user notification for ${jobType} (user ${userId})`,
        err,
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
        <p>Dear ${payout.user.name || 'User'},</p>
        <p>We encountered an issue processing your payout request (ID: ${payoutId}).</p>
        <p><strong>Amount:</strong> ${payout.amount} ${payout.currency}</p>
        <p><strong>Status:</strong> ${payout.status}</p>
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
        `Failed to send user notification for payout ${payoutId}`,
        err,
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
