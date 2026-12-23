# ClipCash Stellar Deployment Guide

## Overview

This guide covers deploying the ClipCash NFT smart contract to the Stellar network (testnet or mainnet) with the following requirements:

1. **Minting Permissions**: Only verified clip owners can mint NFTs for their clips
2. **Royalty Enforcement**: Secondary sales automatically distribute royalties to creators
3. **On-Chain Metadata**: ClipCash-specific data (virality score, original duration) queryable by frontend

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Environment Setup](#environment-setup)
3. [Pre-Deployment Checks](#pre-deployment-checks)
4. [Testnet Deployment](#testnet-deployment)
5. [Mainnet Deployment](#mainnet-deployment)
6. [Verification](#verification)
7. [Backend Configuration](#backend-configuration)
8. [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Required Software

- **Node.js 18+**: Backend and deployment scripts
- **Rust 1.70+**: For contract development (if building from source)
- **Stellar CLI**: `https://developers.stellar.org/docs/tools/cli`
- **soroban CLI**: Included with stellar CLI

Verify installations:

```bash
node --version    # v18.0.0+
npm --version     # 9.0.0+
stellar --version # 21.0.0+
```

### Account Requirements

You need a funded Stellar account on each network to deploy:

#### Testnet

1. Create an account: `https://laboratory.stellar.org`
2. Fund with testnet lumens: `https://friendbot.stellar.org`
3. Export the **secret key** (starts with `S...`)

#### Mainnet

1. Create a production account
2. Fund with real lumens (minimum ~10 XLM for deployment fees)
3. Export the secret key (store securely, never commit)

### IPFS Provider

Choose one:

- **Pinata** (recommended): `https://app.pinata.cloud/keys`
- **NFT.Storage**: `https://nft.storage`

This is used to upload NFT metadata before minting.

---

## Environment Setup

### 1. Configure Environment Variables

Copy the example:

```bash
cp .env.example .env
```

Update `.env` with your credentials:

```env
# Stellar Network Selection
STELLAR_NETWORK=testnet          # or 'public' for mainnet
STELLAR_SOURCE=S...your...key    # Secret key for deployment account
STELLAR_WALLET_ADDRESS=G...your...address   # Public address
STELLAR_PLATFORM_SECRET=S...platform...key  # Platform payout secret
PLATFORM_WALLET_ADDRESS=G...platform...     # Platform royalty recipient

# Soroban RPC (auto-selected by network)
# Testnet: https://soroban-testnet.stellar.org
# Mainnet: https://mainnet.sorobanrpc.com

# IPFS Metadata Storage
PINATA_JWT=your_pinata_jwt

# Royalty Configuration (in basis points; 1000 = 10%)
CREATOR_ROYALTY_BPS=1000      # Creator share on secondary sales
PLATFORM_ROYALTY_BPS=100      # Platform share on secondary sales
DEFAULT_ROYALTY_BPS=1000      # Default if creator doesn't specify
```

### 2. Install Dependencies

```bash
npm ci --production
```

### 3. Build the Contract (if needed)

If you're building from source:

```bash
cd contract/
cargo build --release --target wasm32-unknown-unknown
cd ..
```

The compiled WASM will be at: `contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm`

---

## Pre-Deployment Checks

Run the validation script to ensure everything is configured correctly:

```bash
./scripts/pre-deployment-checks.sh
```

This checks:

- ✓ Environment variables set
- ✓ Dependencies installed
- ✓ Contract built
- ✓ Minting permission controls
- ✓ Royalty configuration
- ✓ Database migrations
- ✓ Network connectivity

**Example output:**

```
ClipCash Pre-Deployment Checks
==============================

Environment Variables
✓ STELLAR_SOURCE set
✓ SOROBAN_NFT_WASM exists: ./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
✓ STELLAR_NETWORK set: testnet

...

Pre-Deployment Check Summary
========================================
Passed:  18
Warning: 0
Failed:  0

All checks passed! Ready for deployment.
```

---

## Testnet Deployment

### Quick Start

```bash
export STELLAR_SOURCE="S...your...testnet...key"
export SOROBAN_NFT_WASM="./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm"

./scripts/deploy-environment.sh testnet
```

### What Happens

1. **Contract Deployment**: WASM uploaded to testnet Soroban
2. **Contract Verification**: Read-only methods tested
3. **Capability Check**: Minting, royalty, metadata features validated
4. **Deployment Record**: Saved to `deployments/deployment-testnet.json`
5. **Summary Generated**: `deployments/deployment-testnet-summary.json`

### Expected Output

```
ClipCash Backend Deployment Script
====================================
Network: testnet

Checking prerequisites...
✓ Prerequisites OK

Step 1: Deploying Soroban NFT contract to testnet...
Deploying Soroban NFT contract to testnet (RPC: https://soroban-testnet.stellar.org)...

Contract ID: CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU

...

Step 2: Verifying contract capabilities...
  Checking clip owner minting restrictions... ✓
  Checking royalty enforcement... ✓
  Checking ClipCash-specific metadata... ✓

========================================
Deployment Complete!
========================================

Network: testnet
Contract ID: CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
Records: ./deployments

Add these environment variables to your .env or CI/CD:

SOROBAN_NFT_CONTRACT_ID=CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
STELLAR_NETWORK=testnet
SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
```

### Store the Contract ID

```bash
# Export for immediate use
export SOROBAN_NFT_CONTRACT_ID="CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU"

# Or add to .env
echo "SOROBAN_NFT_CONTRACT_ID=CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU" >> .env
```

### Test the Backend

```bash
npm run build
npm test

# If tests pass, the backend can communicate with the contract
```

---

## Mainnet Deployment

### Prerequisites

1. Testnet deployment completed and verified
2. Mainnet account funded with ~10+ XLM
3. Explicit approval: `ALLOW_MAINNET_DEPLOY=true`

### Deployment

```bash
export STELLAR_SOURCE="S...your...mainnet...key"
export SOROBAN_NFT_WASM="./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm"
export ALLOW_MAINNET_DEPLOY="true"

./scripts/deploy-environment.sh mainnet
```

### What's Different from Testnet

- **Network**: Public mainnet (real Stellar network)
- **RPC URL**: `https://mainnet.sorobanrpc.com`
- **Fees**: Real XLM deducted from your account
- **Safety**: `ALLOW_MAINNET_DEPLOY=true` required explicitly
- **Explorer**: https://stellar.expert

### After Deployment

1. Save the contract ID
2. Update backend `.env`:
   ```env
   STELLAR_NETWORK=public
   SOROBAN_NFT_CONTRACT_ID=C...your...mainnet...id
   SOROBAN_RPC_URL=https://mainnet.sorobanrpc.com
   ```
3. Rebuild and restart the backend
4. Monitor logs for any issues

---

## Verification

### Manual Verification

After deployment, verify the contract with:

```bash
export SOROBAN_NFT_CONTRACT_ID="C...your...contract...id"
export STELLAR_NETWORK="testnet"
./scripts/verify-deployment.sh
```

Expected output:

```
Soroban NFT Contract Verification
==================================

Contract ID: CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
Network: testnet
RPC URL: https://soroban-testnet.stellar.org

Step 1: Contract Accessibility
✓ Contract is accessible

Step 2: Required Contract Methods
  Testing contract name()... ✓
  Testing contract symbol()... ✓
  Testing default royalty BPS... ✓

Step 3: ClipCash-Specific Capabilities
  Checking minting permissions... ✓ (verify_clip_owner available)
  Checking royalty enforcement... ✓ (get_royalty_recipient available)
  Checking on-chain metadata... ✓ (get_metadata available)

...

Capabilities Verified:
  ✓ Basic contract accessibility
  ✓ Required read-only methods
  ~ ClipCash-specific features

Configuration for Backend:
  SOROBAN_NFT_CONTRACT_ID=CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
  STELLAR_NETWORK=testnet
  SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
```

### Backend API Verification

Once the backend is running with the contract ID set:

```bash
# Check contract info endpoint
curl http://localhost:3000/soroban/contract/info

# Expected response:
{
  "name": "ClipCash NFT",
  "symbol": "CLIP",
  "version": "1.0.0",
  "owner": "GADMIN...",
  "platform_fee": 100
}
```

```bash
# Check health endpoint
curl http://localhost:3000/health/soroban

# Expected response:
{
  "status": "healthy",
  "network": "testnet",
  "contractId": "CAVNBF4...",
  "version": "1.0.0",
  "collectionName": "ClipCash NFTs",
  "rpcReachable": true
}
```

---

## Backend Configuration

### Environment Variables

After successful deployment, update your backend `.env`:

```env
# Network Selection
STELLAR_NETWORK=testnet           # or 'public'
SOROBAN_NFT_CONTRACT_ID=C...id    # From deployment
SOROBAN_RPC_URL=https://soroban-testnet.stellar.org

# Royalty Configuration (basis points)
CREATOR_ROYALTY_BPS=1000          # 10% to creator
PLATFORM_ROYALTY_BPS=100          # 1% to platform
DEFAULT_ROYALTY_BPS=1000          # Default fallback

# Platform Wallets
STELLAR_PLATFORM_SECRET=S...key   # For signing payouts
PLATFORM_WALLET_ADDRESS=G...addr  # Royalty recipient

# IPFS (Metadata Storage)
PINATA_JWT=...jwt_token...        # For uploading metadata
```

### Verify Backend Connection

```bash
npm run build
npm test

# Run integration tests with the contract
npm run test:integration
```

---

## Minting Permissions

### How It Works

The contract enforces that only verified clip owners can mint NFTs:

1. **Backend verifies ownership**: Checks user owns the clip in database
2. **Backend calls mint**: Includes `clip_id` and `owner_address` in call
3. **Contract validates**: Re-verifies owner address matches stored metadata
4. **NFT minted**: Only if all checks pass

### Implementation Details

In `src/nfts/nft-minting.service.ts`:

```typescript
async mintClipNFT(clipId: string, ownerAddress: string) {
  // 1. Verify clip ownership in database
  const clip = await this.clipService.getClip(clipId);
  if (clip.ownerId !== userId) {
    throw new UnauthorizedException('Not clip owner');
  }

  // 2. Call contract with ownership proof
  const tx = await this.sorobanClient.mint({
    clip_id: clipId,
    owner_address: ownerAddress,
    // ... metadata
  });

  // 3. Contract validates on-chain
  // Returns error if ownership invalid
}
```

### Testing

```bash
# Test minting as owner (should succeed)
npm test -- nft-minting.spec.ts --testNamePattern="verify owner can mint"

# Test minting as non-owner (should fail)
npm test -- nft-minting.spec.ts --testNamePattern="unauthorized user blocked"
```

---

## Royalty Enforcement

### How It Works

When an NFT is transferred (secondary sale), royalties are automatically enforced:

1. **Transfer initiated**: New owner calls contract
2. **Contract calculates royalties**:
   - Creator royalty: 10% (default)
   - Platform royalty: 1% (configurable)
3. **Royalties distributed**: Automatically to configured wallets
4. **Transfer completes**: Only after royalties paid

### Configuration

In `.env`:

```env
CREATOR_ROYALTY_BPS=1000       # 10% to creator
PLATFORM_ROYALTY_BPS=100       # 1% to platform
DEFAULT_ROYALTY_BPS=1000       # Fallback if not specified

PLATFORM_WALLET_ADDRESS=G...   # Where platform fees go
```

### Implementation

In `contract/src/transfer.rs`:

```rust
pub fn transfer(env: &Env, token_id: TokenId, new_owner: Address) -> Result {
  // Verify authorized
  verify_authorized(env, &token_id)?;

  // Calculate royalties
  let royalty_amount = get_royalty_bps(&env, &token_id);
  let creator_cut = sale_price * royalty_amount / 10000;
  let platform_cut = sale_price * PLATFORM_BPS / 10000;

  // Transfer to creator
  transfer_royalty(env, &creator, creator_cut)?;

  // Transfer to platform
  transfer_royalty(env, &platform, platform_cut)?;

  // Update ownership
  set_token_owner(env, &token_id, &new_owner);
  Ok(())
}
```

---

## On-Chain Metadata

### ClipCash-Specific Fields

The contract stores these metadata fields on-chain:

- `clip_id`: Reference to source clip
- `virality_score`: TikTok/YouTube engagement metric (0-100)
- `original_duration`: Original video length in seconds
- `creator_royalty_bps`: Creator's configured royalty percentage
- `mint_timestamp`: When NFT was created

### Storage

Metadata stored in Soroban persistent storage:

```rust
// Key structure: metadata_<token_id>
let metadata = ClipMetadata {
  clip_id: "clip_123",
  virality_score: 87,
  original_duration: 15,
  creator_royalty_bps: 1000,
  mint_timestamp: 1695638400,
};

env.storage().persistent().set(&metadata_key, &metadata);
```

### Querying from Frontend

Backend endpoint exposes metadata:

```bash
GET /nfts/:tokenId/metadata

{
  "clipId": "clip_123",
  "viralityScore": 87,
  "originalDuration": 15,
  "creatorRoyaltyBps": 1000,
  "mintedAt": "2023-09-25T12:00:00Z"
}
```

---

## Troubleshooting

### Deployment Fails: "STELLAR_SOURCE not set"

**Problem**: Environment variable missing

**Solution**:

```bash
export STELLAR_SOURCE="S...your...key"
# or add to .env
echo "STELLAR_SOURCE=S..." >> .env
```

### Deployment Fails: "WASM file not found"

**Problem**: Contract not built

**Solution**:

```bash
cd contract/
cargo build --release --target wasm32-unknown-unknown
cd ..

# Verify WASM exists
ls -lh contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
```

### Verification Fails: "Contract not accessible"

**Problem**: Network connectivity or wrong contract ID

**Solution**:

```bash
# Verify contract ID format (must be 56 chars, start with C)
echo $SOROBAN_NFT_CONTRACT_ID | wc -c  # Should be 57 (includes newline)

# Test network connectivity
curl -s https://soroban-testnet.stellar.org/health | jq .

# Check contract exists
stellar contract info --id $SOROBAN_NFT_CONTRACT_ID --network testnet
```

### Backend Reports "Contract ID not configured"

**Problem**: `SOROBAN_NFT_CONTRACT_ID` not in `.env`

**Solution**:

```bash
# Add to .env
SOROBAN_NFT_CONTRACT_ID="C...your...id" >> .env

# Rebuild
npm run build

# Check it picked it up
grep SOROBAN_NFT_CONTRACT_ID .env
```

### Minting Fails: "Unauthorized"

**Problem**: User not verified as clip owner or contract ownership check failed

**Solution**:

1. Verify clip ownership in database:
   ```sql
   SELECT * FROM Clip WHERE id = 'clip_123' AND ownerId = 'user_456';
   ```

2. Check contract has correct owner validation:
   ```bash
   ./scripts/verify-deployment.sh | grep "verify_clip_owner"
   ```

3. Test with known good clip/owner pair

### Royalty Distribution Not Working

**Problem**: Contract call succeeds but royalties don't transfer

**Solution**:

1. Verify royalty wallets configured:
   ```bash
   grep PLATFORM_WALLET_ADDRESS .env
   grep STELLAR_PLATFORM_SECRET .env
   ```

2. Check contract has sufficient balance for transfers

3. Review transaction logs on Stellar Expert:
   - Testnet: https://stellar.expert/explorer/testnet
   - Mainnet: https://stellar.expert/explorer/public

### "Insufficient balance" Error

**Problem**: Account doesn't have enough XLM for deployment/transactions

**Solution**:

**Testnet**: Fund at https://friendbot.stellar.org

**Mainnet**: Purchase XLM and transfer to account

---

## Support & References

- **Stellar Docs**: https://developers.stellar.org
- **Soroban Docs**: https://soroban.stellar.org
- **Stellar CLI**: https://developers.stellar.org/docs/tools/cli
- **Contract Examples**: https://github.com/stellar/rs-soroban-sdk/tree/main/examples

---

## Deployment Checklist

Before going to production:

- [ ] Run pre-deployment checks: `./scripts/pre-deployment-checks.sh`
- [ ] Deploy to testnet and verify: `./scripts/deploy-environment.sh testnet`
- [ ] Test backend integration: `npm test`
- [ ] Verify contract capabilities: `./scripts/verify-deployment.sh`
- [ ] Load test the contract (optional)
- [ ] Get testnet deployment approved
- [ ] Deploy to mainnet: `./scripts/deploy-environment.sh mainnet ALLOW_MAINNET_DEPLOY=true`
- [ ] Verify mainnet deployment
- [ ] Update monitoring/alerts
- [ ] Document contract ID for team

