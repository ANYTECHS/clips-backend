#!/usr/bin/env bash
# Pre-deployment validation script
# Checks that all prerequisites are met before deploying to Stellar
# Validates:
#   - Environment variables configured
#   - Dependencies installed
#   - Contract built
#   - Minting permission controls setup
#   - Royalty payment configuration
#   - Metadata storage configuration
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

CHECKS_PASSED=0
CHECKS_FAILED=0
CHECKS_WARNING=0

# Helper functions
check_pass() {
  printf "${GREEN}✓${NC} %s\n" "$1"
  ((CHECKS_PASSED++))
}

check_fail() {
  printf "${RED}✗${NC} %s\n" "$1"
  ((CHECKS_FAILED++))
}

check_warn() {
  printf "${YELLOW}⚠${NC} %s\n" "$1"
  ((CHECKS_WARNING++))
}

printf "${BLUE}ClipCash Pre-Deployment Checks${NC}\n"
printf "${BLUE}==============================${NC}\n\n"

# 1. Environment variables
printf "${BLUE}Environment Variables${NC}\n"

if [[ -n "${STELLAR_SOURCE:-}" ]]; then
  check_pass "STELLAR_SOURCE set"
else
  check_fail "STELLAR_SOURCE not set (required for deployment)"
fi

if [[ -n "${SOROBAN_NFT_WASM:-}" ]]; then
  if [[ -f "$SOROBAN_NFT_WASM" ]]; then
    check_pass "SOROBAN_NFT_WASM exists: $SOROBAN_NFT_WASM"
  else
    check_fail "SOROBAN_NFT_WASM file not found: $SOROBAN_NFT_WASM"
  fi
else
  check_fail "SOROBAN_NFT_WASM not set (required for deployment)"
fi

if [[ -n "${STELLAR_NETWORK:-}" ]]; then
  case "$STELLAR_NETWORK" in
    testnet|public)
      check_pass "STELLAR_NETWORK set: $STELLAR_NETWORK"
      ;;
    *)
      check_fail "STELLAR_NETWORK invalid: $STELLAR_NETWORK (expected testnet or public)"
      ;;
  esac
else
  check_warn "STELLAR_NETWORK not set (defaults to testnet)"
fi

if [[ -n "${SOROBAN_NFT_CONTRACT_ID:-}" ]]; then
  check_warn "SOROBAN_NFT_CONTRACT_ID already set (will deploy new contract)"
else
  check_pass "SOROBAN_NFT_CONTRACT_ID not set (will be assigned by deployment)"
fi

# 2. Command-line tools
printf "\n${BLUE}Command-line Tools${NC}\n"

for cmd in stellar node npm; do
  if command -v "$cmd" >/dev/null 2>&1; then
    version=$("$cmd" --version 2>&1 | head -1)
    check_pass "$cmd installed: $version"
  else
    check_fail "$cmd not found on PATH"
  fi
done

# 3. Dependencies
printf "\n${BLUE}Project Dependencies${NC}\n"

cd "$PROJECT_ROOT"

if [[ -d "node_modules" ]]; then
  check_pass "node_modules directory exists"
  
  # Check specific dependencies
  if [[ -d "node_modules/@stellar/stellar-sdk" ]]; then
    check_pass "@stellar/stellar-sdk installed"
  else
    check_warn "@stellar/stellar-sdk not found (npm ci may be needed)"
  fi
else
  check_warn "node_modules not found (run npm ci)"
fi

# 4. Backend configuration
printf "\n${BLUE}Backend Configuration${NC}\n"

if [[ -f ".env" ]]; then
  check_pass ".env file exists"
  
  # Check for critical variables
  for var in DATABASE_URL JWT_SECRET ENCRYPTION_SECRET; do
    if grep -q "^${var}=" .env; then
      check_pass "  - $var configured"
    else
      check_warn "  - $var not configured"
    fi
  done
  
  # Check Stellar-specific vars
  for var in STELLAR_NETWORK STELLAR_PLATFORM_SECRET STELLAR_WALLET_ADDRESS; do
    if grep -q "^${var}=" .env; then
      check_pass "  - $var configured"
    else
      check_warn "  - $var not configured"
    fi
  done
else
  check_fail ".env file not found (copy from .env.example)"
fi

# 5. Contract-specific features
printf "\n${BLUE}Contract Feature Checks${NC}\n"

# Check for minting permission code
if grep -r "verify_clip_owner\|verify.*owner\|authorized.*mint" \
  "$PROJECT_ROOT/contract/src" \
  "$PROJECT_ROOT/src" 2>/dev/null | grep -q .; then
  check_pass "Minting permission controls found in codebase"
else
  check_warn "Minting permission controls may not be implemented"
fi

# Check for royalty code
if grep -r "royalty\|royalty_bps\|creator_royalty" \
  "$PROJECT_ROOT/contract/src" \
  "$PROJECT_ROOT/src" 2>/dev/null | grep -q .; then
  check_pass "Royalty enforcement code found"
else
  check_warn "Royalty enforcement code may not be complete"
fi

# Check for metadata storage
if grep -r "metadata\|virality\|duration" \
  "$PROJECT_ROOT/contract/src" \
  "$PROJECT_ROOT/src" 2>/dev/null | grep -q .; then
  check_pass "On-chain metadata code found"
else
  check_warn "On-chain metadata implementation may be incomplete"
fi

# 6. Build status
printf "\n${BLUE}Build Status${NC}\n"

if [[ -d "dist" ]]; then
  check_pass "Backend build output (dist) exists"
else
  check_warn "Backend not built yet (run npm run build)"
fi

if [[ -f "contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm" ]]; then
  check_pass "Contract WASM built"
else
  check_warn "Contract WASM not built (run cargo build --release in contract/)"
fi

# 7. Database migrations
printf "\n${BLUE}Database Migrations${NC}\n"

if [[ -d "prisma/migrations" ]] && [[ $(ls -1 prisma/migrations | wc -l) -gt 0 ]]; then
  check_pass "Database migrations exist"
else
  check_warn "No database migrations found"
fi

# 8. Network accessibility
printf "\n${BLUE}Network Connectivity${NC}\n"

NETWORK="${STELLAR_NETWORK:-testnet}"
if [[ "$NETWORK" == "testnet" ]]; then
  RPC_URL="https://soroban-testnet.stellar.org"
else
  RPC_URL="https://mainnet.sorobanrpc.com"
fi

if timeout 5 curl -s -f "$RPC_URL/health" >/dev/null 2>&1; then
  check_pass "Stellar RPC endpoint reachable: $RPC_URL"
else
  check_warn "Stellar RPC endpoint not reachable or slow"
fi

# Summary
printf "\n${BLUE}========================================${NC}\n"
printf "${BLUE}Pre-Deployment Check Summary${NC}\n"
printf "${BLUE}========================================${NC}\n\n"

printf "Passed:  ${GREEN}${CHECKS_PASSED}${NC}\n"
printf "Warning: ${YELLOW}${CHECKS_WARNING}${NC}\n"
printf "Failed:  ${RED}${CHECKS_FAILED}${NC}\n"

if [[ $CHECKS_FAILED -gt 0 ]]; then
  printf "\n${RED}Critical issues detected. Please fix them before deploying.${NC}\n"
  exit 1
fi

if [[ $CHECKS_WARNING -gt 0 ]]; then
  printf "\n${YELLOW}Some warnings detected. Review them before deploying.${NC}\n"
  exit 0
fi

printf "\n${GREEN}All checks passed! Ready for deployment.${NC}\n"
exit 0
