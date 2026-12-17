/**
 * Prepare an unsigned ClipCash Soroban mint transaction from a backend.
 *
 * This repository does not include the contract source or generated contract
 * bindings, so the example uses the Stellar SDK Contract invocation API with
 * the mint ABI currently used by NftMintService.
 *
 * Usage:
 *   SOROBAN_NFT_CONTRACT_ID=C... STELLAR_NETWORK=testnet \
 *     npx ts-node examples/mint-from-backend.ts <clip_id> <wallet_address>
 */
import {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';

const [clip_id, walletAddress] = process.argv.slice(2);
const contractId = process.env.SOROBAN_NFT_CONTRACT_ID;
const network = process.env.STELLAR_NETWORK?.toLowerCase();
const rpcUrl =
  process.env.SOROBAN_RPC_URL ??
  (network === 'testnet'
    ? 'https://soroban-testnet.stellar.org'
    : network === 'public'
      ? 'https://mainnet.sorobanrpc.com'
      : undefined);

function getPassphrase(): string {
  if (network === 'testnet') return Networks.TESTNET;
  if (network === 'public') return Networks.PUBLIC;
  throw new Error('STELLAR_NETWORK must be testnet or public');
}

function mapOf(entries: Array<[string, xdr.ScVal]>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    entries.map(
      ([key, val]) =>
        new xdr.ScMapEntry({
          key: nativeToScVal(key, { type: 'string' }),
          val,
        }),
    ),
  );
}

async function main(): Promise<void> {
  if (!clip_id || !/^[1-9]\d*$/.test(clip_id)) {
    throw new Error('Provide a positive numeric clip_id');
  }
  if (!walletAddress || !StrKey.isValidEd25519PublicKey(walletAddress)) {
    throw new Error('Provide a valid Stellar wallet address');
  }
  if (!contractId) {
    throw new Error('SOROBAN_NFT_CONTRACT_ID is required');
  }
  if (!rpcUrl) {
    throw new Error('Set SOROBAN_RPC_URL or STELLAR_NETWORK=testnet|public');
  }

  const passphrase = getPassphrase();
  const server = new rpc.Server(rpcUrl);
  const sourceAccount = await server.getAccount(walletAddress);
  const contract = new Contract(contractId);
  const metadataUri =
    process.env.METADATA_URI ?? `https://clips.cash/metadata/${clip_id}`;
  const collectionId = process.env.COLLECTION_ID ?? 'viral-clips';
  const royaltyBps = Number(process.env.CREATOR_ROYALTY_BPS ?? 1000);
  const platformWallet = process.env.PLATFORM_WALLET_ADDRESS;
  const platformRoyaltyBps = Number(process.env.PLATFORM_ROYALTY_BPS ?? 100);
  const isSoulbound = process.env.IS_SOULBOUND === 'true';

  if (!platformWallet || !StrKey.isValidEd25519PublicKey(platformWallet)) {
    throw new Error(
      'Set PLATFORM_WALLET_ADDRESS to a valid Stellar wallet address',
    );
  }
  if (
    !Number.isInteger(royaltyBps) ||
    !Number.isInteger(platformRoyaltyBps) ||
    royaltyBps < 0 ||
    platformRoyaltyBps < 0 ||
    royaltyBps + platformRoyaltyBps > 10000
  ) {
    throw new Error(
      'Creator and platform royalties must total at most 10000 BPS',
    );
  }

  const recipients = xdr.ScVal.scvVec([
    mapOf([
      ['wallet', nativeToScVal(walletAddress, { type: 'address' })],
      ['bps', nativeToScVal(royaltyBps, { type: 'u32' })],
      ['label', nativeToScVal('creator', { type: 'string' })],
    ]),
    mapOf([
      ['wallet', nativeToScVal(platformWallet, { type: 'address' })],
      ['bps', nativeToScVal(platformRoyaltyBps, { type: 'u32' })],
      ['label', nativeToScVal('platform', { type: 'string' })],
    ]),
  ]);
  const royaltyExtension = mapOf([
    ['recipients', recipients],
    ['is_soulbound', nativeToScVal(isSoulbound, { type: 'bool' })],
  ]);

  const transaction = new TransactionBuilder(sourceAccount, {
    fee: '10000',
    networkPassphrase: passphrase,
  })
    .addOperation(
      contract.call(
        'mint',
        nativeToScVal(walletAddress, { type: 'address' }),
        nativeToScVal(clip_id, { type: 'string' }),
        nativeToScVal(collectionId, { type: 'string' }),
        nativeToScVal(metadataUri, { type: 'string' }),
        nativeToScVal(royaltyBps, { type: 'u32' }),
        royaltyExtension,
      ),
    )
    .setTimeout(300)
    .build();

  console.log(transaction.toXDR());
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
