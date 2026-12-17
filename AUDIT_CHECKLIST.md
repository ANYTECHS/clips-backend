# External Audit Readiness Checklist

## Scope and limitations

This checkout contains the NestJS backend and Soroban RPC integration, but no
Soroban contract source or contract-level tests. Backend checks and unsigned
transaction construction do not prove that the deployed contract enforces the
same rules. The contract-dependent items below must be completed and reviewed
in the repository that owns the contract before an external audit.

## Arithmetic and royalties

- [x] Number-based royalty calculations require safe integers and use `BigInt`
      for intermediate multiplication and division.
- [x] Exact transfer amounts stay as `bigint` and are range-checked against
      signed `i128`; combined royalty rates are checked against 10,000 BPS.
- [x] Batch fee ratios use checked integer arithmetic rather than floating-point
      intermediate calculations.
- [x] Maximum-value and invalid-input boundary test cases are added for the
      backend helpers and transfer royalty calculations.
- [ ] Run the focused royalty tests and backend build/lint checks (not run;
      command execution was declined in this session).
- [ ] Run equivalent maximum-value and overflow tests against the Soroban
      contract implementation.
- [ ] Review the deployed contract's royalty calculation and token-amount
      storage widths.

## Royalty claims

- [x] The backend prepares `claim_royalties(token_id)` unsigned XDR only when
      the exact on-chain claimable balance is non-zero.
- [x] The prepared claim balance is returned as a decimal string to preserve
      values larger than JavaScript's safe integer limit.
- [ ] Verify on-chain recipient authorization, payment of the entire owed
      amount, atomic balance reset, replay/double-claim prevention, and the
      `RoyaltyClaimed` event. Contract source is not present in this checkout.

## Platform-fee withdrawal timelock

- [ ] **Blocked:** change the contract withdrawal delay to 48 hours. The current
      backend calls `initiate_withdraw()` and documents the existing on-chain
      24-hour delay; changing the backend response alone would not enforce a
      longer delay.
- [ ] Store and expose the last successful withdrawal timestamp in contract
      state.
- [ ] Enforce the 48-hour delay on-chain before any withdrawal transfer.
- [ ] Emit and test a withdrawal event only after the transfer and state update
      succeed.
- [ ] Add contract tests for early withdrawal rejection, exact unlock boundary,
      timestamp updates, and event contents.

## Privileged operations

The backend routes below are marked with `AdminGuard` or
`NftFreezeAdminGuard`; they prepare transactions and do not hold signing keys.
The contract must independently enforce authorization.

| Route                                     | Backend guard         | Operation                                         |
| ----------------------------------------- | --------------------- | ------------------------------------------------- |
| `POST /nfts/admin/pause`                  | `AdminGuard`          | Prepare contract pause transaction                |
| `POST /nfts/admin/unpause`                | `AdminGuard`          | Prepare contract unpause transaction              |
| `POST /blockchain/pause`                  | `AdminGuard`          | Schedule the backend pause flow                   |
| `POST /blockchain/pause/cancel`           | `AdminGuard`          | Cancel a pending backend pause                    |
| `POST /nfts/admin/config/platform-fee`    | `AdminGuard`          | Prepare platform-fee configuration transaction    |
| `POST /nfts/admin/config/default-royalty` | `AdminGuard`          | Prepare default-royalty configuration transaction |
| `POST /nfts/admin/withdraw/initiate`      | `AdminGuard`          | Prepare current on-chain withdrawal initiation    |
| `POST /nfts/admin/withdraw/execute`       | `AdminGuard`          | Prepare platform-fee withdrawal transaction       |
| `POST /admin/nfts/:tokenId/freeze`        | `NftFreezeAdminGuard` | Prepare token freeze operation                    |

- [x] Privileged backend routes are documented and guarded.
- [ ] Verify every corresponding contract entry point's signer authorization.
- [ ] Confirm `ADMIN_SECRET` is held in a production secrets manager and is
      never committed or logged.

## Audit hygiene and dependencies

- [x] Runtime royalty APIs document their inputs and exact-amount behavior.
- [ ] Add and review Rust/Soroban NatSpec-equivalent documentation for every
      privileged contract entry point in the contract repository.
- [ ] Inspect the contract repository and release artifact for test-only code;
      that source is not present here.
- [x] `npm ls --depth=0` resolves the installed top-level dependency tree
      without reported missing, invalid, or extraneous dependencies.
- [ ] Independently review dependency update policy, lockfile provenance, and
      known advisories before the external audit.
- [ ] Obtain independent audit sign-off on contract authorization, timelock,
      royalty accounting, and upgrade/migration behavior.
