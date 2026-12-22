use soroban_sdk::{Address, Env, Symbol, String};

/// Emit when the contract is initialized.
pub fn emit_initialized(env: &Env, admin: Address, platform_royalty_bps: u32) {
    env.events().publish(
        (Symbol::new(env, "initialized"),),
        (admin, platform_royalty_bps),
    );
}

/// Emit when an NFT is minted.
pub fn emit_mint(
    env: &Env,
    creator: Address,
    token_id: u32,
    clip_id: u32,
    creator_royalty_bps: u32,
) {
    env.events().publish(
        (Symbol::new(env, "mint"),),
        (creator, token_id, clip_id, creator_royalty_bps),
    );
}

/// Emit when an NFT is transferred.
pub fn emit_transfer(env: &Env, from: Address, to: Address, token_id: u32) {
    env.events().publish(
        (Symbol::new(env, "transfer"),),
        (from, to, token_id),
    );
}

/// Emit when approval is granted.
pub fn emit_approve(env: &Env, owner: Address, spender: Address, token_id: u32) {
    env.events().publish(
        (Symbol::new(env, "approve"),),
        (owner, spender, token_id),
    );
}

/// Emit when royalty settings are updated.
pub fn emit_royalty_updated(env: &Env, token_id: u32, creator_royalty_bps: u32) {
    env.events().publish(
        (Symbol::new(env, "royalty_updated"),),
        (token_id, creator_royalty_bps),
    );
}

/// Emit when a clip is blacklisted.
pub fn emit_clip_blacklisted(env: &Env, clip_id: u32) {
    env.events()
        .publish((Symbol::new(env, "clip_blacklisted"),), (clip_id,));
}

/// Emit when collection metadata is updated.
pub fn emit_metadata_updated(env: &Env, field: String, value: String) {
    env.events().publish(
        (Symbol::new(env, "metadata_updated"),),
        (field, value),
    );
}
