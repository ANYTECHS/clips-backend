use crate::error::ContractError;
use crate::ownership;
use crate::storage::{self, StorageKey};
use soroban_sdk::{Address, Env, String, Symbol};

/// Mint a new NFT with metadata and optional royalty settings.
///
/// # Arguments
/// * `creator` - The address of the creator who will own the NFT
/// * `clip_id` - The unique ID of the clip being minted
/// * `metadata_uri` - The URI pointing to the token metadata (e.g., IPFS)
/// * `creator_royalty_bps` - Creator royalty in basis points (0-10000)
///
/// # Returns
/// * The newly minted token ID on success
/// * `ContractError` on failure (e.g., clip already minted, invalid royalty, blacklisted clip)
pub fn mint(
    env: Env,
    creator: Address,
    clip_id: u32,
    metadata_uri: String,
    creator_royalty_bps: u32,
) -> Result<u32, ContractError> {
    // Authorization check
    creator.require_auth();

    // Validate inputs
    if clip_id == 0 {
        return Err(ContractError::InvalidParameter);
    }

    if metadata_uri.len() == 0 {
        return Err(ContractError::InvalidMetadataUri);
    }

    // Check royalty BPS validity (max 10000 = 100%)
    if creator_royalty_bps > 10000 {
        return Err(ContractError::InvalidRoyaltyBps);
    }

    // Check if clip is blacklisted
    if is_clip_blacklisted(&env, clip_id) {
        return Err(ContractError::ClipBlacklisted);
    }

    // Check if clip already minted
    let clip_token_key = Symbol::new(&env, StorageKey::CLIP_ID_TO_TOKEN);
    if env.storage()
        .persistent()
        .get::<_, u32>(&(clip_token_key.clone(), clip_id))
        .is_ok()
    {
        return Err(ContractError::ClipAlreadyMinted);
    }

    // Generate new token ID
    let token_id = storage::increment_token_count(&env);

    // Store ownership
    ownership::set_owner(&env, token_id, creator.clone());

    // Store clip-to-token mapping
    env.storage()
        .persistent()
        .set(&(clip_token_key, clip_id), &token_id);

    // Store token-to-clip mapping
    ownership::set_token_to_clip_id(&env, token_id, clip_id);

    // Store metadata URI
    store_metadata_uri(&env, token_id, metadata_uri);

    // Store creator royalty
    store_creator_royalty(&env, token_id, creator_royalty_bps);

    // Emit mint event
    crate::event::emit_mint(&env, creator, token_id, clip_id, creator_royalty_bps);

    Ok(token_id)
}

/// Store the metadata URI for a token.
fn store_metadata_uri(env: &Env, token_id: u32, uri: String) {
    let key = Symbol::new(env, StorageKey::TOKEN_METADATA);
    env.storage()
        .persistent()
        .set(&(key, token_id), &uri);
}

/// Store the creator royalty for a token.
fn store_creator_royalty(env: &Env, token_id: u32, royalty_bps: u32) {
    let key = Symbol::new(env, StorageKey::CREATOR_ROYALTY);
    env.storage()
        .persistent()
        .set(&(key, token_id), &royalty_bps);
}

/// Get the metadata URI for a token.
pub fn get_metadata_uri(env: &Env, token_id: u32) -> Option<String> {
    let key = Symbol::new(env, StorageKey::TOKEN_METADATA);
    env.storage()
        .persistent()
        .get::<_, String>(&(key, token_id))
        .ok()
}

/// Get the creator royalty for a token.
pub fn get_creator_royalty(env: &Env, token_id: u32) -> u32 {
    let key = Symbol::new(env, StorageKey::CREATOR_ROYALTY);
    env.storage()
        .persistent()
        .get::<_, u32>(&(key, token_id))
        .unwrap_or(0)
}

/// Check if a clip is blacklisted.
fn is_clip_blacklisted(env: &Env, clip_id: u32) -> bool {
    let key = Symbol::new(env, StorageKey::BLACKLIST);
    env.storage()
        .persistent()
        .get::<_, bool>(&(key, clip_id))
        .unwrap_or(false)
}
