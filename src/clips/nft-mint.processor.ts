import { Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Processor, WorkerHost, OnWorkerEvent, InjectQueue } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { NFT_MINT_QUEUE } from './nft-mint.queue';
import { NftMintService } from './nft-mint.service';
import { MetricsService } from '../metrics/metrics.service';
import { GracefulShutdownService } from '../common/shutdown/graceful-shutdown.service';
import { getBullMQWorkerConfig } from '../config/bullmq.config';
import { handleFailedEvent, handleProcessingError } from '../queue/processor-error.handler';

export interface NftMintJob {
  clipId: number;
  walletAddress: string;
  userId: number;
  collectionId?: string;
  isSoulbound?: boolean;
  royaltyBps?: number;
  platformRoyaltyBps?: number;
  recipients?: Array<{ wallet: string; bps: number; label: string }>;
}

@Processor(NFT_MINT_QUEUE, {
  concurrency: getBullMQWorkerConfig(new ConfigService()).nftMintConcurrency,
})
export class NftMintProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(NftMintProcessor.name);

  constructor(
    private readonly nftMintService: NftMintService,
    private readonly metricsService: MetricsService,
    private readonly shutdownService: GracefulShutdownService,
    @Optional()
    @InjectQueue(NFT_MINT_QUEUE)
    private readonly queue?: Queue,
  ) {
    super();
  }

  onModuleInit(): void {
    this.shutdownService.register(this.worker);
    if (this.queue) {
      this.shutdownService.registerQueue(this.queue);
    }
  }

  async process(job: Job<NftMintJob>): Promise<{ xdr: string; clipId: number }> {
    const {
      clipId,
      walletAddress,
      collectionId,
      isSoulbound,
      royaltyBps,
      platformRoyaltyBps,
      recipients,
    } = job.data;
    this.logger.log(`Processing NFT mint job ${job.id} for clip ${clipId}`);

    const jobMetricId = `${NFT_MINT_QUEUE}:${job.id}`;
    this.metricsService.recordJobStart(jobMetricId);

    try {
      const hasOptions =
        royaltyBps !== undefined ||
        platformRoyaltyBps !== undefined ||
        (recipients !== undefined && recipients.length > 0);
      const result =
        isSoulbound !== undefined || hasOptions
          ? await this.nftMintService.prepareMintTx(
              clipId,
              walletAddress,
              collectionId,
              isSoulbound ?? false,
              hasOptions
                ? { royaltyBps, platformRoyaltyBps, recipients }
                : undefined,
            )
          : await this.nftMintService.prepareMintTx(
              clipId,
              walletAddress,
              ...(collectionId !== undefined ? [collectionId] : []),
            );
      this.metricsService.recordJobCompletion(jobMetricId, NFT_MINT_QUEUE, 'success');
      return { xdr: result.xdr, clipId };
    } catch (error) {
      handleProcessingError(
        this.logger,
        this.metricsService,
        NFT_MINT_QUEUE,
        job,
        jobMetricId,
        error,
      );
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<NftMintJob>, error: Error): void {
    // Standardized retry vs final logging + final_failure metric (Issue #1235).
    handleFailedEvent(this.logger, this.metricsService, NFT_MINT_QUEUE, job, error, 2000);
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job<NftMintJob>): void {
    this.logger.log(`NFT mint job ${job.id} completed for clip ${job.data.clipId}`);
  }
}
