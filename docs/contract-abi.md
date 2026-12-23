# Soroban NFT Contract ABI

This page lists the public functions and events of the ClipCash NFT contract that the backend uses.

> **Source of truth.** The contract source is not in this repository (see [soroban-events.md](soroban-events.md#contract-source-boundary)). This reference is reconstructed from the backend's call sites, shown in the last column, and from the event catalog. Confirm each signature against the deployed contract with `stellar contract invoke --id $SOROBAN_NFT_CONTRACT_ID -- --help` before relying on it. The contract address comes from `SOROBAN_NFT_CONTRACT_ID`.

Read-only functions are simulated by the backend and never submitted. Mutating functions are built as **unsigned** transactions; the caller signs and submits them, and the backend never holds a signing key.

## Token functions

| Function | Arguments | Auth | Returns | Backend call site |
|----------|-----------|------|---------|-------------------|
| `mint` | `to: Address`, `clip_id: String`, `collection_id: String`, `metadata_uri: String`, `royalty_bps: u32`, `royalty_extension: Map { recipients: Vec<Map { wallet: Address, bps: u32, label: String }> }` | `to` | token | `src/clips/nft-mint.service.ts` |
| `owner_of` | `token_id: u32` | none | `Address` | `src/nft/nft-standard-queries.service.ts` |
| `exists` | `token_id: u32` | none | `bool` (direct storage existence lookup) | contract utility |
| `balance_of` | `owner: Address` | none | `u32` | `src/nft/nft-standard-queries.service.ts` |
| `token_uri` | `token_id: u32` | none | `String` | `src/nft/nft-standard-queries.service.ts` |
| `clip_metadata` | `token_id: u32` | none | metadata map | `src/nft/nft-standard-queries.service.ts` |
| `total_supply` | none | none | integer | `src/nft/admin-contract.service.ts` |
| `approve` | `owner: Address`, `approved: Address`, `token_id: u64`, `live_until_ledger: u32` | `owner` | none | `src/nft/nft-approval.service.ts` |
| `transfer_with_royalty` | `token_id: u64`, `from: Address`, `to: Address`, `sale_price: i128`, `royalty_bps: u32` | `from` | none | `src/nft/nft-transfer.service.ts` |
| `burn` | `owner`, `token_id` | `owner` | none | `src/clips/nft-mint.service.ts` (payload built as JSON) |

Also called by the backend: `approve_for_all`, `get_approved`, `is_approved_for_all`, `is_soulbound` and `get_clip_id`. See `src/nft/nft-approval.service.ts`, `src/nft/nft-standard-queries.service.ts` and `src/nft/nft.controller.ts` for their arguments.

`token_id` is encoded as `u32` in most calls and as `u64` in `approve` and `transfer_with_royalty`. Check this against the deployed contract.

## Collection and metadata

| Function | Arguments | Auth | Returns | Backend call site |
|----------|-----------|------|---------|-------------------|
| `contract_info` | none | none | map (name, symbol, version, owner, platform fee) | `src/nft/admin-contract.service.ts` |
| `version` | none | none | `String` (SemVer `VERSION`, currently `"1.0.0"`) | `src/nft/admin-contract.service.ts` |
| `name` / `symbol` | none | none | `String` | `src/nft/nft-standard-queries.service.ts` |
| `set_name` / `set_symbol` | `value: String` (at most 64 characters) | admin | none | `src/nft/admin-contract.service.ts` |

## Royalties and revenue

| Function | Arguments | Auth | Returns | Backend call site |
|----------|-----------|------|---------|-------------------|
| `calculate_royalty` | `sale_price: i128`, `royalty_bps: u32` | none | `i128` (truncating; `0` on invalid input) | safe-math estimates |
| `calculate_royalty_checked` | `sale_price: i128`, `royalty_bps: u32` | none | `Result<i128, ContractError>` (checked arithmetic) | royalty settlement |
| `calculate_royalty_rounded` | `sale_price: i128`, `royalty_bps: u32` | none | `Result<i128, ContractError>` (round half up) | 7-decimal asset settlement |
| `calculate_royalty_ceil` | `sale_price: i128`, `royalty_bps: u32` | none | `Result<i128, ContractError>` (round up) | royalty settlement |
| `calculate_fractional_royalty` | `sale_price: i128`, `royalty_bps: u32` | none | `FractionalRoyalty { amount, remainder }` over denominator `10_000` | sub-stroop precision |
| `asset_scale` | `decimals: u32` (0–7) | none | `i128` (`10^decimals`) | 7-decimal asset conversion |
| `to_smallest_units` | `whole_units: i128`, `decimals: u32` | none | `Result<i128, ContractError>` | 7-decimal asset conversion |
| `get_royalties` | `token_id` | none | recipient list | `src/nft/royalty-query.service.ts` |
| `batch_royalty_info` | `token_ids: Vec<u32>` | none | per-token royalty info | `src/nft/batch-royalty.service.ts` |
| `get_claimable_royalties` | `token_id: u32`, `recipient: Address` | none | amount | `src/nft/claim-royalty.service.ts` |
| `claim_royalties` | `recipient`, `token_id`, optional asset contract ID | `recipient` | none | `src/clips/nft-mint.service.ts` |
| `get_platform_fee` / `get_default_royalty` | none | none | `u32` bps | `src/nft/admin-config.service.ts` |
| `set_platform_fee` / `set_default_royalty` | `bps: u32` | admin | none | `src/nft/admin-config.service.ts` |
| `get_platform_revenue` | none | none | amount | `src/nft/platform-revenue.service.ts` |
| `initiate_withdraw` | none | admin | none; starts a timelock | `src/nft/nft.controller.ts` |
| `get_withdraw_unlock_time` | none | none | timestamp | `src/nft/nft.controller.ts` |
| `withdraw_xlm` | `recipient: Address`, `amount: i128` (stroops) | admin | none; only after the timelock | `src/nft/nft.controller.ts` |

## Administration and safety

| Function | Arguments | Auth | Returns | Backend call site |
|----------|-----------|------|---------|-------------------|
| `pause` / `unpause` | none | admin | none | `src/nft/admin-contract.service.ts` |
| `is_paused` | none | none | `bool` | `src/nft/admin-contract.service.ts` |
| `pause_reason` | none | none | `String` | `src/nft/admin-contract.service.ts` |
| `freeze` / `unfreeze` | `token_id: u32` | admin | none | `src/nft/admin-contract.service.ts` |
| `is_frozen` | `token_id: u32` | none | `bool` | `src/nft/admin-contract.service.ts` |
| `upgrade` | `new_wasm_hash: BytesN<32>` | owner | none | `AdminContractService.prepareUpgradeTx` where present; see [soroban-upgrades.md](soroban-upgrades.md) |
| `migrate` | none | owner | none; returns `AlreadyMigrated` (12) on a second call | [soroban-upgrades.md](soroban-upgrades.md) |

While the contract is paused, minting and transfers are rejected. The backend mirrors this and returns 403 (`Contract is paused. Minting and transfers are blocked.`) from `mintClip`, the transfer service and `prepareMintTx`, so the prepare and enqueue paths are blocked too. A backend-scheduled pause is timelocked for 24 hours (see [audit.md](../audit.md)).

## Events

The indexer recognises these event names, which are case-sensitive: `Mint`, `Transfer`, `RoyaltyUpdated`, `ConfigurationUpdated`, `MetadataRefreshed`, `Paused`, `Unpaused`, `Frozen`, `Unfrozen`, `Burn`, `Refunded`, `RoyaltyPaid` and `RoyaltyClaimed`. Topic and value shapes with examples are in [soroban-events.md](soroban-events.md#supported-event-types), and the API to read them is in [soroban-events.md](soroban-events.md#api).

## Errors

Contract error codes are mapped to HTTP errors in `src/nft/soroban-contract-errors.ts` and `src/nft/contract-errors.ts`; the public error table is in [error-codes.md](error-codes.md).
