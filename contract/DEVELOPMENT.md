# ClipCash NFT Contract Development Guide

## Setup

### Prerequisites

Install the required tools:

1. **Rust & Cargo**
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   rustup update
   rustup target add wasm32-unknown-unknown
   ```

2. **Soroban CLI**
   ```bash
   cargo install --locked soroban-cli
   soroban --version
   ```

3. **stellar-cli** (for contract operations)
   ```bash
   npm install -g stellar-cli
   # Or via Homebrew:
   brew install stellar/tap/stellar-cli
   ```

## Development Workflow

### 1. Build the Contract

```bash
cd contract
cargo build --release --target wasm32-unknown-unknown
```

**Output:**
- Raw WASM: `target/wasm32-unknown-unknown/release/clipcash_nft.wasm` (~1-2 MB)

### 2. Optimize WASM (Recommended)

```bash
soroban contract optimize \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.wasm
```

**Output:**
- Optimized WASM: `target/wasm32-unknown-unknown/release/clipcash_nft.optimized.wasm` (~100-300 KB)

Always use the optimized version for deployment to save on fees.

### 3. Deploy to Testnet

#### Step 1: Set up Environment Variables

Create `.env.soroban`:

```bash
export SOROBAN_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
export SOROBAN_RPC_URL="https://soroban-testnet.stellar.org"
export ADMIN_SECRET_KEY="SXXX..."  # Your secret key
export ADMIN_PUBLIC_KEY="GXXX..."  # Your public key
```

Load environment:
```bash
source .env.soroban
```

#### Step 2: Deploy Contract

```bash
CONTRACT_ID=$(soroban contract deploy \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.optimized.wasm \
  --source-account $ADMIN_SECRET_KEY \
  --network testnet)

echo "Contract ID: $CONTRACT_ID"
export SOROBAN_NFT_CONTRACT_ID=$CONTRACT_ID
```

#### Step 3: Initialize Contract

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --source-account $ADMIN_SECRET_KEY \
  -- initialize \
  --name "ClipCash NFTs" \
  --symbol "CLIP" \
  --admin "$ADMIN_PUBLIC_KEY" \
  --platform_royalty_bps 500
```

### 4. Verify Deployment

Check collection metadata:

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  -- name
```

## Testing

### Unit Tests

```bash
cd contract
cargo test
```

### Integration Tests (Coming Soon)

Will test contract interactions with Soroban test environment.

## Common Operations

### Mint an NFT

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --source-account $CREATOR_SECRET_KEY \
  -- mint \
  --creator "$CREATOR_PUBLIC_KEY" \
  --clip_id 1 \
  --metadata_uri "ipfs://QmXxxx..." \
  --creator_royalty_bps 1000
```

### Query Owner

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  -- owner_of \
  --token_id 1
```

### Check Balance

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  -- balance_of \
  --owner "$OWNER_PUBLIC_KEY"
```

### Get Royalty Info

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  -- royalty_info \
  --token_id 1
```

### Blacklist a Clip (Admin)

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --source-account $ADMIN_SECRET_KEY \
  -- blacklist_clip \
  --clip_id 1
```

## TypeScript Integration

The backend has TypeScript bindings at `src/nft/bindings/clipcash-nft.ts`.

### Regenerate Bindings

After contract updates, regenerate bindings:

```bash
soroban contract bindings typescript \
  --contract-id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --output-dir src/nft/bindings/generated
```

Then manually update the wrapper in `src/nft/bindings/clipcash-nft.ts` to match the new surface.

### Usage in Backend

```typescript
import { createClipCashNftBindings } from '../nft/bindings';

const nft = createClipCashNftBindings({
  contractId: process.env.SOROBAN_NFT_CONTRACT_ID!,
  rpcUrl: process.env.SOROBAN_RPC_URL!,
  networkPassphrase: process.env.SOROBAN_NETWORK_PASSPHRASE!,
});

// View call
const owner = await nft.ownerOf(tokenId);
const royalties = await nft.royaltyInfo(tokenId);

// Admin transaction (unsigned XDR)
const tx = await nft.prepareSetName(adminPublicKey, 'New Name');
// Sign with admin's wallet and submit
```

## Debugging

### View Contract Logs

Soroban doesn't have traditional logging yet, but you can emit events and inspect them:

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  -- [operation] \
  2>&1 | grep -i "event\|error"
```

### Check Contract State

Use the RPC to query storage:

```bash
curl -X POST https://soroban-testnet.stellar.org \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getContractData",
    "params": {
      "contractId": "'$SOROBAN_NFT_CONTRACT_ID'",
      "key": "..."
    }
  }'
```

## Performance Tips

1. **Optimize WASM Size**: Always use `soroban contract optimize`
2. **Batch Operations**: Consider batch minting for creators (future enhancement)
3. **Storage Efficiency**: Use compact storage keys to reduce contract size
4. **Network Selection**: Test on testnet before mainnet

## Deployment to Mainnet

**Important:** Test thoroughly on testnet first!

1. Update environment variables for mainnet
2. Redeploy to mainnet (same commands, different network)
3. Verify contract is working correctly
4. Update backend configuration to use mainnet contract ID

## Troubleshooting

### "Contract not found" error

The contract ID may be wrong or the network is not responding. Verify:
- Contract was deployed successfully
- Contract ID is correct
- RPC URL is accessible
- Network passphrase matches

### "Insufficient balance" error

Admin account needs XLM for fees. Fund it on testnet:
```bash
soroban contract invoke --help  # Check for funding options
```

### "InvalidParameter" error

Verify all contract parameters:
- Clip ID is > 0
- Metadata URI is not empty
- Royalty BPS is <= 10,000
- Addresses are valid

## Architecture Notes

### Storage Organization

The contract uses a flat storage model:
- **Keys**: Combined symbol + field ID + optional item ID
- **Persistence**: All data persists across transactions
- **Performance**: O(1) lookups for most operations

### Authorization Model

- **Admin**: Only admin can call administrative functions
- **Owner**: Only owner can transfer or approve tokens
- **Caller**: Any account can call view functions

### Gas Optimization

- Minimal storage operations
- Efficient ScVal encoding
- Pre-computed constants

## Future Development

Planned enhancements:

1. **Batch Operations**
   - Mint multiple clips in one transaction
   - Batch approve/transfer

2. **Advanced Royalties**
   - Royalty splits (multiple recipients)
   - Secondary sale enforcement (requires DEX integration)

3. **Metadata Management**
   - Update metadata for tokens
   - Batch metadata refresh

4. **Additional Functions**
   - Burn functionality
   - Pause/unpause for maintenance
   - Upgrade paths

5. **Performance**
   - Optimize for high-volume minting
   - Pagination for large queries

## References

- [Soroban Docs](https://soroban.stellar.org/docs)
- [Stellar SDK](https://developers.stellar.org/)
- [Contract Deployment Guide](https://soroban.stellar.org/docs/learn/deploy-increment-contract)
