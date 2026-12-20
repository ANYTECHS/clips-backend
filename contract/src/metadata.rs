use crate::error::ContractError;
use crate::mint;
use soroban_sdk::{Env, String};

/// Get the metadata URI for a token.
pub fn metadata_uri(env: Env, token_id: u32) -> Result<String, ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    mint::get_metadata_uri(&env, token_id)
        .ok_or(ContractError::TokenNotFound)
}
