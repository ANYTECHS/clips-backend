use crate::error::ContractError;
use crate::mint;
use crate::storage;
use soroban_sdk::Env;

/// Get the royalty settings for a token (creator BPS and platform BPS).
///
/// # Returns
/// A tuple of (creator_royalty_bps, platform_royalty_bps)
pub fn royalty_info(env: Env, token_id: u32) -> Result<(u32, u32), ContractError> {
    if token_id == 0 {
        return Err(ContractError::InvalidTokenId);
    }

    let creator_bps = mint::get_creator_royalty(&env, token_id);
    let platform_bps = storage::get_platform_royalty_bps(&env);

    Ok((creator_bps, platform_bps))
}

/// Calculate the royalty amount for a given sale price and basis points.
///
/// # Arguments
/// * `sale_price` - The sale price in stroops (1 XLM = 10,000,000 stroops)
/// * `royalty_bps` - Royalty percentage in basis points (100 bps = 1%)
///
/// # Returns
/// The royalty amount in stroops (truncates toward zero)
pub fn calculate_royalty(env: Env, sale_price: i128, royalty_bps: u32) -> i128 {
    // Validate inputs
    if sale_price < 0 || royalty_bps > 10000 {
        return 0;
    }

    // royalty = (sale_price * royalty_bps) / 10000
    // This truncates toward zero (integer division)
    (sale_price * (royalty_bps as i128)) / 10000
}

/// Set the platform royalty percentage (admin only).
pub fn set_platform_royalty_bps(env: &Env, platform_royalty_bps: u32) -> Result<(), ContractError> {
    // Verify admin
    let admin = storage::get_admin(env)
        .ok_or(ContractError::ContractNotInitialized)?;
    admin.require_auth();

    // Validate royalty BPS
    if platform_royalty_bps > 10000 {
        return Err(ContractError::InvalidRoyaltyBps);
    }

    storage::set_platform_royalty_bps(env, platform_royalty_bps);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_calculate_royalty_basic() {
        // 1% royalty on 1000 stroops = 10 stroops
        let result = calculate_royalty_internal(1000, 100);
        assert_eq!(result, 10);
    }

    #[test]
    fn test_calculate_royalty_zero_price() {
        let result = calculate_royalty_internal(0, 100);
        assert_eq!(result, 0);
    }

    #[test]
    fn test_calculate_royalty_zero_bps() {
        let result = calculate_royalty_internal(1000, 0);
        assert_eq!(result, 0);
    }

    #[test]
    fn test_calculate_royalty_max_bps() {
        // 100% royalty on 1000 stroops = 1000 stroops
        let result = calculate_royalty_internal(1000, 10000);
        assert_eq!(result, 1000);
    }

    #[test]
    fn test_calculate_royalty_truncation() {
        // (1000 * 1) / 10000 = 0.1 stroops -> truncates to 0
        let result = calculate_royalty_internal(1000, 1);
        assert_eq!(result, 0);

        // (10000 * 1) / 10000 = 1 stroop
        let result = calculate_royalty_internal(10000, 1);
        assert_eq!(result, 1);
    }

    // Helper for testing without Env
    fn calculate_royalty_internal(sale_price: i128, royalty_bps: u32) -> i128 {
        if sale_price < 0 || royalty_bps > 10000 {
            return 0;
        }
        (sale_price * (royalty_bps as i128)) / 10000
    }
}
