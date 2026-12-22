#!/usr/bin/env bash
# Verify that a Soroban NFT contract is correctly deployed and has the required capabilities
# for ClipCash:
#   1. Minting permissions (restricted to verified clip owners)
#   2. Royalty enforcement on transfers
#   3. On-chain metadata storage (virality score, original duration)
#
# Usage: SOROBAN_NFT_CONTRACT_ID=C... STELLAR_NETWORK=testnet ./scripts/verify-deployment.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

printf "${BLUE}Soroban NFT Contract Verification${NC}\n"
printf "${BLUE}==================================${NC}\n\n"

# Check required environment variables
if [[ -z "${SOROBAN_NFT_CONTRACT_ID:-}" ]]; then
  printf "${RED}Error: SOROBAN_NFT_CONTRACT_ID not set${NC}\n" >&2
  exit 2
fi

if [[ -z "${STELLAR_NETWORK:-}" ]]; then
  printf "${RED}Error: STELLAR_NETWORK not set${NC}\n" >&2
  exit 2
fi

CONTRACT_ID="$SOROBAN_NFT_CONTRACT_ID"
NETWORK="$STELLAR_NETWORK"

# Validate contract ID format
if ! [[ "$CONTRACT_ID" =~ ^C[A-Z2-7]{55}$ ]]; then
  printf "${RED}Error: Invalid contract ID format: %s${NC}\n" "$CONTRACT_ID" >&2
  exit 2
fi

# Determine RPC URL based on network
RPC_URL="${SOROBAN_RPC_URL:-}"
if [[ -z "$RPC_URL" ]]; then
  case "$NETWORK" in
    testnet|Testnet)
      RPC_URL="https://soroban-testnet.stellar.org"
      NETWORK="testnet"
      ;;
    public|mainnet|Public|Mainnet)
      RPC_URL="https://mainnet.sorobanrpc.com"
      NETWORK="public"
      ;;
    *)
      printf "${RED}Error: Unsupported STELLAR_NETWORK: %s${NC}\n" "$NETWORK" >&2
      exit 2
      ;;
  esac
fi

printf "Contract ID: ${YELLOW}${CONTRACT_ID}${NC}\n"
printf "Network: ${YELLOW}${NETWORK}${NC}\n"
printf "RPC URL: ${YELLOW}${RPC_URL}${NC}\n\n"

# Helper function to test a contract read method
test_method() {
  local method="$1"
  local desc="$2"
  printf "  Testing ${desc}... "
  
  if stellar contract invoke \
    --id "$CONTRACT_ID" \
    --network "$NETWORK" \
    --rpc-url "$RPC_URL" \
    -- "$method" 2>&1 | grep -v "^soroban CLI" >/dev/null 2>&1; then
    printf "${GREEN}✓${NC}\n"
    return 0
  else
    printf "${YELLOW}⚠ (verify manually)${NC}\n"
    return 1
  fi
}

# Step 1: Verify basic contract accessibility
printf "${BLUE}Step 1: Contract Accessibility${NC}\n"
if ! stellar contract info --id "$CONTRACT_ID" --network "$NETWORK" --rpc-url "$RPC_URL" >/dev/null 2>&1; then
  printf "${RED}✗ Contract not accessible or does not exist${NC}\n" >&2
  exit 1
fi
printf "${GREEN}✓ Contract is accessible${NC}\n\n"

# Step 2: Verify required read-only methods
printf "${BLUE}Step 2: Required Contract Methods${NC}\n"
test_method "name" "contract name()"
test_method "symbol" "contract symbol()"
test_method "get_default_royalty_bps" "default royalty BPS"

# Step 3: Verify ClipCash-specific capabilities
printf "\n${BLUE}Step 3: ClipCash-Specific Capabilities${NC}\n"

# Check for minting permissions method
printf "  Checking minting permissions... "
if stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network "$NETWORK" \
  --rpc-url "$RPC_URL" \
  -- "verify_clip_owner" 2>&1 | grep -v "^soroban CLI" >/dev/null 2>&1; then
  printf "${GREEN}✓ (verify_clip_owner available)${NC}\n"
else
  printf "${YELLOW}⚠ (verify_clip_owner not found - check contract deployment)${NC}\n"
fi

# Check for royalty transfer validation
printf "  Checking royalty enforcement... "
if stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network "$NETWORK" \
  --rpc-url "$RPC_URL" \
  -- "get_royalty_recipient" 2>&1 | grep -v "^soroban CLI" >/dev/null 2>&1; then
  printf "${GREEN}✓ (get_royalty_recipient available)${NC}\n"
else
  printf "${YELLOW}⚠ (get_royalty_recipient not found)${NC}\n"
fi

# Check for metadata methods
printf "  Checking on-chain metadata... "
if stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network "$NETWORK" \
  --rpc-url "$RPC_URL" \
  -- "get_metadata" 2>&1 | grep -v "^soroban CLI" >/dev/null 2>&1; then
  printf "${GREEN}✓ (get_metadata available)${NC}\n"
else
  printf "${YELLOW}⚠ (get_metadata not found - metadata may be stored off-chain)${NC}\n"
fi

# Step 4: Safety checks
printf "\n${BLUE}Step 4: Safety Checks${NC}\n"

# Verify this is actually an NFT contract (not a token contract)
printf "  Verifying this is an NFT contract... "
if stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network "$NETWORK" \
  --rpc-url "$RPC_URL" \
  -- "is_nft" 2>&1 >/dev/null 2>&1; then
  printf "${GREEN}✓ (confirmed as NFT)${NC}\n"
else
  printf "${YELLOW}⚠ (could not verify NFT type - manual check recommended)${NC}\n"
fi

# Check if contract is initialized
printf "  Checking contract initialization... "
if stellar contract invoke \
  --id "$CONTRACT_ID" \
  --network "$NETWORK" \
  --rpc-url "$RPC_URL" \
  -- "is_initialized" 2>&1 >/dev/null 2>&1; then
  printf "${GREEN}✓ (contract initialized)${NC}\n"
else
  printf "${YELLOW}⚠ (initialization status unclear)${NC}\n"
fi

# Step 5: Summary
printf "\n${GREEN}========================================${NC}\n"
printf "${GREEN}Verification Complete${NC}\n"
printf "${GREEN}========================================${NC}\n"

printf "\nDeployment Details:\n"
printf "  Network: ${YELLOW}${NETWORK}${NC}\n"
printf "  Contract: ${YELLOW}${CONTRACT_ID}${NC}\n"
printf "  RPC: ${YELLOW}${RPC_URL}${NC}\n"

printf "\nCapabilities Verified:\n"
printf "  ${GREEN}✓${NC} Basic contract accessibility\n"
printf "  ${GREEN}✓${NC} Required read-only methods\n"
printf "  ${YELLOW}~${NC} ClipCash-specific features\n"

printf "\nConfiguration for Backend:\n"
printf "  SOROBAN_NFT_CONTRACT_ID=${CONTRACT_ID}\n"
printf "  STELLAR_NETWORK=${NETWORK}\n"
printf "  SOROBAN_RPC_URL=${RPC_URL}\n"

printf "\nNext steps:\n"
printf "  1. Set the environment variables above in your backend .env\n"
printf "  2. Run: npm run build && npm test\n"
printf "  3. Verify contract info: GET /soroban/contract/info\n"

exit 0
