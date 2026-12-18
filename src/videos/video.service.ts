import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import {
  ViralMoment,
  validateAndFetchVideo,
  extractVideoMetadata,
  updateVideoProcessingStats,
  detectMomentsWithClaude,
  normalizeMoments,
  fallbackFixedChunks,
  computeAverageClipDuration,
} from './helpers';

type ProcessingStatsBase = {
  durationSec: number;
  inputQuality: string;
  momentsFound: number;
  clipsGenerated: number;
  timeTakenMs: number;
};

type AiDetectionResult = {
  moments: ViralMoment[];
  provider: string;
  usage?: { inputTokens?: number; outputTokens?: number };
};

/**
 * Orchestrates viral-moment detection for a video.
 * Validation, metadata extraction, AI detection, and status updates are split
 * into focused helpers to keep orchestration readable and maintainable.
 */
@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async detectViralTimestamps(videoId: number): Promise<ViralMoment[]> {
    const startTime = Date.now();
    let durationSec = 0;
    let inputQuality = 'unknown';
    let momentsFound = 0;
    let clipsGenerated = 0;

    try {
      const video = await this.validateVideo(videoId);
      const metadata = await this.extractMetadata(video);
      durationSec = metadata.durationSec;
      inputQuality = metadata.inputQuality;

      const detection = await this.detectMoments(video.sourceUrl, durationSec);
      const normalized = this.normalizeDetectedMoments(detection.moments, durationSec);
      momentsFound = detection.moments.length;
      clipsGenerated = normalized.length;

      await this.updateStatusOnSuccess(videoId, {
        ...this.buildBaseStats(startTime, {
          durationSec,
          inputQuality,
          momentsFound,
          clipsGenerated,
        }),
        moments: normalized,
        provider: detection.provider,
        usage: detection.usage,
      });

      return normalized;
    } catch (e: any) {
      await this.updateStatusOnFailure(videoId, {
        ...this.buildBaseStats(startTime, {
          durationSec,
          inputQuality,
          momentsFound,
          clipsGenerated,
        }),
        error: String(e?.message ?? e),
      });
      throw e;
    }
  }

  /** Validation logic. */
  private async validateVideo(videoId: number) {
    return validateAndFetchVideo(this.prisma, videoId);
  }

  /** Metadata extraction logic. */
  private async extractMetadata(video: { sourceUrl: string }) {
    return extractVideoMetadata(video, this.logger);
  }

  /** Processing helper: AI detection with fallback chunking. */
  private async runAiDetection(sourceUrl: string, durationSec: number): Promise<AiDetectionResult> {
    const aiResult = await detectMomentsWithClaude(this.config, sourceUrl);
    let moments: ViralMoment[] = aiResult.moments;
    let provider = aiResult.provider;

    if (!moments) {
      moments = fallbackFixedChunks(durationSec);
      provider = 'fallback-fixed-chunks';
    }

    return { moments, provider, usage: aiResult.usage };
  }

  private async detectMoments(sourceUrl: string, durationSec: number): Promise<AiDetectionResult> {
    return this.runAiDetection(sourceUrl, durationSec);
  }

  private normalizeDetectedMoments(moments: ViralMoment[], durationSec: number): ViralMoment[] {
    return normalizeMoments(moments, durationSec);
  }

  private buildBaseStats(
    startTime: number,
    stats: Omit<ProcessingStatsBase, 'timeTakenMs'>,
  ): ProcessingStatsBase {
    return {
      ...stats,
      timeTakenMs: Date.now() - startTime,
    };
  }

  /** Status update logic (success). */
  private async updateStatusOnSuccess(
    videoId: number,
    stats: ProcessingStatsBase & {
      moments: ViralMoment[];
      provider: string;
      usage?: { inputTokens?: number; outputTokens?: number };
    },
  ): Promise<void> {
    await this.persistProcessingStats(videoId, {
      momentsFound: stats.momentsFound,
      inputQuality: stats.inputQuality,
      durationSec: stats.durationSec,
      clipsGenerated: stats.clipsGenerated,
      timeTakenMs: stats.timeTakenMs,
      avgDurationSec: computeAverageClipDuration(stats.moments),
      moments: stats.moments,
    });

    this.logUsage(videoId, stats.provider, stats.usage);
  }

  /** Status update logic (failure). */
  private async updateStatusOnFailure(
    videoId: number,
    stats: ProcessingStatsBase & { error: string },
  ): Promise<void> {
    try {
      await this.persistProcessingStats(videoId, {
        momentsFound: stats.momentsFound,
        inputQuality: stats.inputQuality,
        durationSec: stats.durationSec,
        clipsGenerated: stats.clipsGenerated,
        timeTakenMs: stats.timeTakenMs,
        error: stats.error,
      });
    } catch (updateError) {
      this.logger.error(`Failed to update processingStats on error: ${updateError}`);
    }
  }

  private async persistProcessingStats(
    videoId: number,
    stats: {
      momentsFound: number;
      inputQuality: string;
      durationSec: number;
      clipsGenerated: number;
      timeTakenMs: number;
      avgDurationSec?: number;
      error?: string;
      moments?: ViralMoment[];
    },
  ): Promise<void> {
    await updateVideoProcessingStats(this.prisma, videoId, stats);
  }

  private logUsage(
    videoId: number,
    provider: string,
    usage?: { inputTokens?: number; outputTokens?: number },
  ) {
    const model = this.config.get<string>('ANTHROPIC_MODEL') || 'claude-4.1';

    if (usage?.inputTokens || usage?.outputTokens) {
      this.logger.log(
        `ai_usage videoId=${videoId} provider=${provider} model=${model} input_tokens=${usage?.inputTokens ?? 0} output_tokens=${usage?.outputTokens ?? 0}`,
      );
    } else {
      this.logger.log(`ai_usage videoId=${videoId} provider=${provider} model=${model}`);
    }
  }
}
