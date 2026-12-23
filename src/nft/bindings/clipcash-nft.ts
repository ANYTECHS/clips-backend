/**
 * TypeScript bindings for the ClipCash Soroban NFT contract.
 *
 * Generated-style client wrapper (manual, kept in sync with contract surface).
 * Prefer these typed methods over ad-hoc `contract.call(...)` strings.
 *
 * Generation (when soroban CLI + wasm are available):
 *   soroban contract bindings typescript \
 *     --contract-id $SOROBAN_NFT_CONTRACT_ID \
 *     --network testnet \
 *     --output-dir src/nft/bindings/generated
 */
import {
  Account,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

export interface ClipCashNftBindingsOptions {
  contractId: string;
  rpcUrl: string;
  networkPassphrase: string;
}

export interface CollectionBranding {
  name: string;
  symbol: string;
  contractId: string;
}

export class ClipCashNftBindings {
  readonly contract: Contract;
  readonly server: rpc.Server;

  constructor(private readonly opts: ClipCashNftBindingsOptions) {
    this.contract = new Contract(opts.contractId);
    this.server = new rpc.Server(opts.rpcUrl);
  }

  // ── View calls (read-only) ───────────────────────────────────────────────

  async name(): Promise<string> {
    return String(await this.callView('name'));
  }

  async symbol(): Promise<string> {
    return String(await this.callView('symbol'));
  }

  async totalSupply(): Promise<number> {
    return Number(await this.callView('total_supply'));
  }

  async version(): Promise<string> {
    return String(await this.callView('version'));
  }

  async exists(tokenId: number): Promise<boolean> {
    return Boolean(
      await this.callView('exists', nativeToScVal(tokenId, { type: 'u32' })),
    );
  }

  async calculateRoyalty(salePrice: bigint, royaltyBps: number): Promise<bigint> {
    return BigInt(
      (await this.callView(
        'calculate_royalty',
        nativeToScVal(salePrice, { type: 'i128' }),
        nativeToScVal(royaltyBps, { type: 'u32' }),
      )) as bigint,
    );
  }

  async calculateRoyaltyRounded(
    salePrice: bigint,
    royaltyBps: number,
  ): Promise<bigint> {
    return BigInt(
      (await this.callView(
        'calculate_royalty_rounded',
        nativeToScVal(salePrice, { type: 'i128' }),
        nativeToScVal(royaltyBps, { type: 'u32' }),
      )) as bigint,
    );
  }

  async isPaused(): Promise<boolean> {
    return Boolean(await this.callView('is_paused'));
  }

  async pauseReason(): Promise<string> {
    return String((await this.callView('pause_reason')) ?? '');
  }

  async ownerOf(tokenId: number): Promise<string> {
    return String(
      await this.callView('owner_of', nativeToScVal(tokenId, { type: 'u32' })),
    );
  }

  async getClipId(tokenId: number): Promise<number> {
    return Number(
      await this.callView('get_clip_id', nativeToScVal(tokenId, { type: 'u32' })),
    );
  }

  async getCollectionBranding(): Promise<CollectionBranding> {
    const [name, symbol] = await Promise.all([this.name(), this.symbol()]);
    return { name, symbol, contractId: this.opts.contractId };
  }

  // ── Admin tx builders (unsigned XDR) ────────────────────────────────────

  async prepareSetName(admin: string, value: string) {
    return this.prepareAdminTx(admin, 'set_name', nativeToScVal(value, { type: 'string' }));
  }

  async prepareSetSymbol(admin: string, value: string) {
    return this.prepareAdminTx(admin, 'set_symbol', nativeToScVal(value, { type: 'string' }));
  }

  async prepareBlacklistClip(admin: string, clipId: number) {
    return this.prepareAdminTx(admin, 'blacklist_clip', nativeToScVal(clipId, { type: 'u32' }));
  }

  // ── Internals ───────────────────────────────────────────────────────────

  private async callView(method: string, ...args: xdr.ScVal[]): Promise<unknown> {
    const source = new Account('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF', '0');
    const tx = new TransactionBuilder(source, {
      fee: '100',
      networkPassphrase: this.opts.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }
    const result = (sim as any).result?.retval as xdr.ScVal | undefined;
    if (!result) return undefined;
    return scValToNative(result);
  }

  private async prepareAdminTx(admin: string, method: string, ...args: xdr.ScVal[]) {
    const account = await this.server.getAccount(admin);
    const tx = new TransactionBuilder(account, {
      fee: '100000',
      networkPassphrase: this.opts.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const prepared = await this.server.prepareTransaction(tx);
    return {
      xdr: prepared.toXDR(),
      networkPassphrase: this.opts.networkPassphrase,
      contractId: this.opts.contractId,
      method,
    };
  }
}

export function createClipCashNftBindings(opts: Partial<ClipCashNftBindingsOptions> = {}) {
  return new ClipCashNftBindings({
    contractId:
      opts.contractId ||
      process.env.SOROBAN_NFT_CONTRACT_ID ||
      'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEU4',
    rpcUrl: opts.rpcUrl || process.env.SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org',
    networkPassphrase:
      opts.networkPassphrase ||
      process.env.SOROBAN_NETWORK_PASSPHRASE ||
      'Test SDF Network ; September 2015',
  });
}
