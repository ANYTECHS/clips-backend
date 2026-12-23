use crate::error::ContractError;
use crate::storage::StorageKey;
use soroban_sdk::{Address, Env, Symbol};

/// Get the owner of a specific token.
pub fn owner_of(env: Env, token_id: u32) -> Result<Address, ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    let owner_key = Symbol::new(&env, StorageKey::OWNER_OF);
    env.storage()
        .persistent()
        .get::<_, Address>(&(owner_key, token_id))
        .ok_or(ContractError::TokenNotFound)
}

/// Get the balance (number of NFTs) owned by an address.
pub fn balance_of(env: Env, owner: Address) -> u32 {
    let balance_key = Symbol::new(&env, StorageKey::BALANCE_OF);
    env.storage()
        .persistent()
        .get::<_, u32>(&(balance_key, owner.clone()))
        .unwrap_or(0)
}

/// Store the owner of a token and update balance.
pub fn set_owner(env: &Env, token_id: u32, owner: Address) {
    let owner_key = Symbol::new(env, StorageKey::OWNER_OF);
    let balance_key = Symbol::new(env, StorageKey::BALANCE_OF);

    // Check if token already owned (transfer case)
    if let Ok(current_owner) = owner_of(env.clone(), token_id) {
        if current_owner != owner {
            // Decrease old owner's balance
            let old_balance = balance_of(env.clone(), current_owner.clone());
            if old_balance > 0 {
                env.storage().persistent().set(
                    &(balance_key.clone(), current_owner),
                    &(old_balance - 1),
                );
            }
        }
    }

    // Set new owner
    env.storage()
        .persistent()
        .set(&(owner_key, token_id), &owner);

    // Increase new owner's balance
    let new_balance = balance_of(env.clone(), owner.clone());
    env.storage()
        .persistent()
        .set(&(balance_key, owner), &(new_balance + 1));
}

/// Link a clip ID to its token ID.
pub fn set_clip_id_to_token(env: &Env, clip_id: u32, token_id: u32) {
    let key = Symbol::new(env, StorageKey::CLIP_ID_TO_TOKEN);
    env.storage()
        .persistent()
        .set(&(key, clip_id), &token_id);
}

/// Get the token ID associated with a clip ID.
pub fn get_clip_id(env: Env, token_id: u32) -> Result<u32, ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    // We need to store clip_id -> token_id mapping
    // This function should return the clip_id for a given token_id
    // For that, we need a reverse mapping: token_id -> clip_id
    let key = Symbol::new(&env, "token_to_clip_id");
    env.storage()
        .persistent()
        .get::<_, u32>(&(key, token_id))
        .ok_or(ContractError::ClipNotFound)
}

/// Store the clip ID for a token (used during minting).
pub fn set_token_to_clip_id(env: &Env, token_id: u32, clip_id: u32) {
    let key = Symbol::new(env, "token_to_clip_id");
    env.storage()
        .persistent()
        .set(&(key, token_id), &clip_id);
}

/// Check if a token exists using a direct storage-existence lookup.
///
/// This avoids deserializing the owner address on every check, making it
/// cheaper than calling `owner_of` and inspecting the result. Token ID `0` is
/// reserved as invalid and never exists.
pub fn token_exists(env: &Env, token_id: u32) -> bool {
    if token_id == 0 {
        return false;
    }

    let owner_key = Symbol::new(env, StorageKey::OWNER_OF);
    env.storage().persistent().has(&(owner_key, token_id))
}
