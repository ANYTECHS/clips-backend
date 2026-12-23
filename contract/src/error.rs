use soroban_sdk::contracterror;

/// Contract error types for ClipCash NFT.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ContractError {
    // ── Ownership & Authorization ───────────────────────────────────────────
    NotAuthorized = 1,

    InvalidOwner = 2,

    InvalidSpender = 3,

    // ── Token/NFT Errors ────────────────────────────────────────────────────
    TokenNotFound = 10,

    TokenAlreadyExists = 11,

    InvalidTokenId = 12,

    // ── Clip & Metadata Errors ──────────────────────────────────────────────
    ClipNotFound = 20,

    ClipAlreadyMinted = 21,

    ClipBlacklisted = 22,

    InvalidMetadataUri = 23,

    // ── Royalty Errors ─────────────────────────────────────────────────────
    InvalidRoyaltyBps = 30,

    RoyaltyCalculationFailed = 31,

    // ── Transfer & Approval Errors ─────────────────────────────────────────
    TransferFailed = 40,

    InvalidTransferAmount = 41,

    ApproveFailed = 42,

    // ── Contract State Errors ──────────────────────────────────────────────
    ContractNotInitialized = 50,

    AlreadyInitialized = 51,

    InvalidContractState = 52,

    // ── Parameter Validation ───────────────────────────────────────────────
    InvalidParameter = 60,

    InvalidAddress = 61,

    InvalidAmount = 62,

    // ── Operational Errors ─────────────────────────────────────────────────
    OperationFailed = 70,

    InsufficientBalance = 71,

    OperationNotSupported = 72,
}
