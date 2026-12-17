import { Module } from '@nestjs/common';
import { EarningsService } from './earnings.service';
import { EarningsCacheService } from './earnings-cache.service';
import { EarningsAggregationService } from './earnings-aggregation.service';
import { EarningsExportService } from './earnings-export.service';
import { EarningsController } from './earnings.controller';
import { AdminEarningsController } from './admin-earnings.controller';
import { AnomalyDetectionService } from './anomaly-detection.service';
import { AnomalyDetectionProcessor } from './anomaly-detection.processor';
import { EarningsGateway } from './earnings.gateway';
import { EarningsGatewayModule } from './earnings.gateway.module';
import { LeaderboardService } from './leaderboard.service';
import { EarningsMetricsService } from './earnings-metrics.service';
import { CurrencyConversionService } from './currency-conversion.service';
import { PayoutSummaryService } from './payout-summary.service';
import { MonthlyEarningsCronService } from './monthly-earnings-cron.service';
import { TaxReportExportService } from './tax-report-export.service';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { ConfigModule } from '../config/config.module';
import { CommonModule } from '../common/common.module';
import { AuthModule } from '../auth/auth.module';
import { DailyEarningsModule } from './daily-earnings.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    ConfigModule,
    CommonModule,
    AuthModule,
    EarningsGatewayModule,
    DailyEarningsModule,
  ],
  controllers: [EarningsController, AdminEarningsController],
  providers: [
    EarningsCacheService,
    EarningsService,
    EarningsAggregationService,
    EarningsExportService,
    PayoutSummaryService,
    AnomalyDetectionService,
    AnomalyDetectionProcessor,
    LeaderboardService,
    CurrencyConversionService,
    EarningsMetricsService,
    TaxReportExportService,
    MonthlyEarningsCronService,
  ],
  exports: [
    EarningsCacheService,
    EarningsService,
    EarningsAggregationService,
    EarningsExportService,
    PayoutSummaryService,
    EarningsMetricsService,
    AnomalyDetectionService,
    LeaderboardService,
    EarningsGateway,
  ],
})
export class EarningsModule {}
