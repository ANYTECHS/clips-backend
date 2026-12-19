# ClipCash — API Contract Reference

This document is a human-readable guide to the ClipCash REST API. Swagger/OpenAPI is the source of truth for the complete, current operation schemas and response codes; examples here illustrate the frontend workflows and are kept aligned with those schemas.

> **Swagger / OpenAPI:** [Interactive documentation](http://localhost:3000/api/docs) is available in development (or in production when `ENABLE_SWAGGER_UI=true`). The JSON document is served at [`/api/docs-json`](http://localhost:3000/api/docs-json); the application also writes `openapi.json` at startup. See the [Swagger guide](./swagger.md) and [production deployment notes](./deployment.md#swagger--api-documentation-in-production).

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

The API does **not** currently use URL versioning (e.g. `/v1/`). All endpoints are served from the root path. The OpenAPI document reports API version `1.0`; this is the Swagger specification version and not a `/v1` URL prefix or the npm package version.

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

The login and signup endpoints also support `?use_cookies=true`. In that mode,
the access and refresh tokens are set as `HttpOnly` cookies instead of being
returned in JSON. For cookie-authenticated state-changing requests, send
`X-CSRF-Token` with the value issued by the server; bearer-token requests do not
need this CSRF header.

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
| `Content-Type` | For JSON request bodies | `application/json`; video upload uses `multipart/form-data` |
| `X-CSRF-Token` | Cookie-authenticated mutations | Must match the CSRF cookie issued by the server |
| `x-metrics-token` | Yes (`GET /metrics`) | Prometheus metrics token |

---

## Request & Response Structures

### Request bodies

- Most `POST`/`PATCH` endpoints accept JSON bodies
  (`Content-Type: application/json`); `POST /videos/upload` uses
  `multipart/form-data`.
- Request field names and types are documented per-endpoint below.
- Validation is enforced server-side; invalid fields typically return `400`.

### Standard success response

Successful responses use the shape documented by each Swagger operation. Most
endpoints return the resource/action object directly; the API does not apply one
universal response envelope. Some list endpoints (including `GET /clips`) return
pagination metadata.

For a paginated response, use the exact endpoint schema. `GET /clips` currently
returns `data` and `meta` and also includes top-level pagination aliases for
backward compatibility.

### Standard error response

Error bodies vary by exception and endpoint; consult the operation's Swagger
responses. A common NestJS error shape is:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "requestId": "550e8400-e29b-41d4-a716-446655440000"
}
```

Validation errors may return an array in `message` or field-level `details`.
Authentication failures can additionally include `errorCode` and `reason`.
`requestId` is included when available.

Example validation response:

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
| `413 Payload Too Large` | Uploaded file exceeds the configured limit |
| `429 Too Many Requests` | Rate limit exceeded |
| `503 Service Unavailable` | A dependent service (for example Soroban RPC) is unavailable |
| `500 Internal Server Error` | Unexpected server error |

---

## Endpoints

### Auth

All auth endpoints are **public** (no JWT required) unless noted.

#### `POST /auth/signup`

Register a new user with email and password.
`name`, `email`, and `password` are required; passwords must meet the server's
strength policy (minimum 10 characters and strength score 3).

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
  "user": {
    "id": 1,
    "name": "Jane Doe",
    "email": "user@example.com"
  },
  "tokens": {
    "accessToken": "eyJhbGci...",
    "refreshToken": "eyJhbGci..."
  }
}
```

With `?use_cookies=true`, the tokens are set as `HttpOnly` cookies and the
response body contains `{ "user": ... }`.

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

With `?use_cookies=true`, the tokens are set as `HttpOnly` cookies. The JSON
response contains the user and `csrfToken`, but omits the token object.

---

#### `POST /auth/refresh`

Exchange a refresh token for a new access/refresh token pair. The token can be
sent in the JSON body or in the `refresh_token` cookie.

**Request body:**

```json
{ "refreshToken": "eyJhbGci..." }
```

**Response `200` with JSON tokens:**

```json
{
  "accessToken": "eyJhbGci...",
  "refreshToken": "eyJhbGci..."
}
```

With `?use_cookies=true`, refreshed tokens are set as cookies and the JSON
response body is empty.

---

#### `POST /auth/logout`

Revokes the refresh token supplied in the body or `refresh_token` cookie and
clears the authentication cookies. A bearer access token is not required.

**Response `204`:** No response body.

---

#### `POST /auth/forgot-password`

Send a password-reset email.

**Request body:** `{ "email": "user@example.com" }`

**Response `200`:** `{ "message": "If that email exists, a reset link has been sent." }`

---

#### `POST /auth/reset-password`

**Request body:**

```json
{
  "token": "<reset-token-from-email>",
  "newPassword": "NewStr0ngP@ssw0rd!2026"
}
```

**Response `200`:** `{ "message": "Password reset successful." }`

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

This route is currently a placeholder, not a video-library listing.

**Response `200`:** `{ "message": "Videos endpoint" }`

#### `POST /videos/upload`

Upload one video to start asynchronous clip processing. This is a
`multipart/form-data` request with a required binary `file` field. Supported
formats are MP4, MOV, AVI, and WebM; the default maximum file size is 500 MB.
Optional text fields are `title`, `description`, `format`, and `sourceUrl`.

**Request example (curl):**

```sh
curl -X POST "$API_BASE/videos/upload" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F "file=@highlight.mp4;type=video/mp4" \
  -F "title=Final round highlight"
```

**Response `202`:**

```json
{
  "jobId": "job_abc123xyz",
  "videoId": 123,
  "status": "accepted",
  "message": "Video upload accepted and queued for processing",
  "estimatedProcessingTime": 120
}
```

The upload starts processing and returns a job ID; it does not return generated
clips in the upload response. Swagger documents validation, upload-size, and
rate-limit responses.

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

The response also includes the top-level compatibility fields `items`, `total`,
`page`, `limit`, `totalPages`, `hasNextPage`, and `hasPrevPage`; `data` and
`meta` are the canonical list and pagination fields.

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
  "settings": {
    "minDuration": 15,
    "maxDuration": 60,
    "style": "viral",
    "clipCount": 5,
    "language": "en"
  },
  "priority": "normal"
}
```

`videoId` is a string. `settings` and `priority` are optional; available
settings and defaults are described by the request schema in Swagger.

**Response `202`:**

```json
{ "jobId": "clip-job-123", "delayed": false, "delayMs": 0 }
```

Poll `GET /clips/generate/:jobId/status` for the job state and progress:

```json
{
  "jobId": "clip-job-123",
  "state": "completed",
  "attemptsMade": 0,
  "failedReason": null,
  "result": {},
  "progress": 100
}
```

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
  "notFoundIds": [],
  "updates": { "selected": true },
  "allClipsProcessed": false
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

#### `POST /clips/:id/publish`

Queue a clip for asynchronous social publishing. `targetPlatforms` is required;
`scheduledAt` is optional and must be an ISO 8601 date-time with a timezone.

**Request body:**

```json
{
  "targetPlatforms": ["tiktok", "instagram"],
  "scheduledAt": "2026-12-20T15:30:00Z"
}
```

**Response `202`:**

```json
{
  "jobId": "post-42-1730000000000",
  "platforms": ["tiktok", "instagram"]
}
```

Poll `GET /clips/:id/posts` for per-platform outcomes.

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

> Wallet records mask addresses in responses (e.g. `GABF...KJ93XD`). Chain
> lookup responses may echo the address supplied in the request.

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
  "publicKey": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "signature": "<base64-signature>",
  "signedMessage": "ClipCash wallet verification: 1727222400"
}
```

The client signs `signedMessage` with the wallet key. `address` and `publicKey`
are both required and validated for the selected `chain`.

**Response `200`:** Connected wallet object. The wallet address is masked in
the response.

---

#### `DELETE /wallets/:id`

Disconnect (soft-delete) a wallet. Blocked if active NFTs or pending payouts exist.

**Response `200`:** `{ "message": "Wallet disconnected successfully", "walletId": 1 }`

**Response `409`:** Wallet has pending payouts or active NFTs.

---

#### `GET /wallets/:address/nfts`

List NFT token IDs owned by a Stellar wallet address. The controller applies
class-level `@Auth()` / bearer security, so supply a JWT.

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

Get the authenticated user's cached earnings total.

**Response `200`:**

```json
{
  "total": 2500.5,
  "currency": "USD"
}
```

---

#### `GET /earnings/dashboard` 🔒

Get a dashboard with earnings totals, category breakdown, and paginated
history. Optional query parameters: `page` (default `1`), `limit` (default
`20`), and `currency` (default `USD`).

**Response `200`:**

```json
{
  "totalEarned": 1250.5,
  "currency": "USD",
  "pendingPayout": 50,
  "paidOut": 200,
  "breakdown": { "royalties": 800, "subscriptions": 450.5 },
  "history": []
}
```

---

#### `GET /earnings/leaderboard`

Public at runtime (`@Public()`); returns top-earning creators who have opted
in. The controller also declares bearer authentication at class level, so the
generated Swagger operation may display the bearer scheme.

**Query parameters:** `page` (default `1`), `limit` (default `20`, max `100`),
`anonymize` (default `true`), and `anonymizeEarnings` (default `false`).

**Response `200`:**

```json
{
  "data": [
    {
      "rank": 1,
      "userId": null,
      "displayName": "Creator #1",
      "totalEarnings": 5000,
      "anonymized": true
    }
  ],
  "page": 1,
  "limit": 20,
  "total": 42,
  "totalPages": 3,
  "anonymize": true,
  "earningsExact": true,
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
  "totalEarnings": 500,
  "totalPaidOut": 100,
  "totalPending": 50,
  "availableBalance": 350
}
```

---

#### `POST /payouts/request`

Create a payout request for the authenticated user. The amount must meet the configured minimum/maximum and not exceed the user's available earnings balance. `method` must be `stellar` or `fiat`; alternatively, `destinations` can split the payout. A new request has status `pending`.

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
  "status": "pending"
}
```

For a split request, the response contains the created payouts, total amount,
and currency. Each destination uses either `percentage` or `amount`;
percentages must sum to 100, or amounts must sum to the request amount.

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

**Response `201`:**

```json
{
  "id": 5,
  "amount": 100.00,
  "transactionId": "tx_...",
  "stellarXdr": "AAAAAQAA...",
  "destination": "GDESTINATION...",
  "memo": "payout-5",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "expiresAt": "2026-07-27T12:05:00.000Z",
  "status": "pending"
}
```

`POST /payouts/prepare` is the canonical alias for
`POST /payouts/initiate-stellar`. An optional `priority` may be supplied; the
`critical` priority requires administrator privileges.

**Response `400`:** Payout not in approvable state or amount mismatch.

**Response `409`:** An unsigned transaction has already been prepared.

---

#### `GET /payouts/:id/receipt`

Download a payout receipt PDF (only available for completed payouts).

**Response `200`:** PDF file stream (`application/pdf`).

**Response `400`:** Payout not completed.

**Response `404`:** Payout or receipt not found.

---

### NFT / Mint

All NFT controller endpoints require `Authorization: Bearer <token>`. NFT
freeze administration endpoints use the separate `x-admin-secret` header and
an admin wallet signature (see below).

#### `POST /nfts/mint`

Mint a clip NFT through the synchronous mint operation. The authenticated user
must own the clip; the wallet must have sufficient XLM for network fees.

**Request body:**

```json
{
  "clipId": 42,
  "creatorWallet": "GC6XOTK6...",
  "collectionId": "viral-clips",
  "royaltyBps": 1000,
  "isSoulbound": false
}
```

`metadataUri`, platform/additional royalties, and `walletSignature` are
optional in the DTO. Production mints require `walletSignature`; omit it only
for local testing. `royaltyBps` is 0–1500; see the Swagger DTO for the complete
validation constraints.

**Response `201`:**

```json
{
  "collectionId": "viral-clips",
  "clipId": "42",
  "creatorWallet": "GC6XOTK6...",
  "metadataUri": "ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG",
  "royaltyBps": 1000,
  "royalties": [],
  "status": "minted"
}
```

#### `POST /nfts/:id/burn`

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

#### `POST /nfts/prepare-mint`

Prepare a Soroban mint transaction XDR for client-side signing. The clip must:
- not already be minted or minting
- not have been auto-posted to a social platform

**Request body:**

```json
{
  "clipId": 42,
  "walletAddress": "GC6XOTK6...",
  "collectionId": "viral-clips",
  "royaltyBps": 1000,
  "isSoulbound": false
}
```

`walletAddress` is required. `collectionId`, royalty settings, additional
recipients, `isSoulbound`, and a wallet authorization signature are optional.

**Response `201`:**

```json
{
  "xdr": "AAAAAQAA...",
  "clipId": 42,
  "tokenId": 42,
  "collectionId": "viral-clips",
  "metadataUri": "ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG",
  "royaltyBps": 1000,
  "isSoulbound": false,
  "to": "GC6XOTK6..."
}
```

The response contains an unsigned Soroban transaction XDR. The client wallet
signs and submits this transaction to the configured Stellar network.

**Responses:** `400` invalid input, ineligible/posted clip, or insufficient
wallet balance; `401` missing/invalid JWT or invalid optional wallet signature;
`403` caller does not own the clip; `404` clip not found; `409` clip already
minting/minted; `429` rate limit or wallet cooldown.

---

#### `POST /nfts/confirm-mint`

Confirm a mint after the client has signed and submitted the prepared XDR to
Stellar and the transaction is confirmed on-chain. This endpoint does not accept
the signed XDR itself.

**Request body:**

```json
{
  "clipId": 42,
  "mintAddress": "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4",
  "txHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

`txHash` is optional and, when provided, must be 64 hexadecimal characters.
`mintAddress` is the on-chain token identifier.

**Response `200`:** Confirmed mint record. Repeating the request with the same
confirmed token is idempotent.

---

#### `POST /nfts/batch-mint`

Mint multiple clips as NFTs in a single operation.

**Request body:**

```json
{
  "creatorWallet": "GC6XOTK6...",
  "clips": [
    { "clipId": "42", "metadataUri": "ipfs://QmExample42", "isSoulbound": false },
    { "clipId": "43" },
    { "clipId": "44" }
  ],
  "royaltyBps": 1000
}
```

**Response `201`:**

```json
{
  "success": true,
  "mintedCount": 2,
  "tokenIds": ["101", "103"],
  "partialFailures": [
    { "clipId": "44", "reason": "Posted clips cannot be minted" }
  ]
}
```

Batch minting is limited to 50 clips. Partial per-clip failures are returned in
`partialFailures`; the response is an object, not an array.

---

#### Asynchronous mint queue

For background processing, use `POST /nfts/enqueue-mint` with a
`MintNftDto` body (`clipId` as an integer, `creatorWallet`, and optional
collection/royalty/metadata fields). It returns `202 Accepted`:

```json
{ "jobId": "nft-mint-clip-42", "delayed": false, "delayMs": 0 }
```

Poll `GET /nfts/mint-status/{jobId}` (JWT required) for the job status. The
response includes BullMQ state and the high-level transaction state:

```json
{
  "jobId": "nft-mint-clip-42",
  "state": "completed",
  "txState": "confirmed",
  "attemptsMade": 1,
  "failedReason": null,
  "result": { "xdr": "AAAA...", "clipId": 42 }
}
```

---

### Subscriptions

All subscription endpoints require `Authorization: Bearer <token>`.

#### `POST /subscriptions/create-stellar`

Create a Stellar payment intent for a subscription plan. The
`/subscriptions/create-intent` route is an alias.

**Request body:**

```json
{
  "plan": "pro",
  "asset": "xlm",
  "amount": 10,
  "walletId": "wallet_abc123",
  "memo": "sub-pro-2026-07"
}
```

For `asset: "custom"`, provide `assetCode` and `assetIssuer`. The destination
can optionally be overridden with `destinationAddress`.

**Response `201`:**

```json
{
  "id": "pi_01HXYZ",
  "amount": 10,
  "asset": "xlm",
  "destination": "GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3",
  "memo": "sub-pro-2026-07",
  "expiresAt": "2026-07-26T13:00:00.000Z",
  "status": "pending",
  "assetIssuer": null
}
```

#### `GET /subscriptions/stellar/pending`

Returns the caller's unexpired pending payment intents (`200`); each item uses
the payment-intent response shape above.

#### `POST /subscriptions/stellar/verify`

Verify a payment and activate the subscription when confirmed. Provide
`paymentIntentId` and a 64-character hexadecimal `transactionHash` as query
parameters.

**Response `200`:** `{ "verified": true }` (or `false` if not confirmed).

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
1. Upload the source video as multipart form data.
   POST /videos/upload → { jobId, videoId, status: "accepted", ... }
   The upload endpoint creates the video and enqueues clip processing.

2. Poll the returned job ID.
   GET /clips/generate/{jobId}/status

3. Review generated clips, sorted by virality.
   GET /clips?videoId=7&sortBy=viralityScore&order=desc

4. Select the clips to keep.
   POST /clips/bulk-update
   { "clipIds": [42, 43], "updates": { "selected": true } }

5. (Optional) Delete unwanted clips.
   POST /clips/bulk-delete
   { "clipIds": [44, 46] }

6. (Optional) Set clip royalty before minting.
   PATCH /clips/42/royalty
   { "royaltyBps": 750 }

7. (Optional) Publish to connected social platforms.
   POST /clips/42/publish
   { "targetPlatforms": ["tiktok", "instagram"] }
   Poll GET /clips/42/posts for per-platform results.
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

3. Prepare the mint transaction (server builds unsigned Soroban XDR)
   POST /nfts/prepare-mint
   { clipId: 42, walletAddress: "GC6X...", royaltyBps: 1000 }
   →  { xdr: "AAAAAQAA...", tokenId: 42, metadataUri: "ipfs://..." }

4. User signs and submits the XDR with Freighter / Albedo wallet.

5. After Stellar confirms the transaction, record the mint with:
   POST /nfts/confirm-mint
   { clipId: 42, mintAddress: "C...", txHash: "<64-char-hex>" }

Alternative: `POST /nfts/enqueue-mint` queues server-side mint processing and
returns a `jobId`; poll `GET /nfts/mint-status/{jobId}`.
```

**Important constraints:**
- A clip that has been auto-posted (`postStatus = "posted"`) **cannot** be minted. This is enforced at both the guard and service layer.
- A clip can only be minted once. Attempting to mint a clip in `minting` or `minted` state returns `409 Conflict`.
- The creator wallet must hold at least 2 XLM to cover Stellar fees. The guard pre-checks this and returns `400` if the balance is insufficient.

---

## Pagination

Some list endpoints use a paginated response. The exact shape is endpoint
specific; for example, `GET /clips` returns:

```json
{
  "data": [{ "id": 42 }],
  "meta": {
    "total": 47,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

**Query parameters for `GET /clips`:**

| Param | Type | Default | Max | Description |
|---|---|---|---|---|
| `page` | integer | `1` | — | 1-based page number |
| `limit` | integer | `20` | `100` | Items per page |

For `GET /clips`, `limit` must be between 1 and 100. Other endpoints may use
different pagination parameters or response fields; see their Swagger schemas.

---

## API Versioning

The ClipCash API does not currently use URL versioning. All endpoints are served from the root path (e.g. `GET /clips`, not `GET /v1/clips`).

Breaking changes will be communicated via the changelog before being deployed.

For Swagger/OpenAPI documentation see:
- **Interactive UI:** [`http://localhost:3000/api/docs`](http://localhost:3000/api/docs) in development, or in production when `ENABLE_SWAGGER_UI=true`.
- **OpenAPI JSON:** [`http://localhost:3000/api/docs-json`](http://localhost:3000/api/docs-json); `npm run openapi:export` writes a local `openapi.json`.
- **Swagger conventions:** [docs/swagger.md](./swagger.md).
