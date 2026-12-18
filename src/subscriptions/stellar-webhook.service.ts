import {
  Injectable,
  Logger,
  OnModuleDestroy,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { Horizon } from '@stellar/stellar-sdk';
import * as crypto from 'crypto';
import { StellarPaymentService } from './stellar-payment.service';
import { StellarService } from '../stellar/stellar.service';

@Injectable()
export class StellarWebhookService implements OnModuleDestroy {
  private readonly logger = new Logger(StellarWebhookService.name);
  private horizon: Horizon.Server;
  private streamClose?: () => void;
  private pollTimer?: ReturnType<typeof setInterval>;
  private cursor = 'now';

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly stellarPaymentService: StellarPaymentService,
    private readonly stellarService: StellarService,
  ) {
    this.horizon = new Horizon.Server(this.stellarService.horizonUrl);
  }

  onModuleDestroy(): void {
    this.stopTransactionListener();
  }

  stopTransactionListener(): void {
    this.streamClose?.();
    this.streamClose = undefined;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  /**
   * Start listening for Stellar transactions
   */
  async startTransactionListener(): Promise<void> {
    try {
      const stellarWalletAddress = this.configService.get<string>(
        'STELLAR_WALLET_ADDRESS',
      );
      if (!stellarWalletAddress) {
        this.logger.warn(
          'STELLAR_WALLET_ADDRESS not configured, not starting transaction listener',
        );
        return;
      }

      this.logger.log('Starting Stellar transaction listener...');

      // Close any existing stream before opening a new one
      this.streamClose?.();

      // Horizon .stream() returns a synchronous close function () => void
      this.streamClose = this.horizon
        .transactions()
        .forAccount(stellarWalletAddress)
        .cursor(this.cursor)
        .stream({
          onmessage: (transaction) => {
            void this.handleTransaction(transaction);
          },
          onerror: (error) => {
            this.logger.error('Stream error — falling back to polling:', error);
            this.streamClose?.();
            this.streamClose = undefined;
            this.startPollingFallback(stellarWalletAddress);
          },
        });
    } catch (error) {
      this.logger.error('Error setting up Stellar webhook listener:', error);
    }
  }

  private startPollingFallback(stellarWalletAddress: string): void {
    if (this.pollTimer) {
      return;
    }
    const pollIntervalMs = Number(
      this.configService.get<string>('STELLAR_POLL_INTERVAL_MS') ?? '10000',
    );
    const interval = Number.isFinite(pollIntervalMs) && pollIntervalMs > 0
      ? pollIntervalMs
      : 10000;

    this.logger.log(`Starting Stellar transaction polling fallback (${interval}ms)`);
    this.pollTimer = setInterval(() => {
      void this.pollTransactions(stellarWalletAddress);
    }, interval);
  }

  private async pollTransactions(stellarWalletAddress: string): Promise<void> {
    try {
      const page = await this.horizon
        .transactions()
        .forAccount(stellarWalletAddress)
        .cursor(this.cursor)
        .order('asc')
        .limit(50)
        .call();

      for (const tx of page.records) {
        await this.handleTransaction(tx);
      }
    } catch (error) {
      this.logger.error('Error polling Stellar transactions:', error);
    }
  }

  /**
   * Handle incoming Stellar transaction
   */
  private async handleTransaction(transaction: any): Promise<void> {
    try {
      if (transaction?.paging_token) {
        this.cursor = transaction.paging_token;
      }

      if (transaction?.successful === false) {
        this.logger.warn(
          `Skipping unsuccessful Stellar transaction: ${transaction?.hash ?? 'unknown'}`,
        );
        return;
      }

      const memo =
        typeof transaction?.memo === 'string' ? transaction.memo.trim() : '';
      if (!memo) {
        return;
      }

      // Fetch operations for the transaction
      const operationsPage = await transaction.operations().call();
      const operations = operationsPage.records;

      // Look for payment operations
      const paymentOperations = operations.filter(
        (op: any) => op.type === 'payment',
      );

      for (const payment of paymentOperations) {
        await this.processPayment(payment, transaction, memo);
      }
    } catch (error) {
      this.logger.error('Error handling transaction:', error);
    }
  }

  /**
   * Process payment from transaction
   */
  private async processPayment(
    payment: any,
    transaction: any,
    memo: string,
  ): Promise<void> {
    try {
      const assetCode =
        payment.asset_type === 'native' ? 'XLM' : payment.asset_code;

      // Use the StellarPaymentService to process detected payment with full asset & destination verification
      const processed = await this.stellarPaymentService.processDetectedPayment(
        {
          memo,
          amount: parseFloat(payment.amount),
          transactionId: transaction.hash,
          assetType: payment.asset_type,
          assetCode,
          assetIssuer: payment.asset_issuer,
          destination: payment.to ?? payment.destination,
          senderAddress: payment.from,
        },
      );

      if (processed) {
        this.logger.log(
          `Payment processed and subscription activated for memo: ${memo} (${assetCode})`,
        );
      }
    } catch (error) {
      this.logger.error('Error processing payment:', error);
    }
  }

  /**
   * Verify webhook signature using HMAC-SHA256 with constant-time comparison
   * @param payload - Raw request body
   * @param signature - Signature from X-Webhook-Signature header (hex encoded)
   * @returns boolean indicating if signature is valid
   * @throws UnauthorizedException if WEBHOOK_SECRET is not configured
   */
  verifyWebhookSignature(payload: string | Buffer, signature: string): boolean {
    const secret = this.configService.get<string>('WEBHOOK_SECRET');

    if (!secret) {
      this.logger.error('WEBHOOK_SECRET not configured');
      throw new UnauthorizedException('Webhook secret not configured');
    }

    if (!signature) {
      this.logger.warn('Missing webhook signature');
      return false;
    }

    // Compute expected signature
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    // Constant-time comparison to prevent timing attacks
    try {
      return crypto.timingSafeEqual(
        Buffer.from(signature, 'hex'),
        Buffer.from(expectedSignature, 'hex'),
      );
    } catch (error) {
      // Signature lengths don't match or other error
      this.logger.warn(
        'Signature verification failed - length mismatch or invalid format',
      );
      return false;
    }
  }

  /**
   * Check if webhook has already been processed (idempotency)
   * @param transactionId - Stellar transaction hash
   * @returns boolean indicating if webhook was already processed
   */
  async isDuplicateWebhook(transactionId: string): Promise<boolean> {
    try {
      const existing = await this.prisma.stellarWebhookLog.findUnique({
        where: { transactionId },
      });
      return !!existing;
    } catch (error) {
      this.logger.error(`Error checking duplicate webhook: ${error.message}`);
      // If we can't check, assume not duplicate to avoid blocking valid payments
      return false;
    }
  }

  /**
   * Log processed webhook for idempotency
   * @param transactionId - Stellar transaction hash
   * @param payload - Webhook payload for audit
   */
  async logWebhookDelivery(transactionId: string, payload: any): Promise<void> {
    try {
      await this.prisma.stellarWebhookLog.create({
        data: {
          transactionId,
          payload: JSON.stringify(payload),
          processedAt: new Date(),
        },
      });
    } catch (error) {
      // Log but don't throw - duplicate key exception is expected for retries
      if (error.code === 'P2002') {
        this.logger.debug(`Webhook ${transactionId} already logged`);
      } else {
        this.logger.error(`Error logging webhook: ${error.message}`);
      }
    }
  }

  /**
   * Process incoming webhook with full verification and idempotency
   * @param payload - Raw webhook payload
   * @param signature - X-Webhook-Signature header value
   * @throws UnauthorizedException for invalid signature
   * @throws BadRequestException for duplicate or invalid webhooks
   */
  async processWebhook(
    payload: string | Buffer,
    signature: string,
  ): Promise<{ success: boolean; message: string }> {
    // Verify signature
    const isValidSignature = this.verifyWebhookSignature(payload, signature);
    if (!isValidSignature) {
      this.logger.warn('Invalid webhook signature');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    // Parse payload
    let webhookData: any;
    try {
      webhookData = JSON.parse(payload.toString());
    } catch (error) {
      this.logger.error('Invalid webhook payload format');
      throw new BadRequestException('Invalid JSON payload');
    }

    // Validate required fields
    const transactionId = webhookData.transaction_hash || webhookData.hash;
    if (!transactionId) {
      this.logger.error('Missing transaction hash in webhook payload');
      throw new BadRequestException('Missing transaction hash');
    }

    // Check for duplicates
    const isDuplicate = await this.isDuplicateWebhook(transactionId);
    if (isDuplicate) {
      this.logger.log(
        `Duplicate webhook received for transaction: ${transactionId}`,
      );
      return {
        success: true,
        message: 'Duplicate webhook - already processed',
      };
    }

    // Process the webhook by verifying the full transaction on Horizon first
    // so transient Horizon errors remain retryable.
    try {
      const transaction = await this.horizon
        .transactions()
        .transaction(transactionId)
        .call();

      if ((transaction as { successful?: boolean }).successful === false) {
        throw new BadRequestException(
          `Transaction ${transactionId} failed on-chain`,
        );
      }

      await this.handleTransaction(transaction);
      await this.logWebhookDelivery(transactionId, webhookData);
      this.logger.log(
        `Webhook processed successfully for transaction: ${transactionId}`,
      );
      return { success: true, message: 'Webhook processed successfully' };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Error processing webhook: ${error.message}`);
      throw new BadRequestException(
        `Webhook processing failed: ${error.message}`,
      );
    }
  }
}
