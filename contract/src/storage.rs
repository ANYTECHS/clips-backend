use soroban_sdk::{Address, Env, String};

/// Storage keys for contract state.
pub struct StorageKey;

impl StorageKey {
    // Metadata keys
    pub const ADMIN: &'static str = "admin";
    pub const NAME: &'static str = "name";
    pub const SYMBOL: &'static str = "symbol";
    pub const INITIALIZED: &'static str = "initialized";

    // NFT state keys
    pub const TOKEN_COUNT: &'static str = "token_count";
    pub const OWNER_OF: &'static str = "owner_of";
    pub const BALANCE_OF: &'static str = "balance_of";
    pub const TOKEN_METADATA: &'static str = "token_metadata";
    pub const CLIP_ID_TO_TOKEN: &'static str = "clip_id_to_token";

    // Approval & Transfer
    pub const APPROVED: &'static str = "approved";

    // Royalty & Fees
    pub const CREATOR_ROYALTY: &'static str = "creator_royalty";
    pub const PLATFORM_ROYALTY_BPS: &'static str = "platform_royalty_bps";

    // Admin controls
    pub const BLACKLIST: &'static str = "blacklist";
}

/// Initialize contract storage.
pub fn init_storage(
    env: &Env,
    name: String,
    symbol: String,
    admin: Address,
    platform_royalty_bps: u32,
) {
    env.storage().persistent().set(&StorageKey::INITIALIZED, &true);
    env.storage().persistent().set(&StorageKey::ADMIN, &admin);
    env.storage().persistent().set(&StorageKey::NAME, &name);
    env.storage().persistent().set(&StorageKey::SYMBOL, &symbol);
    env.storage().persistent().set(&StorageKey::TOKEN_COUNT, &0u32);
    env.storage()
        .persistent()
        .set(&StorageKey::PLATFORM_ROYALTY_BPS, &platform_royalty_bps);
}

/// Check if the contract is initialized.
pub fn is_initialized(env: &Env) -> bool {
    env.storage()
        .persistent()
        .get::<_, bool>(&StorageKey::INITIALIZED)
        .unwrap_or(false)
}

/// Get the admin address.
pub fn get_admin(env: &Env) -> Option<Address> {
    env.storage()
        .persistent()
        .get::<_, Address>(&StorageKey::ADMIN)
        .ok()
}

/// Set the admin address.
pub fn set_admin(env: &Env, admin: Address) {
    env.storage().persistent().set(&StorageKey::ADMIN, &admin);
}

/// Get the name of the collection.
pub fn get_name(env: &Env) -> String {
    env.storage()
        .persistent()
        .get::<_, String>(&StorageKey::NAME)
        .unwrap_or_else(|_| String::from_slice(env, ""))
}

/// Set the name of the collection.
pub fn set_name(env: &Env, name: String) {
    env.storage().persistent().set(&StorageKey::NAME, &name);
}

/// Get the symbol of the collection.
pub fn get_symbol(env: &Env) -> String {
    env.storage()
        .persistent()
        .get::<_, String>(&StorageKey::SYMBOL)
        .unwrap_or_else(|_| String::from_slice(env, ""))
}

/// Set the symbol of the collection.
pub fn set_symbol(env: &Env, symbol: String) {
    env.storage().persistent().set(&StorageKey::SYMBOL, &symbol);
}

/// Get the total number of tokens minted.
pub fn get_token_count(env: &Env) -> u32 {
    env.storage()
        .persistent()
        .get::<_, u32>(&StorageKey::TOKEN_COUNT)
        .unwrap_or(0)
}

/// Increment the token count and return the new ID.
pub fn increment_token_count(env: &Env) -> u32 {
    let count = get_token_count(env);
    let new_count = count.saturating_add(1);
    env.storage()
        .persistent()
        .set(&StorageKey::TOKEN_COUNT, &new_count);
    new_count
}

/// Get the platform royalty percentage in basis points.
pub fn get_platform_royalty_bps(env: &Env) -> u32 {
    env.storage()
        .persistent()
        .get::<_, u32>(&StorageKey::PLATFORM_ROYALTY_BPS)
        .unwrap_or(0)
}

/// Set the platform royalty percentage in basis points.
pub fn set_platform_royalty_bps(env: &Env, bps: u32) {
    env.storage()
        .persistent()
        .set(&StorageKey::PLATFORM_ROYALTY_BPS, &bps);
}
