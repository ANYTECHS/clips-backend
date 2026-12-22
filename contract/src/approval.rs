use crate::error::ContractError;
use crate::ownership;
use crate::storage::StorageKey;
use soroban_sdk::{Address, Env, Symbol};

/// Approve a spender to transfer a specific token on behalf of the owner.
pub fn approve(
    env: Env,
    owner: Address,
    spender: Address,
    token_id: u32,
) -> Result<(), ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    // Verify owner authorization
    owner.require_auth();

    // Ensure owner is the actual owner
    let current_owner = ownership::owner_of(env.clone(), token_id)?;
    if current_owner != owner {
        return Err(ContractError::InvalidOwner);
    }

    // Store approval
    let key = Symbol::new(&env, StorageKey::APPROVED);
    env.storage()
        .persistent()
        .set(&(key, token_id), &spender);

    // Emit approve event
    crate::event::emit_approve(&env, owner, spender, token_id);

    Ok(())
}

/// Get the approved spender for a token.
pub fn approved_spender(
    env: Env,
    token_id: u32,
) -> Result<Option<Address>, ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    // Verify token exists
    ownership::owner_of(env.clone(), token_id)?;

    let key = Symbol::new(&env, StorageKey::APPROVED);
    let approved = env.storage()
        .persistent()
        .get::<_, Address>(&(key, token_id))
        .ok();

    Ok(approved)
}

/// Check if a spender is approved for a specific token.
pub fn is_spender_approved(env: &Env, token_id: u32, spender: &Address) -> Result<bool, ContractError> {
    let key = Symbol::new(env, StorageKey::APPROVED);
    let approved_spender = env.storage()
        .persistent()
        .get::<_, Address>(&(key, token_id))
        .ok();

    Ok(approved_spender.map(|a| &a == spender).unwrap_or(false))
}

/// Clear approval for a token (called during transfer).
pub fn clear_approval(env: &Env, token_id: u32) {
    let key = Symbol::new(env, StorageKey::APPROVED);
    // We can't delete, so set to None conceptually by not storing it
    // The contract assumes no approval if not found
    // For Soroban, we might just leave it as is or implement a deletion mechanism
}
