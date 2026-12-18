# ClipCash — API Contract Reference

This document is the authoritative reference for the ClipCash REST API. It covers authentication, major endpoints, request/response shapes, error codes, and worked examples for common workflows (clip curation and NFT minting).

> **Live interactive docs:** When running in development mode, Swagger UI is available at [`http://localhost:3000/api/docs`](http://localhost:3000/api/docs). In production see [docs/deployment.md](./deployment.md#swagger--api-documentation-in-production) for enabling Swagger.

---

## Table of Contents

1. [Base URL & Versioning](#base-url--versioning)
2. [Contract testing](#contract-testing)
3. [Authentication](#authentication)
4. [Common Headers](#common-headers)
5. [Common Error Responses](#common-error-responses)
6. [Endpoints](#endpoints)
   - [Auth](#auth)
   - [Users](#users)
   - [Videos](#videos)
   - [Clips](#clips)
   - [Wallets](#wallets)
   - [Earnings](#earnings)
   - [Payouts](#payouts)
   - [NFT / Mint](#nft--mint)
   - [Subscriptions](#subscriptions)
   - [Health & Metrics](#health--metrics)
7. [Workflows](#workflows)
   - [Clip Curation](#clip-curation-workflow)
   - [NFT Minting](#nft-minting-workflow)
8. [Pagination](#pagination)
9. [API Versioning](#api-versioning)

---

## Base URL & Versioning

| Environment | Base URL |
|---|---|
| Local development | `http://localhost:3000` |
| Production | `https://api.clipcash.app` (example) |

The API does **not** currently use URL versioning (e.g. `/v1/`). All endpoints are served from the root path.

## Contract testing

Swagger is the API reference; Pact checks the HTTP behavior consumed by the
frontend. The consumer examples are in
[`src/tests/pact/api-contract.pact.spec.ts`](../src/tests/pact/api-contract.pact.spec.ts)
and cover authentication, clips, videos, earnings, wallets, payouts, and NFT
mint enqueue. Pact writes the consumer contract to
`src/tests/pact/pacts/clips-frontend-clips-backend-api.json`.

The provider suite starts the real Nest controllers with isolated service
fixtures, verifies the generated Pact file, checks Swagger request/response
DTO and bearer-auth metadata, and exercises invalid request bodies. No external
database, Redis, or Pact Broker is required.

Run both sides locally with:

```sh
npm run test:contract
```

The consumer suite must run before provider verification because it generates
the Pact file. For an intentional API change, update the DTO and its Swagger
decorators first, then update the consumer interaction and regenerate the Pact
file with the command above. Review the generated contract with the code change.
The GitHub Actions contract workflow runs these same steps for pushes and pull
requests; a provider mismatch fails the check.

---

## Authentication

Most endpoints require a JWT Bearer token. Obtain one via `POST /auth/login` or `POST /auth/signup`.

### Sending the Token

```http
Authorization: Bearer <access_token>
```

### Token Lifecycle

| Property | Value |
|---|---|
| Access token TTL | Configurable via `JWT_EXPIRES` (default: 3600 s) |
| Refresh token TTL | Configurable via `JWT_REFRESH_EXPIRES_DAYS` (default: 14 days) |

Use `POST /auth/refresh` with the refresh token to obtain a new access token without re-authenticating.

### Authenticating in Swagger UI

1. Click the **Authorize** button (🔓) at the top of the Swagger UI page.
2. Enter `Bearer <your_token>` in the `access-token` (http, Bearer) field.
3. Click **Authorize** and close the dialog.

---

## Common Headers

| Header | Required | Description |
|---|---|---|
| `Authorization` | Yes (protected routes) | `Bearer <jwt_access_token>` |
| `Content-Type` | Yes (POST/PATCH) | `application/json` |
| `x-metrics-token` | Yes (`GET /metrics`) | Prometheus metrics token |

---

## Request & Response Structures

### Request bodies

- `POST`/`PATCH` endpoints accept JSON bodies (`Content-Type: application/json`).
- Request field names and types are documented per-endpoint below.
- Validation is enforced server-side; invalid fields return a `400`/`422` error response.

### Standard success response

Endpoints return a JSON payload representing the requested resource or action result.
Common shapes used by the API:

- **Resource/object response**: a JSON object (e.g. a clip, wallet, or auth payload).
- **List response**: a paginated envelope with `data` and `meta`.
- **Action response**: a small JSON object confirming the action (e.g. `{ "message": "..." }`).

```json
{
  "data": [ /* items */ ],
  "meta": {
    "total": 47,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

### Standard error response

All error responses follow this schema:

```json
{
  "statusCode": 400,
  "message": "Validation error description",
  "error": "Bad Request"
}
```

Validation errors may also include field-level details:

```json
{
  "statusCode": 400,
  "message": ["email must be an email", "password must be longer than 8 characters"],
  "error": "Bad Request"
}
```

## Common Error Responses

| HTTP Status | Meaning |
|---|---|
| `400 Bad Request` | Invalid request body or query parameters |
| `401 Unauthorized` | Missing or invalid JWT token |
| `403 Forbidden` | Authenticated but insufficient role/permission |
| `404 Not Found` | Resource does not exist |
| `409 Conflict` | Duplicate resource or conflicting state |
| `422 Unprocessable Entity` | Validation failed on specific fields |
| `429 Too Many Requests` | Rate limit exceeded |
| `500 Internal Server Error` | Unexpected server error |

---

## Endpoints

### Auth

All auth endpoints are **public** (no JWT required) unless noted.

#### `POST /auth/signup`

Register a new user with email and password.

**Request body:**

```json
{
  "email": "user@example.com",
  "password": "StrongP@ssw0rd!",
  "name": "Jane Doe"
}
```

**Response `201`:**

```json
{
  "accessToken": "eyJhbGci...",
  "refreshToken": "eyJhbGci...",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "name": "Jane Doe"
  }
}
```

---

#### `POST /auth/login`

**Request body:**

```json
{
  "email": "user@example.com",
  "password": "StrongP@ssw0rd!"
}
```

**Response `200`:**

```json
{
  "user": {
    "id": 1,
    "email": "user@example.com",
    "name": "Jane Doe",
    "picture": null,
    "mfaEnabled": false,
    "emailVerified": true
  },
  "tokens": {
    "accessToken": "eyJhbGci...",
    "refreshToken": "eyJhbGci..."
  },
  "csrfToken": "..."
}
```

---

#### `POST /auth/refresh`

Exchange a refresh token for a new access token.

**Request body:**

```json
{ "refreshToken": "eyJhbGci..." }
```

**Response `200`:**

```json
{ "accessToken": "eyJhbGci..." }
```

---

#### `POST /auth/logout`

Revoke the current refresh token. Requires `Authorization` header.

**Response `200`:** `{ "message": "Logged out successfully" }`

---

#### `POST /auth/forgot-password`

Send a password-reset email.

**Request body:** `{ "email": "user@example.com" }`

**Response `200`:** `{ "message": "Password reset email sent" }`

---

#### `POST /auth/reset-password`

**Request body:**

```json
{
  "token": "<reset-token-from-email>",
  "password": "NewP@ssw0rd!"
}
```

**Response `200`:** `{ "message": "Password updated successfully" }`

---

### Users

All user endpoints require `Authorization: Bearer <token>`.

#### `GET /users/me`

Returns the authenticated user's profile, including a masked `stellarPublicKey`.

**Response `200`:**

```json
{
  "id": 1,
  "email": "user@example.com",
  "name": "Jane Doe",
  "role": "user",
  "stellarPublicKey": "GABF...KJ93XD",
  "walletType": "custodial",
  "showOnLeaderboard": false
}
```

---

#### `POST /users/wallet/create`

Generate a custodial Stellar wallet for the authenticated user.

**Response `200`:**

```json
{
  "stellarPublicKey": "GABF...KJ93XD",
  "walletType": "custodial"
}
```

**Response `409`:** Wallet already exists.

---

### Videos

All video endpoints require `Authorization: Bearer <token>`.

#### `GET /videos`

List videos for the authenticated user.

**Response `200`:** Array of video objects.

---

#### `POST /videos/:id/cancel`

Cancel ongoing clip generation for a video.

**Path params:** `id` — Video ID (integer)

**Response `200`:** `{ "message": "Video <id> processing has been cancelled" }`

**Response `400`:** Video not in `pending` or `processing` state.

**Response `404`:** Video not found.

---

### Clips

All clip endpoints require `Authorization: Bearer <token>`.

#### `GET /clips`

List clips with pagination and optional filtering.

**Query parameters:**

| Param | Type | Default | Description |
|---|---|---|---|
| `videoId` | integer (string) | — | Filter to a specific source video |
| `page` | integer | `1` | Page number (1-based) |
| `limit` | integer | `20` | Results per page (1–100) |
| `sortBy` | string | `createdAt` | `viralityScore` \| `createdAt` \| `duration` |
| `order` | string | `desc` | `asc` \| `desc` |

**Response `200`:**

```json
{
  "data": [
    {
      "id": 42,
      "videoId": 7,
      "clipUrl": "https://res.cloudinary.com/demo/video/upload/clip-42.mp4",
      "thumbnail": "https://res.cloudinary.com/demo/image/upload/clip-42-thumb.jpg",
      "title": "Epic moment",
      "caption": "#viral #shorts",
      "startTime": 12.5,
      "endTime": 42.0,
      "duration": 29.5,
      "viralityScore": 0.87,
      "royaltyBps": 1000,
      "selected": false,
      "postStatus": null,
      "nftStatus": "none",
      "status": "ready",
      "createdAt": "2026-08-28T12:00:00.000Z",
      "updatedAt": "2026-08-28T12:00:00.000Z"
    }
  ],
  "meta": {
    "total": 47,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

---

#### `GET /clips/:id`

Fetch a single clip by ID.

**Response `200`:** Single clip object (same shape as list items).

**Response `404`:** Clip not found.

---

#### `POST /clips/generate`

Enqueue a clip generation job.

**Request body:**

```json
{
  "videoId": "7",
  "platforms": ["tiktok", "instagram"]
}
```

**Response `201`:** `{ "jobId": "abc123", "message": "Clip generation queued" }`

**Response `429`:** Too many active jobs (max 5 per user).

---

#### `GET /jobs/:jobId/progress`

Returns the latest persisted BullMQ progress for a queued job. Optionally pass
`type` to select a queue; otherwise supported queues are searched.

**Response `200`:**

```json
{
  "jobId": "clip-123",
  "progress": 65,
  "stage": "ffmpeg_processing",
  "queue": "clip-generation",
  "state": "active"
}
```

`stage` is one of `video_download`, `ai_analysis`, `ffmpeg_processing`,
`upload`, or `done`. Progress is an integer from 0 to 100. `ffmpeg_cut` is
accepted as a legacy stored value and returned as `ffmpeg_processing`.

**Response `404`:** Job not found in the searched queue(s).

---

#### `POST /clips/bulk-update`

Bulk update `selected`, `postStatus`, `caption`, or `royaltyBps` for multiple clips.

**Request body:**

```json
{
  "clipIds": [1, 2, 3],
  "updates": {
    "selected": true
  }
}
```

**Response `200`:**

```json
{
  "updatedCount": 3,
  "notFoundIds": []
}
```

---

#### `POST /clips/bulk-delete`

Delete multiple clips (and their Cloudinary assets) owned by the authenticated user.

**Request body:**

```json
{ "clipIds": [4, 5, 6] }
```

**Response `200`:**

```json
{
  "deleted": 3,
  "skipped": 0,
  "skippedIds": []
}
```

**Response `403`:** None of the clips belong to the requesting user.

---

#### `POST /clips/:id/regenerate`

Re-run FFmpeg for a clip using its original timestamps and upload a new version to Cloudinary.

**Response `200`:** Updated clip object with new `clipUrl` and `thumbnail`.

---

#### `PATCH /clips/:id/caption`

Update a clip's caption.

**Request body:** `{ "caption": "#viral #gaming" }`

**Response `200`:** Updated clip object.

---

#### `PATCH /clips/:id/royalty`

Set the NFT royalty in basis points (BPS) for a clip. Range: 0–1500 (0–15%). Default: 1000 (10%).

**Request body:**

```json
{ "royaltyBps": 750 }
```

**Response `200`:**

```json
{ "id": 42, "royaltyBps": 750 }
```

**Response `400`:** `royaltyBps` out of range.

**Response `403`:** Clip not owned by the requesting user.

---

### Wallets

All wallet endpoints require `Authorization: Bearer <token>`.

> Wallet addresses are **partially masked** in all responses (e.g. `GABF...KJ93XD`).

#### `GET /wallets`

List all wallets for the authenticated user.

**Response `200`:**

```json
[
  {
    "id": 1,
    "address": "GABF...KJ93XD",
    "chain": "stellar",
    "type": "freighter",
    "connectedAt": "2026-08-01T10:00:00.000Z"
  }
]
```

---

#### `GET /wallets/:id`

Get a single wallet by ID.

**Response `200`:** Single wallet object.

**Response `404`:** Wallet not found or belongs to another user.

---

#### `GET /wallets/:id/balance`

Get the current XLM balance for a wallet.

**Response `200`:**

```json
{
  "balance": 5.2,
  "warning": false
}
```

`warning: true` when balance is below the 2 XLM threshold required for NFT minting.

---

#### `POST /wallets/connect`

Connect a new wallet.

**Request body:**

```json
{
  "address": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "chain": "stellar",
  "type": "freighter",
  "signature": "<signed-challenge>"
}
```

**Response `200`:** Connected wallet object.

---

#### `DELETE /wallets/:id`

Disconnect (soft-delete) a wallet. Blocked if active NFTs or pending payouts exist.

**Response `200`:** `{ "message": "Wallet disconnected successfully", "walletId": 1 }`

**Response `409`:** Wallet has pending payouts or active NFTs.

---

#### `GET /wallets/:address/nfts`

List NFT token IDs owned by a Stellar wallet address. Public endpoint — no auth required.

**Query parameters:** `page` (default: 1), `limit` (default: 20, max: 100)

**Response `200`:**

```json
{
  "address": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "tokenIds": [42, 51, 99],
  "total": 3,
  "page": 1,
  "limit": 20,
  "hasNextPage": false
}
```

---

### Earnings

#### `GET /earnings` 🔒

Get the authenticated user's earnings with optional date filtering.

**Query parameters:** `startDate` (ISO 8601), `endDate` (ISO 8601)

**Response `200`:** Array of earning records with clip titles.

---

#### `GET /earnings/aggregate` 🔒

Get aggregated earnings totals.

**Response `200`:**

```json
{
  "totalAmount": 1500.00,
  "totalAmountInBaseCurrency": 1500.00,
  "baseCurrency": "USD",
  "count": 42
}
```

---

#### `GET /earnings/leaderboard`

Public leaderboard of top earning creators who have opted in.

**Query parameters:** `limit` (default: 100, max: 500)

**Response `200`:**

```json
{
  "data": [
    { "rank": 1, "userId": 123, "username": "creator123", "totalEarnings": 5000 }
  ],
  "updatedAt": "2026-08-28T00:00:00.000Z"
}
```

---

#### `GET /earnings/leaderboard/rank` 🔒

Get the authenticated user's leaderboard rank.

**Response `200`:**

```json
{
  "rank": 5,
  "totalEarnings": 2500,
  "showOnLeaderboard": true
}
```

---

#### `POST /earnings/leaderboard/visibility` 🔒

Toggle leaderboard visibility for the authenticated user.

**Request body:** `{ "showOnLeaderboard": true }`

**Response `200`:** `{ "showOnLeaderboard": true }`

---

### Payouts

All payout endpoints require `Authorization: Bearer <token>`.

#### `GET /payouts/balance`

Get available balance for payout. Formula: `totalEarned - totalPaidOut - totalPending`.

**Response `200`:**

```json
{
  "available": 350.00,
  "currency": "USD"
}
```

---

#### `POST /payouts/request`

Create a payout request for the authenticated user. The amount must meet the configured minimum/maximum and not exceed the user's available earnings balance. `method` must be `stellar` or `fiat`; a Stellar request requires an active Stellar wallet, while a fiat request requires a default payout method. The response includes the created payout's initial status (`approved` for amounts below the manual-review threshold, otherwise `under_review`).

**Request body:**

```json
{
  "amount": 100.00,
  "currency": "USD",
  "method": "stellar"
}
```

**Response `201`:**

```json
{
  "payoutId": "payout_123",
  "id": 123,
  "amount": 100.00,
  "currency": "USD",
  "method": "stellar",
  "status": "approved",
  "feeAmount": 1.00,
  "finalAmount": 99.00,
  "createdAt": "2026-11-20T03:00:00.000Z"
}
```

`destinations` may be supplied instead of `method` to split the payout between fiat and Stellar destinations. Each destination uses either `percentage` or `amount`; the percentages must sum to 100, or the amounts must sum to the request amount.

**Response `400`:** Invalid request fields or payout method, amount below the configured minimum, amount above the configured maximum, insufficient available balance, or missing payout destination.

**Response `401`:** Missing or invalid bearer token.

**Response `409`:** The user already has an open payout request.

---

#### `GET /payouts`

List the authenticated user's payout records. Supports optional `status`, `page` (default `1`), and `limit` (default `20`, maximum `100`) query parameters.

**Response `200`:** Paginated payout objects with status and transaction/confirmation details.

**Response `400`:** Invalid status or pagination query parameter.

**Response `401`:** Missing or invalid bearer token.

---

#### `GET /payouts/:id`

Get one payout by its integer ID. Only payouts owned by the authenticated user are returned.

**Response `200`:** Payout details including current status, fee/net amount, and transaction/confirmation details when available.

**Response `400`:** The ID is not a valid integer.

**Response `401`:** Missing or invalid bearer token.

**Response `404`:** Payout does not exist or is not owned by the authenticated user.

---

#### `POST /payouts/initiate-stellar`

Prepare a Stellar XDR transaction for signing.

**Request body:**

```json
{
  "payoutId": 5,
  "amount": 100.00
}
```

**Response `200`:**

```json
{
  "id": 5,
  "status": "pending",
  "amount": 100.00,
  "transactionId": "tx_...",
  "stellarXdr": "AAAAAQAA..."
}
```

**Response `400`:** Payout not in approvable state or amount mismatch.

---

#### `GET /payouts/:id/receipt`

Download a payout receipt PDF (only available for completed payouts).

**Response `200`:** PDF file stream (`application/pdf`).

**Response `400`:** Payout not completed.

**Response `404`:** Payout or receipt not found.

---

### NFT / Mint

All mint endpoints require `Authorization: Bearer <token>`.

#### `POST /nfts/:tokenId/burn`

Prepare an unsigned burn transaction. The authenticated user must own the clip, and `walletAddress` must be the on-chain NFT owner and signer.

```json
{
  "walletAddress": "GC6X2Y3ZQZFXBABKHOKSAVHOJ7NDGQBZC7XT2M6RCFPEHVGT7JXOTUZF",
  "refundRoyalties": true
}
```

`refundRoyalties` defaults to `false`. When enabled, the response includes the configured royalty recipient and the current unclaimed balance as an exact decimal string in stroops. This is an estimate at preparation time; the contract must atomically re-read and refund the balance, clear it, emit `Refunded`, and prevent replay when the transaction executes.

**Response `200`:** Unsigned transaction XDR, token ID, required signer, contract/network, refund option, recipient, and estimated refund amount.

**Responses:** `400` invalid wallet or royalty data; `401` missing/invalid bearer JWT; `403` authenticated user or wallet is not the owner; `404` clip not found; `409` token is already burned or contract refund state conflicts.

### NFT approvals (SEP-0050 draft interface)

#### `POST /nfts/tokens/:tokenId/approve`

Prepare an unsigned per-token approval transaction. `liveUntilLedger` is a required positive `u32` ledger number. Pass an empty or omitted `spenderAddress`, or the owner's own address, to revoke the approval.

```json
{
  "ownerAddress": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "spenderAddress": "GDESTINATION...",
  "liveUntilLedger": 1234567
}
```

#### `POST /nfts/approvals/operator`

Prepare an unsigned collection-wide operator approval. Set `liveUntilLedger` to `0` to revoke; otherwise it is the expiry ledger.

```json
{
  "ownerAddress": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "operatorAddress": "GDESTINATION...",
  "liveUntilLedger": 1234567
}
```

Both endpoints return an unsigned transaction XDR for the wallet to sign. They use the SEP-0050 approval function shapes; the configured deployed contract must expose the matching methods. SEP-0050 is a draft and contract-level compatibility is not verified in this repository.

### NFT Freeze Administration

Freeze administration endpoints require `x-admin-secret: <ADMIN_SECRET>`. The request body supplies the Stellar admin wallet that will sign the returned unsigned transaction; the NFT contract independently authorizes that wallet when the transaction is submitted.

#### `POST /admin/nfts/:tokenId/freeze`

Prepare an unsigned `freeze(token_id)` Soroban transaction for an existing NFT.

#### `POST /admin/nfts/:tokenId/unfreeze`

Prepare an unsigned `unfreeze(token_id)` Soroban transaction for a frozen NFT.

Both POST requests use this body:

```json
{
  "adminAddress": "GADMIN6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3"
}
```

**Response `200`:** Unsigned transaction XDR, action, token ID, contract ID, and network. The admin wallet must sign and submit the XDR before the on-chain state changes.

**Response `403`:** Missing or invalid `x-admin-secret`. The Soroban contract also enforces contract-admin authorization when the signing wallet submits the transaction.

**Response `404`:** Token ID is not minted.

**Response `409`:** Freeze requested for an already-frozen NFT, or unfreeze requested for an unfrozen NFT.

The Soroban contract source and WASM are maintained outside this repository. Deploy a contract version that stores the per-token freeze state, emits freeze/unfreeze events, exposes `is_frozen(token_id)`, and rejects transfers of frozen tokens before enabling these endpoints.

#### `GET /nfts/:tokenId/freeze-status`

Read the token's current on-chain freeze status. Returns `{ "tokenId": 42, "frozen": false }`; returns `404` when the token does not exist.

#### `POST /nft/prepare-mint`

Prepare a Soroban mint transaction XDR for client-side signing. The clip must:
- not already be minted or minting
- not have been auto-posted to a social platform

**Request body:**

```json
{
  "clipId": 42,
  "creatorWallet": "GC6XOTK6...",
  "royaltyBps": 1000
}
```

**Response `200`:**

```json
{
  "xdr": "AAAAAQAA...",
  "contractId": "C...",
  "clipId": 42
}
```

**Response `400`:** Clip already posted to social — cannot mint.

**Response `409`:** Clip already minted or minting.

---

#### `POST /nft/confirm-mint`

Submit the signed Stellar XDR to complete the mint.

**Request body:**

```json
{
  "clipId": 42,
  "signedXdr": "AAAAAQAA...",
  "walletAddress": "GC6XOTK6..."
}
```

**Response `200`:**

```json
{
  "mintAddress": "token-id-on-chain",
  "clipId": 42,
  "status": "minted"
}
```

---

#### `POST /nft/batch-mint`

Mint multiple clips as NFTs in a single operation.

**Request body:**

```json
{
  "clips": [
    { "clipId": 42, "royaltyBps": 1000 },
    { "clipId": 43, "royaltyBps": 500 }
  ],
  "creatorWallet": "GC6XOTK6..."
}
```

**Response `200`:** Array of mint results per clip.

---

### Subscriptions

#### `POST /subscriptions/stellar/create-intent`

Create a Stellar payment intent for a subscription plan.

**Request body:**

```json
{
  "plan": "pro",
  "walletAddress": "GC6XOTK6..."
}
```

**Response `201`:** Payment intent with memo and destination address.

---

### Health & Metrics

#### `GET /health`

Overall health check (database, Redis, queue). No authentication required.

**Response `200`:** Health status object.

---

#### `GET /metrics`

Prometheus metrics. Protected by `x-metrics-token` header.

**Response `200`:** Plain text Prometheus metrics.

---

## Workflows

### Clip Curation Workflow

A typical flow for creating and curating clips from a long video:

```
1. Upload / link video
   POST /videos  →  { videoId: 7 }

2. Trigger clip generation
   POST /clips/generate  →  { jobId: "abc123" }
   (Connect via WebSocket /clips-gateway to receive real-time progress events)

3. List generated clips
   GET /clips?videoId=7&sortBy=viralityScore&order=desc

4. Select the best clips
   POST /clips/bulk-update
   { "clipIds": [42, 43, 45], "updates": { "selected": true } }

5. Delete unwanted clips
   POST /clips/bulk-delete
   { "clipIds": [44, 46, 47] }

6. (Optional) Customise royalty before minting
   PATCH /clips/42/royalty
   { "royaltyBps": 750 }

7. Publish selected clips to social platforms
   POST /clips/42/publish
   { "platforms": ["tiktok", "instagram"] }
```

---

### NFT Minting Workflow

Mint a clip as an NFT on the Stellar Soroban network:

```
1. Ensure the clip is ready and NOT posted to social media
   GET /clips/42
   { nftStatus: "none", postStatus: null }

2. Connect / verify wallet balance
   GET /wallets/1/balance
   { balance: 5.2, warning: false }

3. Prepare the mint transaction (server builds Soroban XDR)
   POST /nft/prepare-mint
   { clipId: 42, creatorWallet: "GC6X...", royaltyBps: 1000 }
   →  { xdr: "AAAAAQAA...", contractId: "C..." }

4. User signs the XDR in browser with Freighter / Albedo wallet

5. Submit the signed transaction to complete minting
   POST /nft/confirm-mint
   { clipId: 42, signedXdr: "AAAAAQAA...", walletAddress: "GC6X..." }
   →  { mintAddress: "token-id", status: "minted" }
```

**Important constraints:**
- A clip that has been auto-posted (`postStatus = "posted"`) **cannot** be minted. This is enforced at both the guard and service layer.
- A clip can only be minted once. Attempting to mint a clip in `minting` or `minted` state returns `409 Conflict`.
- The creator wallet must hold at least 2 XLM to cover Stellar fees. The guard pre-checks this and returns `400` if the balance is insufficient.

---

## Pagination

List endpoints that return multiple records use a consistent pagination envelope:

```json
{
  "data": [ ... ],
  "meta": {
    "total": 47,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

**Query parameters:**

| Param | Type | Default | Max | Description |
|---|---|---|---|---|
| `page` | integer | `1` | — | 1-based page number |
| `limit` | integer | `20` | `100` | Items per page |

If `limit > 100` or `limit < 1` the API returns `400 Bad Request`.

---

## API Versioning

The ClipCash API does not currently use URL versioning. All endpoints are served from the root path (e.g. `GET /clips`, not `GET /v1/clips`).

Breaking changes will be communicated via the changelog before being deployed.

For Swagger/OpenAPI interactive documentation see:
- **Development:** `http://localhost:3000/api/docs`
- **OpenAPI JSON:** `http://localhost:3000/api/docs-json` or `openapi.json` (export with `npm run openapi:export`)
