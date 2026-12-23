use crate::error::ContractError;
use crate::mint;
use crate::storage;
use soroban_sdk::{contracttype, Env};

/// Denominator used for basis-point calculations (100% = 10,000 bps).
pub const ROYALTY_DENOMINATOR: i128 = 10_000;

/// Maximum valid royalty setting (100%).
pub const MAX_ROYALTY_BPS: u32 = 10_000;

/// Stellar assets (XLM, USDC, and other Stellar Asset Contract tokens) use
/// 7 decimal places, so the smallest unit is 10^-7 of the asset.
pub const STELLAR_ASSET_DECIMALS: u32 = 7;

/// Largest sale price for which `sale_price * MAX_ROYALTY_BPS` cannot overflow
/// an `i128`. Any price above this limit is rejected by the checked helpers.
pub const MAX_SAFE_SALE_PRICE: i128 = i128::MAX / ROYALTY_DENOMINATOR;

/// Exact royalty split for a sale, preserving sub-unit precision.
///
/// The exact royalty is `amount + remainder / ROYALTY_DENOMINATOR` in the
/// smallest unit of the asset (stroops for 7-decimal Stellar assets).
/// `remainder` is always in `0..ROYALTY_DENOMINATOR`.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct FractionalRoyalty {
    pub amount: i128,
    pub remainder: i128,
}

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

/// Validate royalty inputs and enforce the safe arithmetic limits.
fn validate_royalty_inputs(sale_price: i128, royalty_bps: u32) -> Result<(), ContractError> {
    if sale_price < 0 || sale_price > MAX_SAFE_SALE_PRICE {
        return Err(ContractError::InvalidAmount);
    }
    if royalty_bps > MAX_ROYALTY_BPS {
        return Err(ContractError::InvalidRoyaltyBps);
    }
    Ok(())
}

/// Compute the exact fractional royalty using checked arithmetic.
///
/// Returns `amount` (whole smallest units) and `remainder` (numerator over
/// `ROYALTY_DENOMINATOR`) without losing precision. Use
/// [`calculate_royalty_rounded`] or [`calculate_royalty_ceil`] when an integer
/// settlement amount is required.
pub fn calculate_fractional_royalty(
    sale_price: i128,
    royalty_bps: u32,
) -> Result<FractionalRoyalty, ContractError> {
    validate_royalty_inputs(sale_price, royalty_bps)?;

    // sale_price <= MAX_SAFE_SALE_PRICE and royalty_bps <= 10,000, so this
    // multiplication is guaranteed not to overflow; checked_mul is still used
    // as defense in depth if the limits ever change.
    let product = sale_price
        .checked_mul(royalty_bps as i128)
        .ok_or(ContractError::RoyaltyCalculationFailed)?;

    Ok(FractionalRoyalty {
        amount: product / ROYALTY_DENOMINATOR,
        remainder: product % ROYALTY_DENOMINATOR,
    })
}

/// Calculate the royalty amount, truncating fractional smallest units toward
/// zero. Returns `ContractError` if inputs are invalid or out of safe range.
pub fn try_calculate_royalty(
    sale_price: i128,
    royalty_bps: u32,
) -> Result<i128, ContractError> {
    Ok(calculate_fractional_royalty(sale_price, royalty_bps)?.amount)
}

/// Calculate the royalty amount with round-half-up semantics.
///
/// A fractional part of exactly 0.5 smallest units rounds away from zero. This
/// is the recommended mode for settling fractional royalties on 7-decimal
/// Stellar assets without systematically underpaying creators.
pub fn calculate_royalty_rounded(
    sale_price: i128,
    royalty_bps: u32,
) -> Result<i128, ContractError> {
    let fractional = calculate_fractional_royalty(sale_price, royalty_bps)?;
    if fractional.remainder * 2 >= ROYALTY_DENOMINATOR {
        fractional
            .amount
            .checked_add(1)
            .ok_or(ContractError::RoyaltyCalculationFailed)
    } else {
        Ok(fractional.amount)
    }
}

/// Calculate the royalty amount rounding any non-zero fractional smallest
/// unit up (ceiling). Useful when the recipient must receive at least the
/// exact fractional entitlement.
pub fn calculate_royalty_ceil(
    sale_price: i128,
    royalty_bps: u32,
) -> Result<i128, ContractError> {
    let fractional = calculate_fractional_royalty(sale_price, royalty_bps)?;
    if fractional.remainder > 0 {
        fractional
            .amount
            .checked_add(1)
            .ok_or(ContractError::RoyaltyCalculationFailed)
    } else {
        Ok(fractional.amount)
    }
}

/// Calculate the royalty amount for a given sale price and basis points.
///
/// # Arguments
/// * `sale_price` - The sale price in the asset's smallest unit (stroops for
///   7-decimal Stellar assets; 1 XLM = 10,000,000 stroops)
/// * `royalty_bps` - Royalty percentage in basis points (100 bps = 1%)
///
/// # Returns
/// The royalty amount in the same smallest unit (truncates toward zero).
/// Invalid inputs (negative price, bps > 10,000, or price above
/// `MAX_SAFE_SALE_PRICE`) return `0` for backwards compatibility; use
/// [`try_calculate_royalty`] or [`calculate_royalty_rounded`] when the caller
/// needs to distinguish errors and fractional remainders.
pub fn calculate_royalty(_env: Env, sale_price: i128, royalty_bps: u32) -> i128 {
    try_calculate_royalty(sale_price, royalty_bps).unwrap_or(0)
}

/// Return the number of smallest units in one whole asset unit for an asset
/// with `decimals` decimal places. Supports Stellar's 0..=7 decimal range.
///
/// For a 7-decimal asset (e.g. USDC on Stellar), `asset_scale(7)` is
/// `10_000_000`.
pub fn asset_scale(decimals: u32) -> Result<i128, ContractError> {
    if decimals > STELLAR_ASSET_DECIMALS {
        return Err(ContractError::InvalidParameter);
    }
    Ok(10i128.pow(decimals))
}

/// Convert a non-negative whole-unit amount into the asset's smallest units
/// using checked arithmetic. Supports assets with up to 7 decimal places.
pub fn to_smallest_units(whole_units: i128, decimals: u32) -> Result<i128, ContractError> {
    if whole_units < 0 {
        return Err(ContractError::InvalidAmount);
    }
    let scale = asset_scale(decimals)?;
    whole_units
        .checked_mul(scale)
        .ok_or(ContractError::RoyaltyCalculationFailed)
}

/// Set the platform royalty percentage (admin only).
pub fn set_platform_royalty_bps(env: &Env, platform_royalty_bps: u32) -> Result<(), ContractError> {
    // Verify admin
    let admin = storage::get_admin(env)
        .ok_or(ContractError::ContractNotInitialized)?;
    admin.require_auth();

    // Validate royalty BPS
    if platform_royalty_bps > MAX_ROYALTY_BPS {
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
        assert_eq!(try_calculate_royalty(1000, 100).unwrap(), 10);
    }

    #[test]
    fn test_calculate_royalty_zero_price() {
        assert_eq!(try_calculate_royalty(0, 100).unwrap(), 0);
    }

    #[test]
    fn test_calculate_royalty_zero_bps() {
        assert_eq!(try_calculate_royalty(1000, 0).unwrap(), 0);
    }

    #[test]
    fn test_calculate_royalty_max_bps() {
        // 100% royalty on 1000 stroops = 1000 stroops
        assert_eq!(try_calculate_royalty(1000, 10_000).unwrap(), 1000);
    }

    #[test]
    fn test_calculate_royalty_truncation() {
        // (1000 * 1) / 10000 = 0.1 stroops -> truncates to 0
        assert_eq!(try_calculate_royalty(1000, 1).unwrap(), 0);
        // (10000 * 1) / 10000 = 1 stroop
        assert_eq!(try_calculate_royalty(10_000, 1).unwrap(), 1);
    }

    #[test]
    fn test_calculate_royalty_rejects_invalid_inputs() {
        assert_eq!(
            try_calculate_royalty(-1, 100),
            Err(ContractError::InvalidAmount)
        );
        assert_eq!(
            try_calculate_royalty(1000, 10_001),
            Err(ContractError::InvalidRoyaltyBps)
        );
    }

    #[test]
    fn test_calculate_royalty_max_safe_price_does_not_overflow() {
        let result = try_calculate_royalty(MAX_SAFE_SALE_PRICE, MAX_ROYALTY_BPS).unwrap();
        assert_eq!(result, MAX_SAFE_SALE_PRICE);
    }

    #[test]
    fn test_calculate_royalty_above_safe_limit_is_rejected() {
        assert_eq!(
            try_calculate_royalty(i128::MAX, 10_000),
            Err(ContractError::InvalidAmount)
        );
        assert_eq!(
            try_calculate_royalty(MAX_SAFE_SALE_PRICE + 1, 1),
            Err(ContractError::InvalidAmount)
        );
    }

    #[test]
    fn test_calculate_royalty_wrapper_returns_zero_instead_of_panicking() {
        let env = Env::default();
        assert_eq!(calculate_royalty(env.clone(), i128::MAX, 10_000), 0);
        assert_eq!(calculate_royalty(env.clone(), -1, 100), 0);
        assert_eq!(calculate_royalty(env, 1000, 10_001), 0);
    }

    #[test]
    fn test_fractional_royalty_preserves_remainder() {
        let royalty = calculate_fractional_royalty(1_000, 1).unwrap();
        assert_eq!(royalty, FractionalRoyalty { amount: 0, remainder: 1_000 });

        let royalty = calculate_fractional_royalty(101, 250).unwrap();
        assert_eq!(royalty, FractionalRoyalty { amount: 2, remainder: 5_250 });
    }

    #[test]
    fn test_fractional_royalty_rounding_modes() {
        // Exact 0.25 units: half-up and floor round down, ceil rounds up.
        assert_eq!(try_calculate_royalty(1, 2_500).unwrap(), 0);
        assert_eq!(calculate_royalty_rounded(1, 2_500).unwrap(), 0);
        assert_eq!(calculate_royalty_ceil(1, 2_500).unwrap(), 1);

        // Exact 0.5 units: half-up and ceil round up, floor rounds down.
        assert_eq!(try_calculate_royalty(2, 2_500).unwrap(), 0);
        assert_eq!(calculate_royalty_rounded(2, 2_500).unwrap(), 1);
        assert_eq!(calculate_royalty_ceil(2, 2_500).unwrap(), 1);

        // 2.525 units: floor 2, half-up 3, ceil 3.
        assert_eq!(try_calculate_royalty(101, 250).unwrap(), 2);
        assert_eq!(calculate_royalty_rounded(101, 250).unwrap(), 3);
        assert_eq!(calculate_royalty_ceil(101, 250).unwrap(), 3);

        // Exact integer results are unaffected by rounding.
        assert_eq!(calculate_royalty_rounded(1_000_000, 250).unwrap(), 25_000);
        assert_eq!(calculate_royalty_ceil(1_000_000, 250).unwrap(), 25_000);
    }

    #[test]
    fn test_seven_decimal_asset_scale_and_royalty() {
        assert_eq!(asset_scale(7).unwrap(), 10_000_000);
        assert_eq!(asset_scale(0).unwrap(), 1);
        assert_eq!(asset_scale(8), Err(ContractError::InvalidParameter));

        // 1 USDC (7 decimals) = 10,000,000 base units.
        let one_usdc = to_smallest_units(1, 7).unwrap();
        assert_eq!(one_usdc, 10_000_000);
        // 2.5% of 1 USDC = 0.025 USDC = 250,000 base units.
        assert_eq!(try_calculate_royalty(one_usdc, 250).unwrap(), 250_000);

        // Sub-unit precision: 0.0000001 USDC at 75% = 0.000000075 USDC.
        let royalty = calculate_fractional_royalty(1, 7_500).unwrap();
        assert_eq!(royalty, FractionalRoyalty { amount: 0, remainder: 7_500 });
        assert_eq!(try_calculate_royalty(1, 7_500).unwrap(), 0);
        assert_eq!(calculate_royalty_rounded(1, 7_500).unwrap(), 1);
        assert_eq!(calculate_royalty_ceil(1, 7_500).unwrap(), 1);
    }

    #[test]
    fn test_to_smallest_units_checks_limits() {
        assert_eq!(to_smallest_units(-1, 7), Err(ContractError::InvalidAmount));
        assert_eq!(
            to_smallest_units(1_000, 8),
            Err(ContractError::InvalidParameter)
        );
        assert_eq!(
            to_smallest_units(i128::MAX, 7),
            Err(ContractError::RoyaltyCalculationFailed)
        );
    }
}
