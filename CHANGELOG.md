# Changelog

All notable changes to the ClipCash Backend (`clips-backend`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

For full details on our SemVer strategy, breaking-change deprecation protocol, and release workflow, see [docs/versioning.md](docs/versioning.md).

## [Unreleased]

### Added
- BullMQ queue monitoring, health checks, and failed job alerting.
- Soroban smart contract integration, upgradeability, and event indexing documentation.
- Standardized API versioning, OpenAPI/Swagger export, and rate limiting guides.

### Changed
- Improved queue architecture, retry backoff configuration, and graceful shutdown handling.

### Fixed
- Enhanced DTO validation, error code standardization, and soft-delete query safety.

## [0.0.1] - Initial Release

### Added
- Core NestJS application setup with Prisma ORM, PostgreSQL, and Redis/BullMQ.
- Authentication, clips, videos, earnings, payouts, and wallet integration modules.
