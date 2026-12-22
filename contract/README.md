# ClipCash Soroban NFT Contract

A Rust-based Soroban smart contract for minting, managing, and trading video clip NFTs on the Stellar blockchain with built-in royalty support.

## Overview

This contract provides:

- **ERC721-like Ownership Queries**: Standard NFT ownership and balance functions
- **NFT Minting**: Creators can mint video clips as NFTs with metadata URIs
- **Configurable Royalties**: Support for creator royalties and platform fees in basis points
- **Metadata Management**: Store and retrieve IPFS or decentralized storage metadata URIs
- **Transfer & Approval**: Standard NFT transfer and approval mechanisms
- **Admin Controls**: Blacklist clips, update collection metadata

## Project Structure

```
contract/
├── Cargo.toml              # Rust project manifest
├── src/
│   ├── lib.rs             # Library root with initialization logic
│   ├── error.rs           # Error types
│   ├── event.rs           # Contract events
│   ├── storage.rs         # Storage key management
│   ├── ownership.rs       # Token ownership & balance functions
│   ├── mint.rs            # NFT minting logic
│   ├── royalty.rs         # Royalty calculations & management
│   ├── metadata.rs        # Metadata URI management
│   ├── transfer.rs        # Token transfer logic
│   ├── approval.rs        # Approval & spender management
│   └── admin.rs           # Admin functions
└── README.md              # This file
```

## Building

### Prerequisites

- [Rust](https://www.rust-lang.org/tools/install) (1.56 or later)
- [Soroban CLI](https://soroban.stellar.org/docs/learn/setup)
- [stellar-cli](https://github.com/stellar/js-stellar-sdk)

### Compile to WASM

```bash
cd contract
cargo build --release --target wasm32-unknown-unknown
```

The compiled WASM will be at:
```
target/wasm32-unknown-unknown/release/clipcash_nft.wasm
```

### Optimize WASM

```bash
soroban contract optimize \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.wasm \
  --output-dir target/wasm32-unknown-unknown/release/
```

## Deployment

### 1. Create a Network Config

Create `.env` with Stellar testnet or mainnet credentials:

```env
SOROBAN_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
SOROBAN_ADMIN_KEY="SXXX..."  # Your admin's secret key
```

### 2. Deploy Contract

```bash
soroban contract deploy \
  --wasm target/wasm32-unknown-unknown/release/clipcash_nft.wasm \
  --network testnet
```

This returns the **contract ID**. Store it in `SOROBAN_NFT_CONTRACT_ID`.

### 3. Initialize Contract

```bash
soroban contract invoke \
  --id $SOROBAN_NFT_CONTRACT_ID \
  --network testnet \
  --source-account $ADMIN_ACCOUNT \
  -- initialize \
  --name "ClipCash NFTs" \
  --symbol "CLIP" \
  --admin $ADMIN_PUBLIC_KEY \
  --platform_royalty_bps 500
```

## Contract Functions

### View (Read-Only)

- `name()` → `String`
- `symbol()` → `String`
- `total_supply()` → `u32`
- `owner_of(token_id: u32)` → `Address`
- `balance_of(owner: Address)` → `u32`
- `get_clip_id(token_id: u32)` → `u32`
- `metadata_uri(token_id: u32)` → `String`
- `royalty_info(token_id: u32)` → `(creator_royalty_bps: u32, platform_royalty_bps: u32)`

### Mutable Functions

- `mint(creator, clip_id, metadata_uri, creator_royalty_bps)` → `u32` (new token ID)
- `transfer_from(from, to, token_id)` → `()`
- `approve(owner, spender, token_id)` → `()`

### Admin Functions (require admin authorization)

- `initialize(name, symbol, admin, platform_royalty_bps)` → `()`
- `set_name(name)` → `()`
- `set_symbol(symbol)` → `()`
- `set_platform_royalty_bps(bps)` → `()`
- `blacklist_clip(clip_id)` → `()`

## Royalty Calculation

Royalties are expressed in **basis points (BPS)**, where:
- 1 BPS = 0.01%
- 100 BPS = 1%
- 10,000 BPS = 100%

**Formula:**
```
royalty_amount = (sale_price * royalty_bps) / 10,000
```

Example:
- Sale Price: 1,000 XLM (10,000,000,000 stroops)
- Creator Royalty: 1,000 BPS (10%)
- Platform Royalty: 500 BPS (5%)
- Creator Royalty Amount: (10,000,000,000 * 1,000) / 10,000 = 1,000,000,000 stroops = 100 XLM
- Platform Fee: (10,000,000,000 * 500) / 10,000 = 500,000,000 stroops = 50 XLM

## Events

The contract emits the following events:

- **initialized**: When the contract is initialized
  - Args: `(admin: Address, platform_royalty_bps: u32)`

- **mint**: When an NFT is minted
  - Args: `(creator: Address, token_id: u32, clip_id: u32, creator_royalty_bps: u32)`

- **transfer**: When an NFT is transferred
  - Args: `(from: Address, to: Address, token_id: u32)`

- **approve**: When approval is granted
  - Args: `(owner: Address, spender: Address, token_id: u32)`

- **clip_blacklisted**: When a clip is blacklisted
  - Args: `(clip_id: u32,)`

- **metadata_updated**: When collection metadata is updated
  - Args: `(field: String, value: String)`

## TypeScript Bindings

TypeScript bindings are available in the backend at `src/nft/bindings/clipcash-nft.ts`. These provide:

- Typed method wrappers for all contract functions
- Automatic ScVal encoding/decoding
- Read-only view calls
- Admin transaction builders (returns unsigned XDR)

### Usage Example

```typescript
import { createClipCashNftBindings } from '../nft/bindings';

const nft = createClipCashNftBindings({
  contractId: process.env.SOROBAN_NFT_CONTRACT_ID,
  rpcUrl: process.env.SOROBAN_RPC_URL,
  networkPassphrase: process.env.SOROBAN_NETWORK_PASSPHRASE,
});

// Read-only view
const owner = await nft.ownerOf(42);
const balance = await nft.balanceOf(owner);

// Admin transaction (returns unsigned XDR for signing)
const tx = await nft.prepareSetName(adminPublicKey, 'ClipCash V2');
// Sign and submit with admin wallet
```

## Error Codes

| Code | Error | Description |
|------|-------|-------------|
| 1 | NotAuthorized | Caller is not authorized |
| 2 | InvalidOwner | Invalid owner address |
| 3 | InvalidSpender | Invalid spender address |
| 10 | TokenNotFound | Token does not exist |
| 11 | TokenAlreadyExists | Token already exists |
| 12 | InvalidTokenId | Invalid token ID |
| 20 | ClipNotFound | Clip not found |
| 21 | ClipAlreadyMinted | Clip already minted as NFT |
| 22 | ClipBlacklisted | Clip is blacklisted |
| 23 | InvalidMetadataUri | Invalid metadata URI |
| 30 | InvalidRoyaltyBps | Royalty BPS out of range (> 10,000) |
| 31 | RoyaltyCalculationFailed | Royalty calculation failed |
| 40 | TransferFailed | Transfer operation failed |
| 41 | InvalidTransferAmount | Invalid transfer amount |
| 42 | ApproveFailed | Approval operation failed |
| 50 | ContractNotInitialized | Contract not initialized |
| 51 | AlreadyInitialized | Contract already initialized |
| 52 | InvalidContractState | Invalid contract state |
| 60 | InvalidParameter | Invalid parameter |
| 61 | InvalidAddress | Invalid address |
| 62 | InvalidAmount | Invalid amount |
| 70 | OperationFailed | Operation failed |
| 71 | InsufficientBalance | Insufficient balance |
| 72 | OperationNotSupported | Operation not supported |

## Testing

Run the test suite:

```bash
cd contract
cargo test
```

## Security Considerations

- **Admin Authorization**: All admin functions require the admin's signature
- **Royalty Caps**: Royalty BPS cannot exceed 10,000 (100%)
- **Clip Blacklisting**: Prevents minting of blacklisted clips (useful for content moderation)
- **Token Uniqueness**: Each clip can only be minted once per contract instance
- **Approval Clearing**: Approvals are cleared on token transfer

## Future Enhancements

- Batch minting for creators
- Royalty splits (multiple recipients)
- Secondary sale royalty enforcement (requires DEX integration)
- Metadata refresh/update capabilities
- Burn functionality
- Pause/unpause for emergency maintenance

## License

UNLICENSED (Copyright ClipCash Team)

## References

- [Soroban Documentation](https://soroban.stellar.org/)
- [Stellar SDK](https://developers.stellar.org/)
- [ERC-721 Standard](https://eips.ethereum.org/EIPS/eip-721)
