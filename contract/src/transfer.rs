use crate::approval;
use crate::error::ContractError;
use crate::ownership;
use soroban_sdk::{Address, Env};

/// Transfer an NFT from one address to another.
///
/// # Arguments
/// * `from` - The current owner of the token
/// * `to` - The recipient address
/// * `token_id` - The ID of the token to transfer
pub fn transfer_from(
    env: Env,
    from: Address,
    to: Address,
    token_id: u32,
) -> Result<(), ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    if to == from {
        return Err(ContractError::InvalidTransferAmount);
    }

    // Check authorization: either the owner or an approved spender
    let current_owner = ownership::owner_of(env.clone(), token_id)?;

    if current_owner != from {
        return Err(ContractError::InvalidOwner);
    }

    // Verify auth: either owner or approved spender
    let caller_is_authorized = {
        env.invoker() == from.clone()
            || env.invoker() == to.clone()
            || approval::is_spender_approved(&env, token_id, &env.invoker()).unwrap_or(false)
    };

    if !caller_is_authorized {
        from.require_auth();
    }

    // Clear approval on transfer
    approval::clear_approval(&env, token_id);

    // Update ownership
    ownership::set_owner(&env, token_id, to.clone());

    // Emit transfer event
    crate::event::emit_transfer(&env, from, to, token_id);

    Ok(())
}
