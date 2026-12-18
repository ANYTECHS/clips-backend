# Stellar configuration

This backend reads Stellar and Soroban settings from environment variables at
runtime. These variables drive network selection, Horizon queries, wallet
validation, subscription payments, payouts, and Soroban NFT minting.

Important:
- Use safe placeholders in docs, examples, and Swagger snippets.
- Never expose real private keys, secret seeds, or signing material in API
  examples or logs.
- Separate testnet and production values explicitly.

Sources of truth:
- [`src/stellar/stellar.service.ts`](../src/stellar/stellar.service.ts) —
  network, RPC URL, Horizon URL, network passphrase.
- [`src/stellar/stellar.config.ts`](../src/stellar/stellar.config.ts) — payment
  listener and subscription pricing.
- [`src/config/config.service.ts`](../src/config/config.service.ts) — royalties,
  payouts, contract IDs, and startup validation.
- `.env.example` — the documented baseline for local development.

## 1) Stellar network configuration

### `STELLAR_NETWORK`

```env
STELLAR_NETWORK="testnet"
```

- Supported values: `testnet` (default) or `public` (mainnet). Values are
  trimmed and lowercased; an empty value falls back to `testnet`.
- Any other value throws at startup:
  `Invalid STELLAR_NETWORK="..." — expected "testnet" or "public".`

This single variable selects the endpoints and network passphrase used by the
Stellar SDK client (`StellarService`):

| Setting | `testnet` | `public` |
| --- | --- | --- |
| Horizon | `https://horizon-testnet.stellar.org` | `https://horizon.stellar.org` |
| Soroban RPC | `https://soroban-testnet.stellar.org` | `https://soroban-rpc.stellar.org` |
| Network passphrase | `Test SDF Network ; September 2015` | `Public Global Stellar Network ; September 2015` |

`STELLAR_NETWORK` determines the RPC URL directly; `SOROBAN_RPC_URL` does not
override the SDK client's RPC URL (see §4).

## 2) Horizon configuration

### `STELLAR_HORIZON_URL`

```env
STELLAR_HORIZON_URL="https://horizon-testnet.stellar.org"
```

- Optional override. When unset, the URL is derived from `STELLAR_NETWORK`.
- Used by wallet balance checks, payment streaming/polling, payout confirmation,
  and transaction status queries.
- In production, point this at the public Horizon endpoint (or your own Horizon
  instance).

### `STELLAR_POLL_INTERVAL_MS`

```env
STELLAR_POLL_INTERVAL_MS=10000
```

- Polling interval (ms) used by the payment listener when Horizon streaming is
  unavailable. Default: `10000`.

## 3) Soroban RPC configuration

### `SOROBAN_RPC_URL`

```env
SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"
```

- Optional. Some NFT/admin endpoints
  ([`src/nft/nft.controller.ts`](../src/nft/nft.controller.ts)) use this as a
  fallback RPC URL when the injected `StellarService` is unavailable.
- The core Soroban client uses `StellarService.rpcUrl`, which is derived from
  `STELLAR_NETWORK` — keep this value consistent with the selected network.
- Testnet: `https://soroban-testnet.stellar.org`; Mainnet:
  `https://soroban-rpc.stellar.org`.

## 4) Contract IDs

### `SOROBAN_NFT_CONTRACT_ID`

```env
SOROBAN_NFT_CONTRACT_ID="CAXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

- Deployed Soroban NFT contract ID used for minting, royalties, admin
  pause/unpause, event indexing, and health checks.
- **Required in production.** The app fails fast at startup if it is missing
  (`ConfigService` constructor). In non-production it may be unset, which
  disables contract-backed flows (the Soroban indexer and the transfer indexer
  log a warning and stay off).
- Use a valid `C...` placeholder in docs; never commit a real production ID to
  public examples.

### `ROYALTY_ASSET_CONTRACT_ID`

```env
ROYALTY_ASSET_CONTRACT_ID=""
```

- Soroban contract ID of the asset royalties are paid in. Leave empty when using
  native XLM.

## 5) Wallet and platform configuration

### Platform / receiver addresses

```env
STELLAR_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
PLATFORM_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_RECEIVER_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

- Public Stellar addresses (not secrets).
- `STELLAR_WALLET_ADDRESS` — destination for subscription payment intents and
  webhook processing (`StellarPaymentService`, `StellarWebhookService`), and a
  fallback platform address used by payout validation.
- `PLATFORM_WALLET_ADDRESS` — platform treasury / royalty recipient. Falls back
  to `PLATFORM_WALLET` when unset (`ConfigService.platformWallet`).
- `STELLAR_RECEIVER_ADDRESS` — account watched by the subscription payment
  listener ([`src/stellar/stellar-payment.listener.ts`](../src/stellar/stellar-payment.listener.ts)).
  When empty, the listener is disabled (a warning is logged). Typically the same
  address as `STELLAR_WALLET_ADDRESS`.

### Legacy aliases

```env
PLATFORM_WALLET="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
PLATFORM_ACCOUNT_ID="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

- `PLATFORM_WALLET` — legacy alias used by
  [`src/stellar/stellar-payment-listener.service.ts`](../src/stellar/stellar-payment-listener.service.ts)
  and as the `PLATFORM_WALLET_ADDRESS` fallback.
- `PLATFORM_ACCOUNT_ID` — alternate account ID for the listener; the listener
  uses `PLATFORM_ACCOUNT_ID || PLATFORM_WALLET`. The listener is disabled when
  both are unset.

### Admin address

```env
ADMIN_STELLAR_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

- Stellar address authorized to perform contract pause/unpause operations
  ([`src/blockchain/contract-pause.service.ts`](../src/blockchain/contract-pause.service.ts)).
- When unset, admin pause operations are rejected with `403 Forbidden`.

### Signing material (secrets)

```env
STELLAR_PLATFORM_SECRET="REPLACE_WITH_PLATFORM_SECRET"
NFT_MINT_SIGNER_SECRET="REPLACE_WITH_MINT_SIGNER_SECRET"
```

- `STELLAR_PLATFORM_SECRET` — secret key (`S...`) used to sign outgoing Stellar
  payouts ([`src/payouts/payout-processing.service.ts`](../src/payouts/payout-processing.service.ts)).
  Required for on-chain payouts; missing value raises a 500.
- `NFT_MINT_SIGNER_SECRET` — secret used to sign `MintAuthorization` payloads for
  `mint_with_signature`
  ([`src/nft/mint-authorization.service.ts`](../src/nft/mint-authorization.service.ts)).
  If unset (together with the contract ID), the authorization endpoint returns
  `503 Service Unavailable`.
- Both are **secrets**: never log them, never show them in Swagger, and store
  them in a secret manager / uncommitted `.env` only. Use `REPLACE_WITH_*`
  placeholders in documentation.

## 6) Asset configuration

### Payment / subscription asset

```env
STELLAR_ASSET_CODE="XLM"
STELLAR_ASSET_ISSUER=""
STELLAR_USDC_ISSUER=""
```

- `STELLAR_ASSET_CODE` — asset accepted by the payment listener. `XLM` (default)
  means native; any other value is treated as a custom asset and must match the
  incoming `asset_code`.
- `STELLAR_ASSET_ISSUER` — issuer address for non-native assets; leave empty for
  XLM.
- `STELLAR_USDC_ISSUER` — optional issuer used when a subscription payment is
  created with `asset=usdc`
  ([`src/subscriptions/stellar-payment.service.ts`](../src/subscriptions/stellar-payment.service.ts)).
  When set, the stored asset becomes `USDC:<issuer>`.

### Royalty asset

```env
ROYALTY_ASSET_CODE="native"
ROYALTY_ASSET_CONTRACT_ID=""
```

- `ROYALTY_ASSET_CODE` — royalty payout asset. Defaults to `native` (XLM). Set to
  a Stellar Asset Contract (SAC) address to pay royalties in a custom asset that
  must be registered on the NFT contract via `add_supported_asset`.
- `ROYALTY_ASSET_CONTRACT_ID` — SAC contract ID (empty for native XLM).

## 7) Subscription pricing

Amounts are expressed in asset units and compared as exact decimals.

```env
STELLAR_PLAN_BASIC_AMOUNT=5
STELLAR_PLAN_PRO_AMOUNT=15
STELLAR_PLAN_ELITE_AMOUNT=30
```

- Read by `StellarConfig.planAmounts` and matched against incoming payment
  amounts. For XLM these are XLM amounts; for asset-backed flows the configured
  asset code and issuer must match the actual supported asset.
- The `agency` plan is a valid plan identifier but has no dedicated env amount.

## 8) Transaction configuration

Payout limits, approval thresholds, retry/confirmation behaviour, and webhook
verification. None of these are secrets except `WEBHOOK_SECRET`.

### Payout limits

```env
PAYOUT_LIMITS={"USD":{"min":5,"max":10000},"EUR":{"min":8,"max":5000}}
MIN_PAYOUT_USD=5
MAX_PAYOUT_USD=10000
MIN_STELLAR_PAYOUT=5
DEFAULT_PAYOUT_CURRENCY=USD
```

- `PAYOUT_LIMITS` — optional JSON map of per-currency min/max limits
  ([`src/payouts/payout-limits.service.ts`](../src/payouts/payout-limits.service.ts)).
- `MIN_PAYOUT_USD` / `MAX_PAYOUT_USD` — default USD-equivalent bounds when JSON
  limits are not supplied. Legacy aliases `MIN_PAYOUT` / `MAX_PAYOUT` are also
  accepted (and per-currency `MIN_PAYOUT_<CUR>` / `MAX_PAYOUT_<CUR>` variants
  exist). Validated at startup; `MIN` must not exceed `MAX`.
- `MIN_STELLAR_PAYOUT` — legacy minimum Stellar payout (USD equivalent),
  validated at startup (must be a positive number).
- `DEFAULT_PAYOUT_CURRENCY` — currency assumed when a request omits one
  (default `USD`).

### Approval threshold

```env
PAYOUT_APPROVAL_THRESHOLD=500
```

- Payouts at or above this amount require manual admin approval
  ([`src/payouts/payout-approval.service.ts`](../src/payouts/payout-approval.service.ts)).
  Default: `500`.

### On-chain confirmation polling

```env
STELLAR_CONFIRMATION_INTERVAL_MS=30000
STELLAR_CONFIRMATION_MAX_POLLS=20
PAYOUT_VERIFIER_INTERVAL_MS=60000
```

- `STELLAR_CONFIRMATION_INTERVAL_MS` — interval (ms) for the stellar-confirmation
  queue that polls pending payouts. Default: `30000`.
- `STELLAR_CONFIRMATION_MAX_POLLS` — max confirmation polls before giving up.
  Default: `20`.
- `PAYOUT_VERIFIER_INTERVAL_MS` — interval (ms) for the periodic payout verifier
  started in `main.ts`. Default: `60000`.

### Retry strategy

```env
PAYOUT_MAX_RETRIES=3
PAYOUT_RETRY_BASE_DELAY_MS=60000
PAYOUT_MAX_BACKOFF_MS=3600000
MINT_MAX_RETRIES=5
MINT_RETRY_BASE_DELAY_MS=30000
MINT_MAX_BACKOFF_MS=3600000
```

- Payout retries: [`src/payouts/payout-retry-strategy.service.ts`](../src/payouts/payout-retry-strategy.service.ts).
- NFT mint retries: [`src/nft/mint-transaction-retry.service.ts`](../src/nft/mint-transaction-retry.service.ts).

### Webhook verification

```env
WEBHOOK_SECRET="REPLACE_WITH_WEBHOOK_SECRET_MIN_32_CHARS"
```

- HMAC-SHA256 secret for verifying incoming Stellar payment webhook signatures in
  constant time (`X-Webhook-Signature` header, hex-encoded)
  ([`src/subscriptions/stellar-webhook.service.ts`](../src/subscriptions/stellar-webhook.service.ts)).
- Must match the secret configured in the Stellar webhook provider. If unset, the
  webhook endpoint rejects requests with `401`. Never commit a real value or
  show it in Swagger examples.

## 9) NFT mint and royalty configuration

```env
PLATFORM_ROYALTY_BPS=100
CREATOR_ROYALTY_BPS=1000
MIN_ROYALTY_BPS=0
MAX_ROYALTY_BPS=1500
DEFAULT_ROYALTY_BPS=1000
DEFAULT_NFT_COLLECTION_ID="viral-clips"
NFT_MINT_COOLDOWN_SECONDS=0
NFT_MINT_WALLET_COOLDOWN_SECONDS=60
NFT_TRANSFER_INDEXER_DISABLED=false
```

- `PLATFORM_ROYALTY_BPS` / `CREATOR_ROYALTY_BPS` — platform and creator shares in
  basis points (100 bps = 1%).
- `MIN_ROYALTY_BPS` / `MAX_ROYALTY_BPS` — bounds accepted from API input.
  Validated at startup; `MIN` must not exceed `MAX`.
- `DEFAULT_ROYALTY_BPS` — royalty applied when a creator does not specify one.
- `DEFAULT_NFT_COLLECTION_ID` — collection ID used for new NFT collections.
- `NFT_MINT_COOLDOWN_SECONDS` — per-wallet mint cooldown enforced off-chain by
  the mint-authorization signer (mirrors the on-chain cooldown). Default `0`
  (disabled).
- `NFT_MINT_WALLET_COOLDOWN_SECONDS` — minimum seconds between successful mints
  from one wallet (`ConfigService`). Default `60`.
- `NFT_TRANSFER_INDEXER_DISABLED` — set to `true` to disable the Soroban NFT
  transfer event indexer at boot.

All BPS values are validated at startup against `MIN_ROYALTY_BPS` /
`MAX_ROYALTY_BPS`.

## 10) Testnet vs mainnet

- `testnet` — local development, staging, integration tests. Endpoints return
  testnet data; addresses may be Friendbot-funded; never use mainnet addresses.
- `public` — production/mainnet. Endpoints query mainnet Horizon/RPC and enforce
  real-asset validation; testnet contract IDs are rejected.
- `SOROBAN_NFT_CONTRACT_ID` is mandatory in production (startup fails otherwise).
- Set `STELLAR_NETWORK=public` only in production or when you intentionally want
  mainnet behaviour.

### Testnet example

```env
STELLAR_NETWORK="testnet"
STELLAR_HORIZON_URL="https://horizon-testnet.stellar.org"
SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"
PLATFORM_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_RECEIVER_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_ASSET_CODE="XLM"
STELLAR_ASSET_ISSUER=""
SOROBAN_NFT_CONTRACT_ID="CAXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

### Production example

```env
STELLAR_NETWORK="public"
STELLAR_HORIZON_URL="https://horizon.stellar.org"
SOROBAN_RPC_URL="https://soroban-rpc.stellar.org"
PLATFORM_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_RECEIVER_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_ASSET_CODE="XLM"
STELLAR_ASSET_ISSUER=""
SOROBAN_NFT_CONTRACT_ID="CAXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
```

Use the production configuration only with real addresses and a deployed contract
ID, keeping secret material in secure storage.

## 11) APIs and flows affected by Stellar configuration

- Wallet balance and validation endpoints (`GET /wallets`, `GET /wallets/validate`).
- Subscription payment intents and webhook processing
  (`POST /subscriptions/stellar/payment`, `POST /webhooks/stellar`).
- Payout initiation, approval, and confirmation flows (`POST /payouts`,
  `POST /payouts/initiate-stellar`, `GET /payouts/:id/onchain-status`).
- NFT mint, royalty, admin pause/unpause, and collection queries (`POST /nft/mint`,
  `GET /nft/royalty`, `GET /health/soroban`).
- Transaction status lookups against Horizon (`GET /transactions/:id`).

These endpoints must not return real account secrets or signing keys in Swagger
examples.

## 12) Security rules

- Do not include real private keys, seed phrases, or secret values in Swagger
  examples.
- Do not log secret values from environment variables.
- Keep `STELLAR_PLATFORM_SECRET` and `NFT_MINT_SIGNER_SECRET` out of public
  documentation.
- Prefer placeholders like `G...`, `CA...`, `REPLACE_WITH_*`, or `your_...` in
  examples.
- Keep production runtime values in secure secret storage rather than
  source-controlled files.

## 13) Minimal safe example set

```env
STELLAR_NETWORK="testnet"
STELLAR_HORIZON_URL="https://horizon-testnet.stellar.org"
STELLAR_RECEIVER_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
PLATFORM_WALLET_ADDRESS="GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
STELLAR_ASSET_CODE="XLM"
STELLAR_ASSET_ISSUER=""
STELLAR_POLL_INTERVAL_MS=10000
STELLAR_CONFIRMATION_INTERVAL_MS=30000
STELLAR_CONFIRMATION_MAX_POLLS=20
STELLAR_PLAN_BASIC_AMOUNT=5
STELLAR_PLAN_PRO_AMOUNT=15
STELLAR_PLAN_ELITE_AMOUNT=30
MIN_PAYOUT_USD=5
MAX_PAYOUT_USD=10000
PAYOUT_APPROVAL_THRESHOLD=500
MIN_STELLAR_PAYOUT=5
DEFAULT_PAYOUT_CURRENCY=USD
PAYOUT_VERIFIER_INTERVAL_MS=60000
WEBHOOK_SECRET="REPLACE_WITH_WEBHOOK_SECRET_MIN_32_CHARS"
SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"
SOROBAN_NFT_CONTRACT_ID="CAXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
PLATFORM_ROYALTY_BPS=100
CREATOR_ROYALTY_BPS=1000
DEFAULT_ROYALTY_BPS=1000
ROYALTY_ASSET_CODE="native"
ROYALTY_ASSET_CONTRACT_ID=""
STELLAR_PLATFORM_SECRET="REPLACE_WITH_PLATFORM_SECRET"
NFT_MINT_SIGNER_SECRET="REPLACE_WITH_MINT_SIGNER_SECRET"
```

This is the safest documentation baseline for local dev and QA; production values
must be replaced with the correct real values and secret material stored securely.
