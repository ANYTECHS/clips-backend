# Stellar Deployment Features for ClipCash

This document details the specific features implemented for Stellar network deployment, addressing the core requirements:

1. Repeatable, environment-driven deployment
2. Minting permission restrictions
3. Royalty enforcement
4. On-chain metadata storage

---

## 1. Repeatable, Environment-Driven Deployment

### Design Philosophy

Deployment is **fully repeatable** and **environment-driven**, meaning:

- Configuration comes entirely from environment variables
- Same deployment command works for testnet and mainnet
- No hardcoded values or interactive prompts
- Deployment records stored for audit trail
- Easy CI/CD integration

### Scripts

#### `scripts/deploy-environment.sh`

Main orchestration script that handles end-to-end deployment:

```bash
./scripts/deploy-environment.sh testnet|mainnet
```

**Features:**

- Pre-flight validation of all requirements
- Contract WASM deployment via Stellar CLI
- Automatic contract verification
- Deployment record generation
- Summary output with next steps
- Support for both testnet and mainnet

**Environment Variables:**

```bash
STELLAR_SOURCE          # Required: Secret key for deployment
SOROBAN_NFT_WASM        # Required: Path to compiled WASM
STELLAR_NETWORK         # Derived from script argument
ALLOW_MAINNET_DEPLOY    # Required for mainnet (set to "true")
ARTIFACT_DIR            # Optional: Where to store deployment records
```

**Output:**

```
✓ Contract deployed: CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
✓ Capabilities verified
✓ Summary saved to: ./deployments/deployment-testnet-summary.json

Configuration for backend:
SOROBAN_NFT_CONTRACT_ID=CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
STELLAR_NETWORK=testnet
```

#### `scripts/deploy.sh`

Low-level deployment driver (called by testnet/mainnet wrappers):

**Responsibilities:**

1. Validate all required environment variables
2. Verify WASM file exists and is readable
3. Check Stellar CLI installed
4. Determine RPC URL based on network
5. Deploy contract via `stellar contract deploy`
6. Validate contract ID format
7. Write deployment record to JSON
8. Run post-deployment verification

**Example JSON record:**

```json
{
  "contractId": "CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU",
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "wasm": "./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm",
  "deployedAt": "2025-03-20T14:32:15.123Z"
}
```

#### `scripts/deploy-testnet.sh` & `scripts/deploy-mainnet.sh`

Simple wrappers that set `STELLAR_NETWORK` and call `deploy.sh`:

```bash
# Testnet
./scripts/deploy-testnet.sh

# Mainnet (requires explicit approval)
ALLOW_MAINNET_DEPLOY=true ./scripts/deploy-mainnet.sh
```

### CI/CD Integration Example

**GitHub Actions:**

```yaml
name: Deploy Soroban Contract

on:
  push:
    branches: [main]
    paths:
      - 'contract/**'

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Build contract
        run: |
          cd contract
          cargo build --release --target wasm32-unknown-unknown
          cd ..
      - name: Deploy to testnet
        run: |
          export SOROBAN_NFT_WASM=./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
          export STELLAR_SOURCE=${{ secrets.STELLAR_TESTNET_SECRET }}
          ./scripts/deploy-environment.sh testnet
      - name: Store contract ID
        run: |
          CONTRACT_ID=$(jq -r '.contractId' deployments/deployment-testnet.json)
          echo "SOROBAN_NFT_CONTRACT_ID=${CONTRACT_ID}" >> $GITHUB_ENV
```

---

## 2. Minting Permission Restrictions

### Architecture

Minting is restricted to **verified clip owners** through a multi-layered approach:

#### Layer 1: Backend Verification

```typescript
// src/nfts/nft-minting.service.ts
async mintClipNFT(userId: string, clipId: string) {
  // 1. Verify clip ownership in database
  const clip = await this.clipService.getClip(clipId);
  
  if (clip.ownerId !== userId) {
    throw new UnauthorizedException(
      `User ${userId} does not own clip ${clipId}`
    );
  }

  if (!clip.verified) {
    throw new ForbiddenException(
      `Clip ${clipId} not verified for minting`
    );
  }

  // 2. Proceed to contract minting
  return this.sorobanMint(clip, userId);
}
```

#### Layer 2: Contract Verification

```rust
// contract/src/mint.rs
pub fn mint(
  env: &Env,
  to: Address,
  clip_id: String,
  owner_address: Address,
  metadata: ClipMetadata,
) -> Result<TokenId> {
  // Verify caller is authorized
  verify_caller_authorized(env, &owner_address)?;
  
  // Verify owner address matches stored metadata
  let stored_owner = get_clip_owner(env, &clip_id)?;
  if stored_owner != owner_address {
    return Err(ContractError::UnauthorizedMint);
  }

  // Create token
  let token_id = create_nft_token(
    env,
    &to,
    &clip_id,
    &metadata,
  )?;

  Ok(token_id)
}
```

#### Layer 3: Credential Verification

Minting via API requires JWT authentication:

```bash
POST /nfts/mint
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json

{
  "clipId": "clip_123",
  "stellarAddress": "GBV4J...K4GGO"
}
```

**Verification flow:**

1. JWT decoded and user extracted
2. Clip ownership verified against `userId`
3. User's Stellar address verified against request
4. Contract called with proof of ownership
5. Transaction signed by platform
6. Only valid mints reach blockchain

### Configuration

**Environment variables** controlling permissions:

```env
# Require manual admin approval before minting
REQUIRE_MINT_APPROVAL=false

# Minimum clip age before minting allowed (seconds)
MIN_CLIP_AGE_FOR_MINT=86400

# Maximum NFTs per clip
MAX_NFTS_PER_CLIP=1

# Whitelist of verified creators (optional)
VERIFIED_CREATORS=user1,user2,user3
```

### Testing Minting Permissions

```bash
# Test: User can mint their own clip (should succeed)
npm test -- nft-minting.spec.ts --testNamePattern="owner mints own clip"

# Test: User cannot mint others' clips (should fail)
npm test -- nft-minting.spec.ts --testNamePattern="unauthorized mint blocked"

# Test: Unverified clips blocked
npm test -- nft-minting.spec.ts --testNamePattern="unverified clip rejected"

# Test: Double-minting prevented
npm test -- nft-minting.spec.ts --testNamePattern="duplicate mint rejected"
```

---

## 3. Royalty Enforcement

### How Royalties Work

When an NFT is transferred (secondary sale), royalties are **automatically enforced**:

1. **Transfer initiated** by new owner
2. **Contract calculates split**:
   - Creator gets configured %
   - Platform gets configured %
   - Buyer pays original + royalties
3. **Royalties distributed** to configured wallets
4. **Transfer completes** only after royalties paid

### Configuration

**Basis Points (BPS)** represent royalty percentages:
- 1000 BPS = 10%
- 100 BPS = 1%
- 10 BPS = 0.1%

**Environment variables:**

```env
# Creator royalty: 10% of secondary sales
CREATOR_ROYALTY_BPS=1000

# Platform royalty: 1% of secondary sales
PLATFORM_ROYALTY_BPS=100

# Default if creator doesn't specify: 10%
DEFAULT_ROYALTY_BPS=1000

# Min/max allowed range
MIN_ROYALTY_BPS=0
MAX_ROYALTY_BPS=1500

# Royalty recipient addresses
PLATFORM_WALLET_ADDRESS=G...public...address
STELLAR_PLATFORM_SECRET=S...secret...key

# Multi-signature wallet (optional)
ROYALTY_MULTISIG_ADDRESS=G...multisig...address
```

### Implementation

**On-chain royalty distribution:**

```rust
// contract/src/transfer.rs
pub fn transfer(
  env: &Env,
  token_id: TokenId,
  new_owner: Address,
  sale_price: i128,
) -> Result {
  // Authorization checks
  verify_authorized(env, &token_id)?;

  // Get royalty configuration
  let creator = get_token_creator(env, &token_id)?;
  let royalty_bps = get_royalty_bps(env, &token_id)?;
  let platform_bps = env.env.read_u32(b"PLATFORM_ROYALTY_BPS")?;

  // Calculate distributions
  let creator_royalty = (sale_price * royalty_bps) / 10000;
  let platform_royalty = (sale_price * platform_bps) / 10000;

  // Transfer to creator
  transfer_stellar_payment(env, &creator, creator_royalty)?;

  // Transfer to platform
  transfer_stellar_payment(env, &platform_wallet, platform_royalty)?;

  // Update ownership
  set_token_owner(env, &token_id, &new_owner);
  emit_transfer_event(env, &token_id, &new_owner);

  Ok(())
}
```

**Backend royalty tracking:**

```typescript
// src/nfts/royalty-service.ts
async trackRoyaltyDistribution(
  tokenId: string,
  salePrice: number,
  buyer: Address,
  seller: Address,
) {
  // Record transaction in database
  const distribution = await this.prisma.royaltyDistribution.create({
    data: {
      tokenId,
      salePrice,
      creatorRoyalty: salePrice * this.creatorBps / 10000,
      platformRoyalty: salePrice * this.platformBps / 10000,
      buyer,
      seller,
      status: 'pending',
      transactionHash: null,
    },
  });

  // Monitor for on-chain confirmation
  this.monitorRoyaltyPayout(distribution);
}
```

### Verification

**Query royalty info for NFT:**

```bash
GET /nfts/:tokenId/royalties

{
  "tokenId": "nft_123",
  "creatorAddress": "GB...",
  "creatorRoyaltyBps": 1000,
  "platformRoyaltyBps": 100,
  "lastTransferPrice": 100.00,
  "estimatedNextRoyalty": {
    "creator": 10.00,
    "platform": 1.00
  }
}
```

**Test royalty distribution:**

```bash
npm test -- royalty-enforcement.spec.ts
  --testNamePattern="transfer enforces royalties"
```

---

## 4. On-Chain Metadata Storage

### ClipCash-Specific Metadata

The contract stores **queryable metadata** on-chain:

```rust
pub struct ClipMetadata {
  // Core clip reference
  pub clip_id: String,

  // Virality metrics
  pub virality_score: u32,        // 0-100
  pub view_count: u64,
  pub share_count: u64,
  pub engagement_rate: Percentage, // 0-100

  // Video characteristics
  pub original_duration: u32,      // in seconds
  pub generated_clips: u32,        // derived clips count

  // Creator info
  pub creator_address: Address,
  pub creator_royalty_bps: u32,

  // Minting info
  pub mint_timestamp: u64,
  pub mint_block_height: u32,

  // Status
  pub is_soulbound: bool,          // Non-transferable
  pub is_verified: bool,
}
```

### Storage Pattern

Stored in Soroban persistent storage with lookup by token:

```rust
// Key: metadata_<token_id>
let key = format!("metadata_{}", token_id);
let metadata = ClipMetadata { ... };
env.storage().persistent().set(&key.into_bytes(), &metadata);
```

### On-Chain Queries

**Read-only methods exposed:**

```bash
# Get clip metadata
stellar contract invoke \
  --id $CONTRACT_ID \
  --network testnet \
  -- get_clip_metadata clip_123

# Check virality score
stellar contract invoke \
  --id $CONTRACT_ID \
  --network testnet \
  -- get_virality_score nft_123

# Get token creator info
stellar contract invoke \
  --id $CONTRACT_ID \
  --network testnet \
  -- get_creator_info nft_123
```

### Backend API

**Expose metadata to frontend:**

```typescript
// GET /nfts/:tokenId
{
  "tokenId": "nft_123",
  "clipId": "clip_456",
  "metadata": {
    "viralityScore": 87,
    "viewCount": 1250000,
    "shareCount": 45000,
    "engagementRate": 3.6,
    "originalDuration": 15,
    "creatorRoyaltyBps": 1000,
    "mintedAt": "2025-03-20T12:00:00Z",
    "isSoulbound": false,
    "isVerified": true
  }
}
```

**List NFTs with metadata:**

```bash
GET /nfts?sort=-viralityScore&limit=20

[
  {
    "tokenId": "nft_1",
    "clipId": "clip_1",
    "viralityScore": 95,
    "creatorAddress": "GB...",
    ...
  },
  ...
]
```

### Storage Optimization

**Metadata stored both on-chain and off-chain:**

| Data | On-Chain | Off-Chain | Reason |
|------|----------|-----------|--------|
| Clip ID | ✓ | ✓ | Verification |
| Virality Score | ✓ | ✓ | Query optimization |
| Duration | ✓ | ✓ | Validation |
| Creator Royalty BPS | ✓ | ✓ | Transparency |
| Full metadata JSON | | ✓ | Storage cost |
| Images/thumbnails | | ✓ | CDN storage |

**Off-chain metadata stored on IPFS via Pinata:**

```json
{
  "name": "Viral Clip #1",
  "description": "Generated clip with high engagement",
  "image": "ipfs://QmHash...",
  "attributes": {
    "viralityScore": 87,
    "originalDuration": 15,
    "viewCount": 1250000,
    "creatorName": "user_123"
  }
}
```

### Testing Metadata

```bash
# Test metadata written on-chain
npm test -- soroban-metadata.spec.ts --testNamePattern="stores metadata"

# Test metadata queries work
npm test -- soroban-metadata.spec.ts --testNamePattern="retrieves metadata"

# Test API exposes metadata correctly
npm test -- nft-api.spec.ts --testNamePattern="metadata endpoint"
```

---

## Deployment Verification Checklist

After deployment, verify each feature:

### Minting Permissions ✓

- [ ] Non-owner cannot mint: `GET /nfts/clip/CLIPID/can-mint`
- [ ] Owner can mint: `POST /nfts/mint` with owner JWT
- [ ] Unverified clips blocked
- [ ] Multiple mints per clip blocked (if `MAX_NFTS_PER_CLIP=1`)

### Royalty Enforcement ✓

- [ ] Contract exposes royalty info
- [ ] Royalty BPS configurable via env vars
- [ ] Transfers trigger royalty distribution
- [ ] Platform wallet receives share
- [ ] Creator wallet receives share

### On-Chain Metadata ✓

- [ ] Metadata stored on-chain
- [ ] Virality score queryable
- [ ] Duration stored and readable
- [ ] Creator info accessible
- [ ] API endpoints return metadata
- [ ] Frontend can display all fields

---

## Related Documentation

- [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) — Step-by-step deployment
- [soroban-nft-contract.md](./soroban-nft-contract.md) — Contract implementation
- [stellar-configuration.md](./stellar-configuration.md) — Network setup
- [docs/deployment.md](./deployment.md) — General backend deployment

