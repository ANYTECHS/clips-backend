# Audit readiness

The current backend and contract-boundary checklist is maintained in
[AUDIT_CHECKLIST.md](./AUDIT_CHECKLIST.md). It distinguishes behavior verified
in this backend from on-chain controls that cannot be verified because the
Soroban contract source is not included in this repository.

## Audit scope summary

Details and open items live in [AUDIT_CHECKLIST.md](./AUDIT_CHECKLIST.md).

- **Access control:** every privileged backend route is guarded by
  `AdminGuard` or `NftFreezeAdminGuard` (route table in the checklist). The
  backend only prepares unsigned transactions; the contract must enforce signer
  authorization independently.
- **Overflow protection:** royalty maths uses `BigInt` intermediates, `i128`
  range checks and a 10,000 BPS cap (`safe-math.helper.ts`). Contract-side
  storage widths still need review.
- **Pause logic:** `POST /nfts/admin/pause` and `/unpause` prepare the contract
  pause transactions, and `POST /blockchain/pause` schedules the backend pause
  (cancelable via `/blockchain/pause/cancel`). Confirm the contract rejects
  state-changing calls while paused.
- **Privileged functions:** pause, unpause, platform-fee config,
  default-royalty config, withdraw initiate/execute and token freeze.
- **Custom royalty assets:** the royalty asset is a Stellar Asset Contract
  configured on-chain (`set_royalty_asset`); the backend validates any
  supplied `assetContractId` as a valid contract address.
