# BullMQ Worker Scaling & Concurrency Guide

Guidelines for configuring and scaling BullMQ workers across `development`, `staging`, and `production` environments (Issue #1262).

---

## 1. Environment-Specific Defaults

Worker concurrency defaults are resolved automatically from `NODE_ENV` via `getBullMQWorkerConfig()` in `src/config/bullmq.config.ts` and exposed through `ConfigService` (`src/config/config.service.ts`):

| Queue | Development (`NODE_ENV=development`) | Staging (`NODE_ENV=staging`) | Production (`NODE_ENV=production`) | Workload Profile |
| :--- | :---: | :---: | :---: | :--- |
| `clip-generation` | `1` | `2` | `4` | CPU & memory intensive (FFmpeg + Cloudinary) |
| `email-delivery` | `2` | `5` | `10` | I/O bound (SMTP / SendGrid) |
| `nft-mint` | `1` | `1` | `1` | Blockchain-serialized (Stellar Soroban sequence-number safety) |
| `clip-posting` | `2` | `10` | `15` | I/O bound (external social APIs) |
| `anomaly-detection` | `1` | `1` | `2` | Database read-heavy batch queries |
| `payout-retry` | `1` | `1` | `3` | Financial settlement & webhook retries |

---

## 2. Environment Variable Overrides

Every queue can be tuned independently without code changes:

- `BULLMQ_CLIP_GENERATION_CONCURRENCY` (valid range: `1–200`)
- `BULLMQ_EMAIL_DELIVERY_CONCURRENCY` (valid range: `1–50`)
- `BULLMQ_NFT_MINT_CONCURRENCY` (valid range: `1–200`, keep `1` per signing wallet)
- `BULLMQ_CLIP_POSTING_CONCURRENCY` (valid range: `1–100`)
- `BULLMQ_ANOMALY_DETECTION_CONCURRENCY` (valid range: `1–50`)
- `BULLMQ_PAYOUT_RETRY_CONCURRENCY` (valid range: `1–50`)
- `WORKER_CONCURRENCY` (optional global override applied to all queues)

`validateWorkerConfig()` validates all bounds at startup to prevent accidental resource exhaustion or SMTP/API rate-limit bans.

---

## 3. Scaling Recommendations

1. **Development:** Keep concurrency low (`1–2`) for predictable local debugging and minimal CPU/RAM usage.
2. **Staging:** Use moderate concurrency (`2–10`) to validate throughput and backpressure before production rollout.
3. **Production:**
   - Scale **CPU-bound** queues (`clip-generation`) horizontally across worker pods rather than raising per-process concurrency above available vCPUs.
   - Scale **I/O-bound** queues (`email-delivery`, `clip-posting`) with higher per-worker concurrency (`10–15`).
   - Keep `nft-mint` at `concurrency: 1` per signing keypair to avoid Stellar `txBAD_SEQ` collisions.
   - Public REST APIs are unaffected by worker concurrency settings, and sensitive infrastructure configuration (Redis credentials, internal concurrency limits) is never exposed on public endpoints.
