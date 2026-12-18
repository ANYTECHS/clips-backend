import { CircuitBreakerService } from '../common/circuit-breaker/circuit-breaker.service';
import { StellarService } from '../stellar/stellar.service';
import {
  mockRpcServer,
  mockStellarSdk,
} from '../../test/mocks/stellar-sdk.mock';
import { SorobanHealthService } from './soroban-health.service';

jest.mock('@stellar/stellar-sdk', () =>
  jest.requireActual<typeof import('../../test/mocks/stellar-sdk.mock')>(
    '../../test/mocks/stellar-sdk.mock',
  ),
);

describe('SorobanHealthService', () => {
  const contractId = `C${'A'.repeat(55)}`;
  const originalContractId = process.env.SOROBAN_NFT_CONTRACT_ID;
  const stellarService = {
    network: 'testnet',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    networkPassphrase: 'Test SDF Network ; September 2015',
  } as StellarService;

  let service: SorobanHealthService;
  let circuitBreakerService: CircuitBreakerService;

  beforeEach(() => {
    process.env.SOROBAN_NFT_CONTRACT_ID = contractId;
    mockRpcServer.simulateTransaction.mockReset().mockResolvedValue({
      results: [{ xdr: 'version-xdr' }],
    });
    mockStellarSdk.Contract.mockClear();
    mockStellarSdk.TransactionBuilder.mockClear();
    mockStellarSdk.xdr.ScVal.fromXDR.mockImplementation(
      (xdr: string) => xdr as never,
    );
    mockStellarSdk.scValToNative.mockImplementation((value: unknown) =>
      value === 'version-xdr' ? '1.2.3' : 'ClipCash NFTs',
    );

    circuitBreakerService = new CircuitBreakerService();
    service = new SorobanHealthService(stellarService, circuitBreakerService);
  });

  afterEach(() => {
    if (originalContractId === undefined) {
      delete process.env.SOROBAN_NFT_CONTRACT_ID;
    } else {
      process.env.SOROBAN_NFT_CONTRACT_ID = originalContractId;
    }
    circuitBreakerService.reset('soroban-health');
  });

  it('queries version and collection name on the configured network and contract', async () => {
    mockRpcServer.simulateTransaction
      .mockResolvedValueOnce({ results: [{ xdr: 'version-xdr' }] })
      .mockResolvedValueOnce({ results: [{ xdr: 'name-xdr' }] });
    mockStellarSdk.scValToNative.mockImplementation((value: unknown) =>
      value === 'version-xdr' ? '1.2.3' : 'ClipCash NFTs',
    );

    const result = await service.check();

    expect(result).toEqual({
      status: 'healthy',
      network: 'testnet',
      contractId,
      version: '1.2.3',
      collectionName: 'ClipCash NFTs',
      rpcReachable: true,
    });
    expect(mockStellarSdk.Contract).toHaveBeenCalledTimes(2);
    expect(mockStellarSdk.Contract).toHaveBeenNthCalledWith(1, contractId);
    expect(mockStellarSdk.Contract).toHaveBeenNthCalledWith(2, contractId);
    expect(mockStellarSdk.TransactionBuilder).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        networkPassphrase: stellarService.networkPassphrase,
      }),
    );
    expect(mockRpcServer.simulateTransaction).toHaveBeenCalledTimes(2);
  });

  it('returns unhealthy without making RPC calls for an invalid contract address', async () => {
    process.env.SOROBAN_NFT_CONTRACT_ID = 'not-a-contract';

    const result = await service.check();

    expect(result.status).toBe('unhealthy');
    expect(result.network).toBe('testnet');
    expect(result.rpcReachable).toBe(false);
    expect(result.error).toMatch(/valid Soroban contract address/);
    expect(mockRpcServer.simulateTransaction).not.toHaveBeenCalled();
  });

  it('returns unhealthy when no contract address is configured', async () => {
    delete process.env.SOROBAN_NFT_CONTRACT_ID;

    const result = await service.check();

    expect(result.status).toBe('unhealthy');
    expect(result.contractId).toBe('');
    expect(result.error).toBe('SOROBAN_NFT_CONTRACT_ID is not configured');
    expect(mockRpcServer.simulateTransaction).not.toHaveBeenCalled();
  });

  it('returns unhealthy when the contract cannot answer its views', async () => {
    mockRpcServer.simulateTransaction.mockResolvedValueOnce({
      error: 'contract not found',
    });

    const result = await service.check();

    expect(result.status).toBe('unhealthy');
    expect(result.contractId).toBe(contractId);
    expect(result.version).toBeNull();
    expect(result.collectionName).toBeNull();
    expect(result.rpcReachable).toBe(false);
    expect(result.error).toContain('contract not found');
  });

  it('rejects non-string contract view results', async () => {
    mockStellarSdk.scValToNative.mockReturnValueOnce(7);

    const result = await service.check();

    expect(result.status).toBe('unhealthy');
    expect(result.error).toContain('returned an invalid string value');
  });
});
