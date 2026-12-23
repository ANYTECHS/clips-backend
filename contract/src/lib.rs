#![no_std]

use soroban_sdk::{contract, contractimpl, Address, Env, String};

pub mod admin;
pub mod approval;
pub mod error;
pub mod event;
pub mod metadata;
pub mod mint;
pub mod ownership;
pub mod royalty;
pub mod storage;
pub mod transfer;

pub use error::ContractError;
pub use royalty::FractionalRoyalty;

/// Semantic version of the deployed contract (SemVer 2.0.0).
///
/// Keep this in sync with `Cargo.toml`'s package version. See
/// `contract/README.md` for the semantic versioning policy.
pub const VERSION: &str = "1.0.0";

#[contract]
pub struct ClipCashNft;

#[contractimpl]
impl ClipCashNft {
    /// Initialize the collection. Can only be called once.
    pub fn initialize(
        env: Env,
        name: String,
        symbol: String,
        admin: Address,
        platform_royalty_bps: u32,
    ) -> Result<(), ContractError> {
        if storage::is_initialized(&env) {
            return Err(ContractError::AlreadyInitialized);
        }

        if name.len() == 0 || name.len() > 256 || symbol.len() == 0 || symbol.len() > 32 {
            return Err(ContractError::InvalidParameter);
        }

        if platform_royalty_bps > royalty::MAX_ROYALTY_BPS {
            return Err(ContractError::InvalidRoyaltyBps);
        }

        admin.require_auth();

        storage::init_storage(
            &env,
            name,
            symbol,
            admin.clone(),
            platform_royalty_bps,
        );
        event::emit_initialized(&env, admin, platform_royalty_bps);

        Ok(())
    }

    /// Return the deployed contract version using Semantic Versioning.
    pub fn version(env: Env) -> String {
        String::from_str(&env, VERSION)
    }

    /// Return the collection name.
    pub fn name(env: Env) -> String {
        storage::get_name(&env)
    }

    /// Return the collection symbol.
    pub fn symbol(env: Env) -> String {
        storage::get_symbol(&env)
    }

    /// Return the total number of minted tokens.
    pub fn total_supply(env: Env) -> u32 {
        storage::get_token_count(&env)
    }

    /// Return the owner of a token.
    pub fn owner_of(env: Env, token_id: u32) -> Result<Address, ContractError> {
        ownership::owner_of(env, token_id)
    }

    /// Return the number of tokens owned by an address.
    pub fn balance_of(env: Env, owner: Address) -> u32 {
        ownership::balance_of(env, owner)
    }

    /// Return the clip ID associated with a token.
    pub fn get_clip_id(env: Env, token_id: u32) -> Result<u32, ContractError> {
        ownership::get_clip_id(env, token_id)
    }

    /// Return whether a token has been minted.
    ///
    /// Uses a direct persistent-storage existence check and does not
    /// deserialize the owner record.
    pub fn exists(env: Env, token_id: u32) -> bool {
        ownership::token_exists(&env, token_id)
    }

    /// Return the metadata URI for a token.
    pub fn metadata_uri(env: Env, token_id: u32) -> Result<String, ContractError> {
        metadata::metadata_uri(env, token_id)
    }

    /// Return `(creator_royalty_bps, platform_royalty_bps)` for a token.
    pub fn royalty_info(env: Env, token_id: u32) -> Result<(u32, u32), ContractError> {
        royalty::royalty_info(env, token_id)
    }

    /// Mint a new NFT.
    pub fn mint(
        env: Env,
        creator: Address,
        clip_id: u32,
        metadata_uri: String,
        creator_royalty_bps: u32,
    ) -> Result<u32, ContractError> {
        mint::mint(env, creator, clip_id, metadata_uri, creator_royalty_bps)
    }

    /// Transfer a token from its current owner to another address.
    pub fn transfer_from(
        env: Env,
        from: Address,
        to: Address,
        token_id: u32,
    ) -> Result<(), ContractError> {
        transfer::transfer_from(env, from, to, token_id)
    }

    /// Approve a spender for a specific token.
    pub fn approve(
        env: Env,
        owner: Address,
        spender: Address,
        token_id: u32,
    ) -> Result<(), ContractError> {
        approval::approve(env, owner, spender, token_id)
    }

    /// Return the approved spender for a token, if any.
    pub fn approved_spender(
        env: Env,
        token_id: u32,
    ) -> Result<Option<Address>, ContractError> {
        approval::approved_spender(env, token_id)
    }

    /// Set the collection name (admin only).
    pub fn set_name(env: Env, name: String) -> Result<(), ContractError> {
        admin::set_name(env, name)
    }

    /// Set the collection symbol (admin only).
    pub fn set_symbol(env: Env, symbol: String) -> Result<(), ContractError> {
        admin::set_symbol(env, symbol)
    }

    /// Blacklist a clip, preventing new mints (admin only).
    pub fn blacklist_clip(env: Env, clip_id: u32) -> Result<(), ContractError> {
        admin::blacklist_clip(env, clip_id)
    }

    /// Return whether a clip is blacklisted.
    pub fn is_clip_blacklisted(env: Env, clip_id: u32) -> bool {
        admin::is_clip_blacklisted(env, clip_id)
    }

    /// Set the platform royalty in basis points (admin only).
    pub fn set_platform_royalty_bps(
        env: Env,
        platform_royalty_bps: u32,
    ) -> Result<(), ContractError> {
        admin::set_platform_royalty_bps(env, platform_royalty_bps)
    }

    /// Return the platform royalty in basis points.
    pub fn get_platform_royalty_bps(env: Env) -> u32 {
        storage::get_platform_royalty_bps(&env)
    }

    /// Alias used by deployment verification for the platform royalty.
    pub fn get_default_royalty_bps(env: Env) -> u32 {
        storage::get_platform_royalty_bps(&env)
    }

    /// Calculate the royalty amount, truncating fractional smallest units.
    ///
    /// Kept as a non-failing view for backwards compatibility; invalid inputs
    /// return `0`. Use [`ClipCashNft::calculate_royalty_checked`] for explicit
    /// errors.
    pub fn calculate_royalty(env: Env, sale_price: i128, royalty_bps: u32) -> i128 {
        royalty::calculate_royalty(env, sale_price, royalty_bps)
    }

    /// Calculate the royalty amount with checked arithmetic.
    pub fn calculate_royalty_checked(
        _env: Env,
        sale_price: i128,
        royalty_bps: u32,
    ) -> Result<i128, ContractError> {
        royalty::try_calculate_royalty(sale_price, royalty_bps)
    }

    /// Calculate the royalty amount using round-half-up for fractional
    /// smallest units. Recommended for 7-decimal Stellar assets.
    pub fn calculate_royalty_rounded(
        _env: Env,
        sale_price: i128,
        royalty_bps: u32,
    ) -> Result<i128, ContractError> {
        royalty::calculate_royalty_rounded(sale_price, royalty_bps)
    }

    /// Calculate the royalty amount rounding any non-zero fraction up.
    pub fn calculate_royalty_ceil(
        _env: Env,
        sale_price: i128,
        royalty_bps: u32,
    ) -> Result<i128, ContractError> {
        royalty::calculate_royalty_ceil(sale_price, royalty_bps)
    }

    /// Calculate the exact fractional royalty as `(amount, remainder)` where
    /// the exact value is `amount + remainder / 10_000` smallest units.
    pub fn calculate_fractional_royalty(
        _env: Env,
        sale_price: i128,
        royalty_bps: u32,
    ) -> Result<FractionalRoyalty, ContractError> {
        royalty::calculate_fractional_royalty(sale_price, royalty_bps)
    }

    /// Return 10^decimals for an asset with up to 7 decimal places.
    pub fn asset_scale(_env: Env, decimals: u32) -> Result<i128, ContractError> {
        royalty::asset_scale(decimals)
    }

    /// Convert whole asset units to the asset's smallest units (max 7
    /// decimals) using checked arithmetic.
    pub fn to_smallest_units(
        _env: Env,
        whole_units: i128,
        decimals: u32,
    ) -> Result<i128, ContractError> {
        royalty::to_smallest_units(whole_units, decimals)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    fn initialized_client(env: &Env) -> ClipCashNftClient<'_> {
        env.mock_all_auths();
        let contract_id = env.register_contract(None, ClipCashNft);
        let client = ClipCashNftClient::new(env, &contract_id);
        let admin = Address::generate(env);

        client.initialize(
            &String::from_str(env, "ClipCash NFTs"),
            &String::from_str(env, "CLIP"),
            &admin,
            &500,
        );

        client
    }

    #[test]
    fn test_version_constant_and_view() {
        let env = Env::default();
        let contract_id = env.register_contract(None, ClipCashNft);
        let client = ClipCashNftClient::new(&env, &contract_id);

        assert_eq!(VERSION, "1.0.0");
        assert_eq!(client.version(), String::from_str(&env, "1.0.0"));
    }

    #[test]
    fn test_exists_tracks_minted_tokens() {
        let env = Env::default();
        let client = initialized_client(&env);
        let creator = Address::generate(&env);

        assert!(!client.exists(&0));
        assert!(!client.exists(&1));

        let token_id = client.mint(
            &creator,
            &1,
            &String::from_str(&env, "ipfs://QmTest"),
            &1_000,
        );

        assert_eq!(token_id, 1);
        assert!(client.exists(&token_id));
        assert!(!client.exists(&2));
    }

    #[test]
    fn test_initialize_sets_collection_metadata() {
        let env = Env::default();
        let client = initialized_client(&env);

        assert_eq!(client.name(), String::from_str(&env, "ClipCash NFTs"));
        assert_eq!(client.symbol(), String::from_str(&env, "CLIP"));
        assert_eq!(client.total_supply(), 0);
        assert_eq!(client.get_platform_royalty_bps(), 500);
        assert_eq!(client.get_default_royalty_bps(), 500);
    }

    #[test]
    fn test_royalty_views_use_checked_fractional_math() {
        let env = Env::default();
        let contract_id = env.register_contract(None, ClipCashNft);
        let client = ClipCashNftClient::new(&env, &contract_id);

        // 2.525 stroops worth: floor 2, half-up 3, ceil 3.
        assert_eq!(client.calculate_royalty(&101, &250), 2);
        assert_eq!(client.calculate_royalty_checked(&101, &250), 2);
        assert_eq!(client.calculate_royalty_rounded(&101, &250), 3);
        assert_eq!(client.calculate_royalty_ceil(&101, &250), 3);

        let fractional = client.calculate_fractional_royalty(&101, &250);
        assert_eq!(fractional.amount, 2);
        assert_eq!(fractional.remainder, 5_250);

        assert_eq!(client.asset_scale(&7), 10_000_000);
        assert_eq!(client.to_smallest_units(&1, &7), 10_000_000);
    }
}
