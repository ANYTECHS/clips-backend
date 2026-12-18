import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';
import { URL } from 'url';
import { scrubText } from '../queue-dashboard/job-failure-alert.util';

const REQUEST_TIMEOUT_MS = 5000;

/**
 * Sends a plain-text payload to a Slack Incoming Webhook (#1260).
 *
 * Configuration is read from the environment on every call:
 *  - `SLACK_WEBHOOK_URL` — the webhook. Optional: when unset the call is a
 *    logged no-op so Slack stays an optional integration.
 *  - `SLACK_CHANNEL` / `SLACK_DEFAULT_CHANNEL` — optional channel override.
 *  - `SLACK_WEBHOOK_ALLOWED_HOSTS` — optional comma-separated extra hostnames
 *    (e.g. a Slack-compatible proxy). By default only `hooks.slack.com` is allowed.
 *
 * The webhook URL is a secret. It is never logged, never included in thrown
 * errors, and only `https:` URLs on an allowed host are used, so a
 * misconfigured value cannot turn alerts into requests to arbitrary hosts.
 */
@Injectable()
export class SlackNotificationService {
  private readonly logger = new Logger(SlackNotificationService.name);

  private get webhookUrl(): string | undefined {
    const value = process.env.SLACK_WEBHOOK_URL?.trim();
    return value ? value : undefined;
  }

  private get targetChannel(): string | undefined {
    return process.env.SLACK_CHANNEL || process.env.SLACK_DEFAULT_CHANNEL || undefined;
  }

  /** True when a webhook URL is configured (does not validate it). */
  isConfigured(): boolean {
    return !!this.webhookUrl;
  }

  private allowedHosts(): string[] {
    const extra = (process.env.SLACK_WEBHOOK_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    return ['hooks.slack.com', ...extra];
  }

  /** Parse and validate the webhook URL; returns null (and warns) when unusable. */
  private resolveUrl(): URL | null {
    const raw = this.webhookUrl;
    if (!raw) return null;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      this.logger.warn('SLACK_WEBHOOK_URL is not a valid URL – Slack notification skipped');
      return null;
    }
    if (url.protocol !== 'https:' || !this.allowedHosts().includes(url.hostname.toLowerCase())) {
      this.logger.warn(
        'SLACK_WEBHOOK_URL must be an https URL on an allowed host – Slack notification skipped',
      );
      return null;
    }
    return url;
  }

  /**
   * Sends a message to Slack.
   * @param message The plain-text message that will appear in the channel.
   * @param channel Optional override for the target Slack channel.
   * @returns `true` when Slack accepted the message, `false` when skipped
   *          because Slack is not (validly) configured.
   * @throws when the request fails, times out or Slack answers non-2xx. The
   *         error message never contains the webhook URL.
   */
  async notify(message: string, channel?: string): Promise<boolean> {
    if (!this.webhookUrl) {
      this.logger.warn('SLACK_WEBHOOK_URL not set – Slack notification skipped');
      return false;
    }
    const url = this.resolveUrl();
    if (!url) return false;

    const target = channel || this.targetChannel;
    const payload = JSON.stringify({
      text: scrubText(message),
      ...(target ? { channel: target } : {}),
    });

    const options: https.RequestOptions = {
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      method: 'POST',
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    };

    await new Promise<void>((resolve, reject) => {
      const req = https.request(options, (res) => {
        // Drain the body to free the socket; Slack's reply is just "ok".
        res.on('data', () => {});
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status >= 200 && status < 300) {
            resolve();
          } else {
            reject(new Error(`Slack webhook responded with HTTP ${status}`));
          }
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error(`Slack webhook request timed out after ${REQUEST_TIMEOUT_MS}ms`));
      });
      req.on('error', (err) => {
        // Re-wrap so no URL/host details from the underlying error leak out.
        reject(new Error(`Failed to send Slack notification: ${(err as NodeJS.ErrnoException).code ?? err.message}`));
      });

      req.write(payload);
      req.end();
    });
    return true;
  }
}
