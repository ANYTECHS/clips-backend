# Soroban NFT Contract Setup

## Overview

The ClipCash Soroban NFT contract is a Rust-based smart contract on the Stellar blockchain that handles video clip minting, ownership, and royalty management.

**Contract Location:** `contract/` directory at repository root

## Quick Start

### 1. Build the Contract

```bash
cd contract
cargo build --release --target wasm32-unknown-unknown
```

### 2. Optimize for Deployment

```bash
soroban contract optimize \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.wasm \
  --output-dir target/wasm32-unknown-unknown/release/
```

### 3. Deploy to Testnet

```bash
export SOROBAN_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
export SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"

CONTRACT_ID=$(soroban contract deploy \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.optimized.wasm \
  --source-account YOUR_SECRET_KEY \
  --network testnet)

echo "Deployed to: $CONTRACT_ID"
```

### 4. Initialize the Contract

```bash
soroban contract invoke \
  --id $CONTRACT_ID \
  --network testnet \
  --source-account YOUR_SECRET_KEY \
  -- initialize \
  --name "ClipCash NFTs" \
  --symbol "CLIP" \
  --admin YOUR_PUBLIC_KEY \
  --platform_royalty_bps 500
```

## Core Features

### 1. Ownership & Balance Views (ERC721-like)

```typescript
// Get the owner of a token
const owner = await nft.ownerOf(tokenId);

// Get balance of an address
const balance = await nft.balanceOf(ownerAddress);

// Get total supply
const totalSupply = await nft.totalSupply();
```

### 2. NFT Minting

```typescript
// Mint a new NFT with metadata and royalty settings
const tokenId = await nft.mint(
  creatorAddress,
  clipId,              // Unique clip ID
  metadataUri,         // IPFS or other decentralized storage URI
  creatorRoyaltyBps    // Royalty in basis points (e.g., 1000 = 10%)
);
```

### 3. Royalty Management

```typescript
// Get royalty info for a token
const (creatorBps, platformBps) = await nft.royaltyInfo(tokenId);

// Calculate royalty amount
const royaltyAmount = await nft.calculateRoyalty(salePrice, royaltyBps);
```

**Basis Points Formula:**
```
Royalty Amount = (Sale Price × Royalty BPS) / 10,000
```

Example:
- Sale Price: 1,000,000 stroops (0.1 XLM)
- Creator Royalty: 1,000 BPS (10%)
- Royalty Amount: (1,000,000 × 1,000) / 10,000 = 100,000 stroops

### Checked Royalty Math & Fractional Precision

- `calculate_royalty_checked`, `calculate_royalty_rounded`,
  `calculate_royalty_ceil`, and `calculate_fractional_royalty` use checked
  `i128` arithmetic. Invalid prices (negative or above
  `MAX_SAFE_SALE_PRICE = i128::MAX / 10_000`) and BPS above 10,000 return
  contract errors instead of panicking.
- `calculate_fractional_royalty(sale_price, royalty_bps)` returns
  `(amount, remainder)` where the exact royalty is
  `amount + remainder / 10_000` smallest units. This handles fractional
  royalty entitlements for 7-decimal Stellar assets without floating point.
- `calculate_royalty` / `calculate_royalty_checked` truncate toward zero;
  `calculate_royalty_rounded` rounds half up (recommended for settlement);
  `calculate_royalty_ceil` rounds any non-zero fraction up.
- `asset_scale(decimals)` returns `10^decimals` for assets with 0–7 decimals
  and `to_smallest_units` converts whole units to stroops/base units using
  checked multiplication.

### 6. Version & Existence Views

```typescript
// SemVer version of the deployed contract, currently "1.0.0"
const version = await nft.version();

// Fast on-chain token existence check (direct storage lookup)
const minted = await nft.exists(tokenId);
```

The contract version is defined by `VERSION` in `contract/src/lib.rs` and
exposed through the `version()` view. Deployment scripts record the on-chain
version and verify it against the expected version. See
[contract-versioning.md](contract-versioning.md) for the semantic versioning
policy.

### 4. Transfer & Approval

```typescript
// Transfer an NFT
await nft.transferFrom(fromAddress, toAddress, tokenId);

// Grant transfer approval to a spender
await nft.approve(ownerAddress, spenderAddress, tokenId);

// Get approved spender
const spender = await nft.approvedSpender(tokenId);
```

### 5. Admin Functions

```typescript
// Set collection name (admin only)
await nft.setName(newName);

// Set collection symbol (admin only)
await nft.setSymbol(newSymbol);

// Set platform royalty percentage (admin only)
await nft.setPlatformRoyaltyBps(newBps);

// Blacklist a clip (prevents new mints)
await nft.blacklistClip(clipId);

// Check if clip is blacklisted
const isBlacklisted = await nft.isClipBlacklisted(clipId);
```

## TypeScript Integration

### Using the Contract in Backend

```typescript
import { createClipCashNftBindings } from './src/nft/bindings';

// Initialize bindings
const nft = createClipCashNftBindings({
  contractId: process.env.SOROBAN_NFT_CONTRACT_ID,
  rpcUrl: process.env.SOROBAN_RPC_URL,
  networkPassphrase: process.env.SOROBAN_NETWORK_PASSPHRASE,
});

// View calls (read-only, no auth needed)
const owner = await nft.ownerOf(tokenId);
const metadata = await nft.metadataUri(tokenId);

// Admin operations return unsigned XDR
const tx = await nft.prepareSetName(adminPublicKey, 'New Name');
// Admin wallet signs and submits the XDR
```

### Location of Bindings

**TypeScript Wrapper:** `src/nft/bindings/clipcash-nft.ts`

This file provides:
- Typed method signatures for all contract functions
- Automatic ScVal encoding/decoding
- Helper methods for transaction building
- Read-only view call utilities

### Regenerating Bindings

If the contract surface changes, regenerate bindings:

```bash
soroban contract bindings typescript \
  --contract-id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --output-dir src/nft/bindings/generated
```

Then update the wrapper to match the new generated interface.

## Events

The contract emits events for key operations:

| Event | Parameters | When |
|-------|-----------|------|
| `initialized` | `admin, platform_royalty_bps` | Contract initialization |
| `mint` | `creator, token_id, clip_id, creator_royalty_bps` | NFT minted |
| `transfer` | `from, to, token_id` | Token transferred |
| `approve` | `owner, spender, token_id` | Approval granted |
| `clip_blacklisted` | `clip_id` | Clip blacklisted |
| `metadata_updated` | `field, value` | Metadata changed |

## Storage Model

The contract stores:

- **Token State**: Owner, balance, metadata URI, royalty settings
- **Clip Mappings**: Clip ID ↔ Token ID relationships
- **Approval**: Spender approval for each token
- **Admin Data**: Collection metadata, platform settings
- **Blacklist**: Blacklisted clip IDs

All storage is persistent and survives transaction boundaries.

## Error Handling

Common errors and their meanings:

| Code | Error | Cause |
|------|-------|-------|
| 1 | NotAuthorized | Caller lacks required authorization |
| 10 | TokenNotFound | Token ID does not exist |
| 21 | ClipAlreadyMinted | Clip already has an NFT |
| 22 | ClipBlacklisted | Clip is blacklisted |
| 23 | InvalidMetadataUri | Metadata URI is empty |
| 30 | InvalidRoyaltyBps | Royalty BPS > 10,000 |
| 50 | ContractNotInitialized | Contract not yet initialized |
| 51 | AlreadyInitialized | Contract already initialized |

See `contract/src/error.rs` for full error list.

## Metadata URI Format

Metadata URIs should point to JSON files on IPFS or similar decentralized storage:

```json
{
  "name": "Video Clip #42",
  "description": "A memorable moment captured",
  "image": "ipfs://QmXxxx...",
  "animation_url": "ipfs://QmYyyy...",
  "attributes": [
    { "trait_type": "Duration", "value": "60 seconds" },
    { "trait_type": "Creator", "value": "creator_username" }
  ]
}
```

The contract stores only the URI, not the metadata itself. Clients resolve the URI to retrieve metadata.

## Deployment Checklist

- [ ] Contract builds without errors: `cargo build --release --target wasm32-unknown-unknown`
- [ ] WASM is optimized: `soroban contract optimize`
- [ ] `VERSION` in `contract/src/lib.rs` matches `Cargo.toml` and the intended release version
- [ ] Admin secret key is set in environment
- [ ] Network is correct (testnet vs. mainnet)
- [ ] Contract deployed successfully
- [ ] Contract initialized with admin, name, symbol, royalty BPS
- [ ] TypeScript bindings updated and working
- [ ] Backend can read collection info (name, symbol, total supply)
- [ ] Creator can mint NFTs successfully
- [ ] Events are emitted and logged correctly

## Network Configuration

### Testnet

```env
SOROBAN_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"
SOROBAN_ADMIN_KEY="S..."  # Testnet key
```

### Mainnet (Future)

```env
SOROBAN_NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015"
SOROBAN_RPC_URL="https://soroban-mainnet.stellar.org"
SOROBAN_ADMIN_KEY="S..."  # Mainnet key
```

## Performance Notes

- **Minting**: ~5-10 seconds per NFT (depends on network load)
- **Queries**: <1 second for read-only view calls
- **Contract Size**: ~150-300 KB after optimization
- **Storage**: ~1-2 KB per token (varies with metadata URI length)

## Next Steps

1. Build and deploy the contract to testnet
2. Run minting tests with creators
3. Verify royalty calculations
4. Integrate with backend NFT service
5. Test with TypeScript bindings
6. Deploy to mainnet when ready

## Troubleshooting

### "contract not found"
- Verify contract ID is correct
- Check network passphrase matches deployment network
- Ensure RPC URL is accessible

### "insufficient balance"
- Admin account needs XLM for transaction fees
- Fund account on testnet: `stellar account create`

### "invalid metadata uri"
- Metadata URI cannot be empty
- Ensure IPFS hash is properly formatted

### "clip already minted"
- Each clip ID can only be minted once
- Use a unique clip ID for each NFT

## Support

For issues or questions:
1. Check `contract/README.md` for detailed reference
2. Review `contract/DEVELOPMENT.md` for development workflow
3. See contract source code in `contract/src/` for implementation details
4. Refer to [Soroban docs](https://soroban.stellar.org/docs)

