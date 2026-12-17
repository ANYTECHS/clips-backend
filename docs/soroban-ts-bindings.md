# Soroban TypeScript Contract Bindings

Typed TypeScript bindings for the ClipCash Soroban NFT contract are provided in
`src/nft/bindings/clipcash-nft.ts`.

These bindings wrap `@stellar/stellar-sdk` `Contract` + `rpc.Server` calls with
named, typed methods so frontend/backend integrations do not hand-roll method
names or ScVal encoding.

## Regenerating bindings (soroban-cli)

When the contract WASM / deployed contract ID is available, regenerate with:

```bash
soroban contract bindings typescript \
  --contract-id "$SOROBAN_NFT_CONTRACT_ID" \
  --network testnet \
  --output-dir src/nft/bindings/generated
```

Commit the generated output and update the wrapper if the contract surface changes.

## Usage example (read-only views)

```ts
import { createClipCashNftBindings } from '../nft/bindings';

const nft = createClipCashNftBindings({
  contractId: process.env.SOROBAN_NFT_CONTRACT_ID,
  rpcUrl: process.env.SOROBAN_RPC_URL,
  networkPassphrase: process.env.SOROBAN_NETWORK_PASSPHRASE,
});

const branding = await nft.getCollectionBranding();
console.log(branding.name, branding.symbol);

const totalSupply = await nft.totalSupply();
const owner = await nft.ownerOf(42);
```

## Usage example (admin transaction build)

```ts
import { createClipCashNftBindings } from '../nft/bindings';

const nft = createClipCashNftBindings();

// Returns unsigned XDR for wallet signing (admin-only contract method).
const tx = await nft.prepareSetName(process.env.ADMIN_PUBLIC_KEY!, 'ClipCash V2');
console.log(tx.xdr); // sign + submit with wallet
```

## Frontend integration notes

- Use `name()` / `symbol()` for collection branding display.
- Use `totalSupply()` for supply displays.
- Use `ownerOf(tokenId)` / `getClipId(tokenId)` for token detail views.
- Admin methods return **unsigned XDR**; the admin wallet must sign and submit.
- For royalty calculation in UI previews, use the backend helper
  `calculateRoyalty(salePrice, royaltyBps)` (BPS, truncates toward zero).
