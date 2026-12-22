use soroban_sdk::contracterror;

/// Contract error types for ClipCash NFT.
#[contracterror]
pub enum ContractError {
    // ── Ownership & Authorization ───────────────────────────────────────────
    #[error(Display)]
    NotAuthorized = 1,

    #[error(Display)]
    InvalidOwner = 2,

    #[error(Display)]
    InvalidSpender = 3,

    // ── Token/NFT Errors ────────────────────────────────────────────────────
    #[error(Display)]
    TokenNotFound = 10,

    #[error(Display)]
    TokenAlreadyExists = 11,

    #[error(Display)]
    InvalidTokenId = 12,

    // ── Clip & Metadata Errors ──────────────────────────────────────────────
    #[error(Display)]
    ClipNotFound = 20,

    #[error(Display)]
    ClipAlreadyMinted = 21,

    #[error(Display)]
    ClipBlacklisted = 22,

    #[error(Display)]
    InvalidMetadataUri = 23,

    // ── Royalty Errors ─────────────────────────────────────────────────────
    #[error(Display)]
    InvalidRoyaltyBps = 30,

    #[error(Display)]
    RoyaltyCalculationFailed = 31,

    // ── Transfer & Approval Errors ─────────────────────────────────────────
    #[error(Display)]
    TransferFailed = 40,

    #[error(Display)]
    InvalidTransferAmount = 41,

    #[error(Display)]
    ApproveFailed = 42,

    // ── Contract State Errors ──────────────────────────────────────────────
    #[error(Display)]
    ContractNotInitialized = 50,

    #[error(Display)]
    AlreadyInitialized = 51,

    #[error(Display)]
    InvalidContractState = 52,

    // ── Parameter Validation ───────────────────────────────────────────────
    #[error(Display)]
    InvalidParameter = 60,

    #[error(Display)]
    InvalidAddress = 61,

    #[error(Display)]
    InvalidAmount = 62,

    // ── Operational Errors ─────────────────────────────────────────────────
    #[error(Display)]
    OperationFailed = 70,

    #[error(Display)]
    InsufficientBalance = 71,

    #[error(Display)]
    OperationNotSupported = 72,
}
