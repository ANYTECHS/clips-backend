import { ApiProperty } from '@nestjs/swagger';

/** Delivery outcome of one alert channel. */
export type AlertChannelStatus = 'sent' | 'skipped' | 'failed';

/**
 * Response of `POST /admin/queues/alerts/test`. Only per-channel outcomes are
 * returned — never webhook URLs, recipients, stack traces or error details
 * (those go to the server log, already sanitised).
 */
export class AlertTestResponseDto {
  @ApiProperty({
    enum: ['sent', 'skipped', 'failed'],
    example: 'sent',
    description:
      'Admin email: `sent` if at least one admin recipient was emailed, `skipped` if ADMIN_ALERT_EMAIL/ADMIN_EMAIL is not configured, `failed` if every delivery failed.',
  })
  email: AlertChannelStatus;

  @ApiProperty({
    enum: ['sent', 'skipped', 'failed'],
    example: 'skipped',
    description:
      'Slack: `sent` when the webhook accepted the message, `skipped` when SLACK_WEBHOOK_URL is not configured (or not a valid allowed https URL), `failed` on timeout or a non-2xx response.',
  })
  slack: AlertChannelStatus;
}
