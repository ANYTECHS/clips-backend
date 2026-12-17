# Changelog

All notable changes to the ClipCash backend are documented here.

This project follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).  
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

### Added
- Store payout method details securely with encrypted field storage.
- Track clip generation job progress via BullMQ job metadata.
- Queue metrics collection and monitoring endpoint (`GET /queue/metrics`).
- Fiat vs. crypto payout split logic with per-destination routing.
- Payout request endpoint with `CreatePayoutRequestDto` validation.
- Rate limiting on queue job creation (per-user Redis bucket, `Retry-After` header).
- Priority support for urgent queue jobs.
- NFT mint queue isolation with graceful worker shutdown.

### Fixed
- Monthly earnings summary cron now deduplicated and UTC-safe.

---

## [0.9.0] - 2026-11-21

### Added
- Earnings management: partial withdrawals, downloadable receipts, soft-delete, and public earnings leaderboard.
- Redis caching for earnings totals with payout-event invalidation.
- Monthly earnings summary cron job (`GET /earnings/monthly`).
- Input validation for video uploads, YouTube URLs, clip generation settings, and clip update DTOs.
- Input validation for currency codes and subscription plan DTOs (#1371, #1372).
- Username uniqueness check, pagination, sorting, and video upload metadata validation.
- Platform, schedule, Stellar address, and wallet connection validation.
- Soroban contract info, fee estimation, NFT freezing, and test helpers.
- Contract Pause with Timelock (24 h delay before effect).
- Soroban: user token view, total supply, royalty claims, and in-place contract upgrades.
- NFT minting: signed mint authorization, per-wallet cooldown, custom errors, and approval revocation.
- Soroban: pause reason, burn with royalty refund, standards compliance, and gas benchmarks.
- Prisma and BullMQ integration tests.
- API validation integration tests and payout request E2E coverage.
- Stellar wallet connection E2E coverage.
- Reusable Cloudinary upload mock and BullMQ clip processor test coverage.

### Changed
- `versioning.md` moved to `docs/versioning.md` and expanded with full SemVer strategy.

---

## [0.8.0] - 2026-10-22

### Added
- Soroban: NFT transfer preparation with royalty enforcement and event emission (#1164).
- Soroban: transaction fee estimation helper for mint and transfer (#1091).
- Contract metadata view endpoint (`GET /soroban/contract/info`).
- Wallet balance service with balance checks before mint/payout.
- NFT metadata structure expanded with clip-specific attributes.
- Payout confirmation tracking and on-chain verification.
- `@clipcash/shared` utility module extracted for reuse across modules (#1233).
- Soft-delete implementation documented and deployed for payouts, earnings, and clips.
- Standardized `ApiResponseDto` envelope across all controllers.
- Prisma query consolidation and BullMQ error handling standardization (#1235, #1237).
- Comprehensive Swagger documentation for auth, users, videos, NFTs, and payout endpoints.
- Passwordless magic-link request and verify endpoint documentation (#1143).
- Password strength requirements and score documentation (#1142).
- Deployment guide expanded (Docker, PM2, database migrations, Redis config, Stellar network switching).

### Changed
- Payout validation logic separated from processing service (#1231).
- `VideoService` split into smaller focused helper methods; response DTOs standardized.
- Soroban burning: royalty refund is now applied before token destruction.

### Fixed
- Auth: removed OAuth tokens from server responses; `Public()` guard bypass closed.
- NFT: prevented double minting of clips already in `minted` status.
- NFT: restored IPFS metadata upload and mint transaction preparation in `NftMintService`.
- Payouts: Horizon-based on-chain status query for Stellar payouts documented.
- CI: repaired flaky e2e suites caused by `AppModule` and DI drift.

### Security
- Rate limiting batch hardened across all public and auth endpoints.
- Request validation and input sanitization applied globally (#1121–#1123, #1140).
- Secure CORS policy with `ALLOWED_ORIGINS` env configuration.

---

## [0.7.0] - 2026-09-30

### Added
- Earnings: CSV export, platform breakdown with filtering, anomaly detection, and WebSocket real-time updates.
- Earnings: multi-currency support (`USD`, `EUR`, `GBP`, `XLM`, `USDC`) with `CurrencyService`.
- Payout: bulk payouts, split-payout endpoint, partial withdrawal, retry strategy, and leaderboard.
- Payout: approval workflow with review status and on-chain status tracking.
- NFT: dedicated async mint queue with deduplication and status tracking (#974).
- NFT: `ClipCash`-specific on-chain metadata, batch minting, custom token URI updates.
- NFT: operator approvals (`set_approval_for_all` / `is_approved_for_all`).
- NFT: emergency withdraw with 24 h timelock for stuck XLM.
- NFT: optimized contract storage using `contracttype` enum keys.
- NFT: Soroban admin config, safe royalty math, and event indexer.
- Queue: dead-letter queue inspection and replay endpoint (#901).
- Queue: per-user Redis rate limiting on job creation with `Retry-After` (#900).
- Queue: BullMQ health check endpoint and worker scaling configuration.
- Blockchain: Soroban event indexing and contract upgrade orchestration.
- Blockchain: custom error handling (#1056) and contract standards review (#1064).
- Testing: full clip generation pipeline E2E test (#1009), `NftMintService` unit tests (#1008), Stellar SDK mock expansion (#1011).
- Testing: 80 %+ coverage milestone for core modules (#1026), load testing, Pact contract suite, soft-delete test suite.
- Swagger: standard error schemas, payment/payout docs, NFT mint/royalty/ownership/metadata (#928–#935).

### Changed
- Payout validation separated from processing (#883).
- `StellarPaymentListener` subscription claim logic refactored for idempotency.
- BullMQ processors: improved error handling and fallback strategy.

### Fixed
- Earnings: mixed-currency calculations prevented via strict currency isolation.
- Earnings: monthly summary cron deduplicated with UTC normalization.
- Payouts: secure rotation of payout-method secrets with 401/403 documentation.
- Payouts: reliable retry for failed crypto transfers with exponential backoff.
- NFT: clean rewrite of mint-queue dedup helpers (#923).
- Soroban: checked arithmetic for royalty overflow protection.
- CI: Pact contract suite made deterministic.

---

## [0.6.0] - 2026-08-31

### Added
- Clips: bulk delete endpoint for rejected clips (#739).
- Clips: single-clip regenerate endpoint (`POST /clips/:id/regenerate`, #734).
- Clips: auto-generate caption placeholder from title (#743).
- Clips: NFT mint-status tracking field on `Clip` model.
- Videos: direct multipart file upload (`POST /videos/upload`, #741).
- Videos: `processingStats` enriched with AI and performance metadata (#731).
- Videos: job timeout and cancellation for long-running BullMQ jobs (#735).
- Videos: real-time progress tracking via WebSocket / BullMQ events (#738).
- Videos: `ffprobe` metadata extraction on upload (#745).
- FFmpeg: detailed stderr capture and clip duration fix via `ffprobe` (#740, #742).
- NFT: royalty BPS configuration per clip (#747).
- NFT: IPFS metadata upload before minting (#748).
- NFT: Soroban mint XDR preparation (#749).
- NFT: mint access control — ownership check and signature verification (#635).
- NFT: transfer with royalty enforcement on-chain (#634).
- NFT: Soroban deployment scripts and contract info endpoint (#636).
- NFT: collection name/symbol admin updates (#679), storage optimization (#677).
- NFT: `GET /nfts/:id/exists` token existence check (#688).
- NFT: `GET /wallets/:address/nfts` with pagination (#673).
- NFT: `get_clip_id()` on-chain retrieval (#674).
- NFT: paginated user token query (#704).
- NFT: royalty recipient update, deployment verification, gas stats, one-time metadata update (#672, #683, #684, #686).
- Wallets: Stellar connection endpoint and service.
- Wallets: multi-chain wallet support with chain-aware `publicKey` validation (#762).
- Wallets: wallet balance check before minting (#759).
- Earnings: Redis cache for earnings totals (#780).
- Earnings: platform breakdown filtering and conversion (#778).
- Payouts: max payout limit validation via `PayoutLimitsService`.
- Payouts: payout receipt generation with database storage.
- Stellar: Stellar token-based subscription payments (#751).
- Stellar: Stellar payment listener for subscription claims (#755, #757).
- Stellar: network-aware Horizon config and payout threshold configuration.
- Security: device fingerprinting and brute-force protection.
- Security: audit logging and response header hardening.
- Security: `Helmet` middleware (XSS, clickjacking, MIME sniffing protection).
- Soroban: royalty accumulation and claim endpoint.
- Soroban: contract version constant and `version()` view function.
- Soroban: Node.js backend mint example script.
- Docs: contribution bounty labels guide (#869).
- Docs: queue-flows and testing-strategy documentation.

### Changed
- `EarningsService` extracted into dedicated module with Prisma transaction support.
- `VideoService` refactored with logging standards (#852, #863–#865).
- API response standardized with shared envelope DTO.

### Fixed
- NFT: missing `RedisModule` import in `NftModule` for royalty query (#750).
- Soroban: corrupted merge in `nft-contract` and `nft.controller.ts`.
- CI: flaky payout process unit and rate-limit default-case tests removed.

### Security
- Secure `httpOnly` cookie support for JWT access tokens.
- Stricter auth rate limits on login and signup endpoints.

---

## [0.5.0] - 2026-07-29

### Added
- NFT: Soroban batch minting and standard ownership/balance view functions (#83).
- NFT: on-chain event emission for mint, transfer, and royalty actions.
- NFT: multi-royalty recipient support (#83).
- NFT: NFT clip blacklist for malicious content.
- NFT: `calculate_royalty` helper and fee estimation endpoint (#680).
- NFT: contract version constant and `version()` view function (#674).
- Wallets: `GET /wallets/:address/balance` endpoint (#84).
- Wallets: multi-chain wallet model, Stellar set as default (#87).
- Wallets: wallet disconnect endpoint, scoped payout guard.
- Stellar: on-chain royalty query endpoint.
- Stellar: `GET /subscriptions` Stellar token-based subscription payments (#567).
- Soroban: Soroban SDK integration for wallet validation.
- Soroban: prepare-mint service skeleton.
- Soroban: bonding curve protocol fee on buy/sell.
- Security: CSRF protection for state-changing endpoints.
- Security: global rate limiting on all public and auth endpoints.
- Security: AES-256-GCM encryption for sensitive `UserPlatform` fields.
- Security: wallet address masking in API responses.
- Docs: Swagger documentation for NFT mint, royalty, ownership, and metadata (#556).
- Docs: Swagger documentation for payout APIs (#559).
- Docs: Swagger documentation for auth endpoints (#554).
- Docs: DTO examples across API endpoints (#560).

### Changed
- Wallet model updated to support multiple blockchain chains.
- Payout guard scoped to wallet-level to prevent premature disconnection.

### Security
- `httpOnly` cookie support for JWT.
- Wallet address masked in all API responses.
- CSRF tokens required for `POST`, `PUT`, `PATCH`, `DELETE`.

---

## [0.4.0] - 2026-06-30

### Added
- Auth: Google OAuth strategy and controller integration.
- Auth: email verification flow with token management and JWT integration.
- Auth: passwordless magic-link endpoints.
- Auth: CORS configured with dynamic `ALLOWED_ORIGINS` from environment.
- Clips: bulk rejected-clip deletion endpoint.
- Clips: virality scoring (AI engagement score per clip).
- Clips: video metadata extraction on upload.
- Queue: dead-letter queue monitoring endpoints.
- Docs: comprehensive authentication Swagger documentation.

### Fixed
- Clip duration calculation corrected via `ffprobe` output-file probing.
- FFmpeg stderr captured and logged for debugging.
- Cloudinary upload failure handling improved with graceful error responses.

### Security
- `Helmet` middleware configured for security headers.
- Bulk auth hardening for token storage and rotation.

---

## [0.3.0] - 2026-05-31

### Added
- Prisma schema setup with PostgreSQL and all core models (`User`, `Video`, `Clip`, `Wallet`, `Payout`, `Earnings`).
- Auth guards and custom decorators protecting all dashboard and API routes.
- Cloudinary upload integration with retry logic for clip delivery.
- Claude API stub for AI-powered smart timestamp detection.
- Password strength validation using `zxcvbn`.
- BullMQ clip generation job processor with timeout and cancellation support.
- WebSocket / BullMQ real-time video processing progress events.
- `processingStats` JSON enriched with AI and performance metadata.
- `targetPlatforms` JSON validation and normalization.

### Fixed
- Missing TypeScript import types for dependencies resolved.
- Auth guards applied consistently across protected routes.

---

## [0.2.0] - 2026-04-29

### Added
- NestJS application scaffold with module structure.
- Core modules: `AuthModule`, `VideosModule`, `ClipsModule`.
- JWT authentication and refresh token strategy.
- BullMQ queue configuration with Redis.
- Initial Prisma schema draft.
- Docker Compose setup for PostgreSQL and Redis.
- README with ClipCash product overview.

---

## [0.1.0] - 2026-03-02

### Added
- Initial repository and NestJS backend setup.
- Project README with ClipCash overview and feature descriptions.

---

[Unreleased]: https://github.com/ANYTECHS/clips-backend/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/ANYTECHS/clips-backend/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/ANYTECHS/clips-backend/releases/tag/v0.1.0
