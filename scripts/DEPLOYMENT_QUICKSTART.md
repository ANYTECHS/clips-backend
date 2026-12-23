# Stellar Deployment Quick Start

Fast-track guide to deploy the ClipCash NFT contract to Stellar testnet or mainnet.

## 5-Minute Setup

### 1. Install Prerequisites

```bash
# Node.js & npm (required)
node --version  # 18+ required

# Stellar CLI (required for deployment)
# macOS
brew install stellar-cli
# or visit: https://developers.stellar.org/docs/tools/cli

# Verify installation
stellar --version
```

### 2. Configure Environment

```bash
# Copy example config
cp .env.example .env

# Edit .env and set minimum required vars:
# STELLAR_SOURCE=S...your...testnet...secret
# SOROBAN_NFT_WASM=./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
# STELLAR_NETWORK=testnet
# (Other vars can be defaults for initial testnet deployment)

# Or export directly:
export STELLAR_SOURCE="S...your...secret"
export SOROBAN_NFT_WASM="./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm"
```

### 3. Pre-Deployment Validation

```bash
# Quick sanity check
npm run deploy:checks

# Validate all env vars
npm run deploy:env-validate
```

### 4. Deploy to Testnet

```bash
npm run deploy:testnet
```

**Expected output:**

```
Contract ID: CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
Deployment record: ./deployments/deployment-testnet.json

Add these to .env:
SOROBAN_NFT_CONTRACT_ID=CAVNBF4R4IZM4JIGMUMGQ7VN5TXXDJ2QYY3XQVX44TPQXNPUFVWKIVU
STELLAR_NETWORK=testnet
```

### 5. Verify Deployment

```bash
# Automatically run after deploy, or manually:
npm run deploy:verify

# Or test via API once backend running:
curl http://localhost:3000/soroban/contract/info
```

---

## Testnet Walkthrough

### Step 1: Get a Testnet Account

```bash
# Visit Stellar Laboratory
# https://laboratory.stellar.org/#?network=test

# Or use Stellar CLI
stellar account create --source-secret "$STELLAR_SOURCE" --testnet
```

### Step 2: Fund Your Account

```bash
# Use Friendbot to fund testnet account
curl https://friendbot.stellar.org/?addr=G...your...public...address
```

### Step 3: Build Contract (if needed)

```bash
cd contract/
cargo build --release --target wasm32-unknown-unknown
cd ..

# Verify WASM exists
ls -lh contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
```

### Step 4: Deploy

```bash
npm run deploy:testnet

# Or manually with more control
export STELLAR_SOURCE="S...your...testnet...secret"
export SOROBAN_NFT_WASM="./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm"
./scripts/deploy-environment.sh testnet
```

### Step 5: Store Contract ID

```bash
# From deployment output, save the contract ID
export SOROBAN_NFT_CONTRACT_ID="C...id..."

# Add to .env for backend
echo "SOROBAN_NFT_CONTRACT_ID=$SOROBAN_NFT_CONTRACT_ID" >> .env

# Verify it's set
grep SOROBAN_NFT_CONTRACT_ID .env
```

### Step 6: Backend Integration

```bash
# Install backend dependencies
npm ci

# Build backend
npm run build

# Test contract integration
npm test -- soroban.spec.ts

# Start backend
npm run start:prod
```

---

## Mainnet Deployment

### Prerequisites

1. ✓ Testnet deployment completed
2. ✓ All features verified on testnet
3. ✓ Production account with ~10+ XLM funded
4. ✓ Explicit approval

### Deploy

```bash
export STELLAR_SOURCE="S...your...mainnet...secret"
export SOROBAN_NFT_WASM="./contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm"
export ALLOW_MAINNET_DEPLOY="true"

npm run deploy:mainnet

# Or manually
./scripts/deploy-environment.sh mainnet
```

### Verify Mainnet

```bash
export STELLAR_NETWORK="public"
export SOROBAN_NFT_CONTRACT_ID="C...your...mainnet...contract"
npm run deploy:verify

# Check on explorer
# https://stellar.expert/explorer/public
```

---

## Troubleshooting

### "STELLAR_SOURCE not set"

```bash
export STELLAR_SOURCE="S...your...secret"
# or add to .env
```

### "WASM file not found"

```bash
# Build the contract first
cd contract/
cargo build --release --target wasm32-unknown-unknown
cd ..

# Verify path
ls contract/target/wasm32-unknown-unknown/release/clipcash_nft.wasm
```

### "Insufficient balance"

**Testnet:** Fund via Friendbot
```bash
curl https://friendbot.stellar.org/?addr=G...your...public...address
```

**Mainnet:** Purchase XLM and transfer

### "Contract verification failed"

```bash
# Check contract exists
stellar contract info --id $SOROBAN_NFT_CONTRACT_ID --network testnet

# Manually verify
./scripts/verify-deployment.sh
```

### "Backend can't connect to contract"

```bash
# Check env vars set in backend
grep SOROBAN_NFT_CONTRACT_ID .env
grep STELLAR_NETWORK .env

# Restart backend
npm run build && npm run start:prod

# Test endpoint
curl http://localhost:3000/soroban/contract/info
```

---

## Next Steps

After successful deployment:

1. **Configure royalties**: Edit `.env` royalty BPS values
2. **Setup webhook**: For Stellar payment notifications
3. **Enable minting**: Update clip owner verification
4. **Test NFT flow**: Create test mints and transfers
5. **Monitor**: Setup alerts for deployment health

For detailed docs, see: [DEPLOYMENT_GUIDE.md](../docs/DEPLOYMENT_GUIDE.md)

---

## Common Commands

```bash
# Pre-flight checks
npm run deploy:checks

# Validate environment
npm run deploy:env-validate

# Deploy to testnet
npm run deploy:testnet

# Deploy to mainnet (with approval)
ALLOW_MAINNET_DEPLOY=true npm run deploy:mainnet

# Verify deployment
npm run deploy:verify

# Build backend after contract deployed
npm run build

# Run tests with contract
npm test

# Start backend
npm run start:prod
```

---

## Key Files

- `scripts/deploy-environment.sh` — Main orchestration
- `scripts/pre-deployment-checks.sh` — Validation
- `scripts/env-validator.ts` — Variable validation
- `docs/DEPLOYMENT_GUIDE.md` — Full guide
- `docs/STELLAR_DEPLOYMENT_FEATURES.md` — Feature details
- `.env.example` — Configuration template

---

## Support

- Stellar Docs: https://developers.stellar.org
- Soroban Docs: https://soroban.stellar.org
- Stellar CLI Help: `stellar contract deploy --help`
- Get testnet XLM: https://friendbot.stellar.org

