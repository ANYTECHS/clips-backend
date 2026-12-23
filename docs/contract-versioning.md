# Soroban Contract Versioning Policy

The ClipCash NFT contract exposes its deployed version through a `VERSION`
constant and a read-only `version()` view function. This lets clients,
indexers, deployment scripts, and the backend health checks verify which
contract code is live on-chain.

## Source of Truth

- `contract/src/lib.rs`: `pub const VERSION: &str = "1.0.0";`
- `contract/Cargo.toml`: package `version` must match `VERSION`.
- `version()` view: returns `VERSION` as a Soroban `String`.

## Semantic Versioning (SemVer 2.0.0)

Versions use `MAJOR.MINOR.PATCH`:

| Change | Version bump | Examples |
| --- | --- | --- |
| **MAJOR** | Breaking ABI or storage changes | Removing or renaming an exported function, changing argument/return types, changing persistent storage keys or value encodings, changing authorization rules, or changing the meaning of an existing field. |
| **MINOR** | Backward-compatible additions | Adding a new view function or mutating entry point, adding an optional behavior that does not alter existing call semantics, adding new read-only helpers. |
| **PATCH** | Backward-compatible fixes | Fixing arithmetic/rounding bugs without changing the ABI, hardening validation, gas/storage optimizations, documentation updates. |

The contract version is independent of the backend API version, but the
backend must be deployed against a compatible contract `MAJOR` version.

## Release Checklist

1. Update `VERSION` in `contract/src/lib.rs` and `version` in
   `contract/Cargo.toml` together.
2. Add or update contract tests covering the behavior change.
3. Document breaking changes and migration steps in the pull request and
   `docs/soroban-upgrades.md` when applicable.
4. Deploy to testnet first and run `scripts/verify-deployment.sh`.
5. Confirm the deployment record and `version()` output match the intended
   version before promoting to mainnet.

## Compatibility Rules

- Clients should assert the returned `version()` satisfies the `MAJOR` version
  they were built for and treat unknown `MAJOR` versions as incompatible.
- Read-only additions (MINOR) are safe for existing clients that ignore them.
- Storage migrations that cannot be rolled back require a new `MAJOR` version
  and a documented migration path.
