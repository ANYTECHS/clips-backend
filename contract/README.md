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

- `version()` → `String` (SemVer contract version, currently `1.0.0`)
- `name()` → `String`
- `symbol()` → `String`
- `total_supply()` → `u32`
- `owner_of(token_id: u32)` → `Address`
- `balance_of(owner: Address)` → `u32`
- `exists(token_id: u32)` → `bool` (direct storage existence check without decoding the owner record)
- `get_clip_id(token_id: u32)` → `u32`
- `metadata_uri(token_id: u32)` → `String`
- `royalty_info(token_id: u32)` → `(creator_royalty_bps: u32, platform_royalty_bps: u32)`
- `calculate_royalty(sale_price: i128, royalty_bps: u32)` → `i128` (truncating, returns `0` on invalid input)
- `calculate_royalty_checked(sale_price: i128, royalty_bps: u32)` → `i128` (checked arithmetic, returns errors)
- `calculate_royalty_rounded(sale_price: i128, royalty_bps: u32)` → `i128` (round half up)
- `calculate_royalty_ceil(sale_price: i128, royalty_bps: u32)` → `i128` (round up)
- `calculate_fractional_royalty(sale_price: i128, royalty_bps: u32)` → `(amount: i128, remainder: i128)`
- `asset_scale(decimals: u32)` → `i128` (10^decimals for 0–7 decimal assets)
- `to_smallest_units(whole_units: i128, decimals: u32)` → `i128`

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

### Checked Arithmetic & Safe Limits

Royalty math uses `i128::checked_mul` / `checked_add` and never wraps or
panics on overflow:

- `MAX_ROYALTY_BPS = 10_000` (100%).
- `MAX_SAFE_SALE_PRICE = i128::MAX / 10_000`. Sale prices above this limit are
  rejected so `sale_price * royalty_bps` can never overflow.
- Negative prices and BPS above 10,000 return `InvalidAmount` /
  `InvalidRoyaltyBps` from the checked helpers. The legacy `calculate_royalty`
  view returns `0` for invalid or out-of-range input instead of panicking.

### Fractional & 7-Decimal Asset Precision

Stellar assets (XLM, USDC, and other SAC tokens) use 7 decimal places, so
amounts are integers in the smallest unit (stroops, `10^-7`).

- `calculate_fractional_royalty` returns the exact result as
  `amount + remainder / 10_000` in smallest units, preserving sub-stroop
  precision without floating point.
- `calculate_royalty` and `calculate_royalty_checked` truncate toward zero.
- `calculate_royalty_rounded` uses round-half-up (recommended for settlement).
- `calculate_royalty_ceil` rounds any non-zero fraction up.
- `asset_scale(decimals)` returns `10^decimals` for `0..=7`; use
  `to_smallest_units` to convert whole asset units with checked arithmetic.

Example with a 7-decimal asset: `1 USDC = 10_000_000` base units. At 250 BPS
(2.5%), the royalty is `10_000_000 * 250 / 10_000 = 250_000` base units
(`0.025 USDC`). For a `1` base-unit sale at 7500 BPS the exact royalty is
`0.75` base units: `amount = 0`, `remainder = 7500`; the rounded view returns
`1`.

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

## Contract Version

`VERSION` in `src/lib.rs` and the package version in `Cargo.toml` are kept in
sync. `version()` exposes it on-chain. Versioning follows SemVer 2.0.0:
MAJOR for breaking ABI/storage changes, MINOR for backward-compatible
additions, and PATCH for backward-compatible fixes. Deployment records and
`scripts/verify-deployment.ts` check `version()`. See
[docs/contract-versioning.md](../docs/contract-versioning.md) for the full
policy.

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
