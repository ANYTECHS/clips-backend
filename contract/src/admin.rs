use crate::error::ContractError;
use crate::storage::{self, StorageKey};
use soroban_sdk::{Env, String, Symbol};

/// Set the name of the collection (admin only).
pub fn set_name(env: Env, name: String) -> Result<(), ContractError> {
    // Verify admin authorization
    let admin = storage::get_admin(&env)
        .ok_or(ContractError::ContractNotInitialized)?;
    admin.require_auth();

    // Validate name
    if name.len() == 0 || name.len() > 256 {
        return Err(ContractError::InvalidParameter);
    }

    storage::set_name(&env, name.clone());

    // Emit metadata updated event
    crate::event::emit_metadata_updated(
        &env,
        String::from_slice(&env, "name"),
        name,
    );

    Ok(())
}

/// Set the symbol of the collection (admin only).
pub fn set_symbol(env: Env, symbol: String) -> Result<(), ContractError> {
    // Verify admin authorization
    let admin = storage::get_admin(&env)
        .ok_or(ContractError::ContractNotInitialized)?;
    admin.require_auth();

    // Validate symbol
    if symbol.len() == 0 || symbol.len() > 32 {
        return Err(ContractError::InvalidParameter);
    }

    storage::set_symbol(&env, symbol.clone());

    // Emit metadata updated event
    crate::event::emit_metadata_updated(
        &env,
        String::from_slice(&env, "symbol"),
        symbol,
    );

    Ok(())
}

/// Blacklist (disable) a clip, preventing new mints (admin only).
pub fn blacklist_clip(env: Env, clip_id: u32) -> Result<(), ContractError> {
    if clip_id == 0 {
        return Err(ContractError::InvalidParameter);
    }

    // Verify admin authorization
    let admin = storage::get_admin(&env)
        .ok_or(ContractError::ContractNotInitialized)?;
    admin.require_auth();

    let key = Symbol::new(&env, StorageKey::BLACKLIST);
    env.storage()
        .persistent()
        .set(&(key, clip_id), &true);

    // Emit clip blacklisted event
    crate::event::emit_clip_blacklisted(&env, clip_id);

    Ok(())
}

/// Check if a clip is blacklisted.
pub fn is_clip_blacklisted(env: Env, clip_id: u32) -> bool {
    let key = Symbol::new(&env, StorageKey::BLACKLIST);
    env.storage()
        .persistent()
        .get::<_, bool>(&(key, clip_id))
        .unwrap_or(false)
}

/// Set the platform royalty percentage (admin only).
pub fn set_platform_royalty_bps(
    env: Env,
    platform_royalty_bps: u32,
) -> Result<(), ContractError> {
    crate::royalty::set_platform_royalty_bps(&env, platform_royalty_bps)
}
