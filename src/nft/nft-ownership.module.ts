import { Module } from '@nestjs/common';
import { CircuitBreakerModule } from '../common/circuit-breaker/circuit-breaker.module';
import { ConfigModule } from '../config/config.module';
import { StellarModule } from '../stellar/stellar.module';
import { StellarService } from '../stellar/stellar.service';
import { NftOwnershipService } from './nft-ownership.service';
import { NftOwnershipVerificationService } from './nft-ownership-verification.service';
import { NftOwnershipGuard } from './guards/nft-ownership.guard';
import { OwnershipService } from './ownership.service';
import {
  createDefaultOwnershipStrategy,
  NFT_OWNERSHIP_STRATEGY,
} from './strategies/nft-ownership-verification.factory';

@Module({
  imports: [StellarModule, CircuitBreakerModule, ConfigModule],
  providers: [
    {
      provide: NFT_OWNERSHIP_STRATEGY,
      inject: [StellarService],
      useFactory: (stellarService: StellarService) =>
        createDefaultOwnershipStrategy({
          rpcUrl: stellarService.rpcUrl,
          networkPassphrase: stellarService.networkPassphrase,
        }),
    },
    NftOwnershipService,
    NftOwnershipVerificationService,
    NftOwnershipGuard,
    OwnershipService,
  ],
  exports: [
    NFT_OWNERSHIP_STRATEGY,
    NftOwnershipService,
    NftOwnershipVerificationService,
    NftOwnershipGuard,
    OwnershipService,
  ],
})
export class NftOwnershipModule {}

