import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';

type CheckStatus = 'PASS' | 'FAIL';

export interface DeploymentReport {
  success: boolean;
  timestamp: string;
  contractId: string;
  rpcUrl: string;
  checks: {
    version: {
      expected: string;
      actual: string;
      status: CheckStatus;
      error?: string;
    };
    name: {
      expected: string;
      actual: string;
      status: CheckStatus;
      error?: string;
    };
    symbol: {
      expected: string;
      actual: string;
      status: CheckStatus;
      error?: string;
    };
    testQuery: {
      query: string;
      result: string;
      status: CheckStatus;
      error?: string;
    };
  };
}

function getRpcUrl(): string {
  if (process.env.SOROBAN_RPC_URL) return process.env.SOROBAN_RPC_URL;

  switch (process.env.STELLAR_NETWORK?.toLowerCase()) {
    case 'testnet':
      return 'https://soroban-testnet.stellar.org';
    case 'public':
    case 'mainnet':
      return 'https://mainnet.sorobanrpc.com';
    default:
      throw new Error(
        'Set SOROBAN_RPC_URL or STELLAR_NETWORK (testnet or public) before verifying deployment',
      );
  }
}

function networkPassphrase(): string {
  switch (process.env.STELLAR_NETWORK?.toLowerCase()) {
    case 'testnet':
      return Networks.TESTNET;
    case 'public':
    case 'mainnet':
      return Networks.PUBLIC;
    default:
      throw new Error(
        'Set STELLAR_NETWORK to testnet or public before verifying deployment',
      );
  }
}

async function queryContract(
  server: rpc.Server,
  contractId: string,
  passphrase: string,
  method: string,
): Promise<unknown> {
  const source = new Account(
    'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    '0',
  );
  const transaction = new TransactionBuilder(source, {
    fee: '10000',
    networkPassphrase: passphrase,
  })
    .addOperation(new Contract(contractId).call(method))
    .setTimeout(30)
    .build();

  const simulation = await server.simulateTransaction(transaction);
  if ('error' in simulation) {
    throw new Error(simulation.error);
  }
  if (!simulation.result) {
    throw new Error(`RPC simulation returned no value for ${method}()`);
  }

  return scValToNative(simulation.result.retval);
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint' || typeof value === 'number') {
    return String(value);
  }
  return JSON.stringify(value);
}

export async function verifyDeployment(
  contractId = process.env.SOROBAN_NFT_CONTRACT_ID,
): Promise<DeploymentReport> {
  if (!contractId) {
    throw new Error(
      'SOROBAN_NFT_CONTRACT_ID is required for deployment verification',
    );
  }

  const rpcUrl = getRpcUrl();
  const passphrase = networkPassphrase();
  const server = new rpc.Server(rpcUrl);
  const expectedVersion = process.env.SOROBAN_EXPECTED_VERSION ?? '1.0.0';
  const expectedName = process.env.SOROBAN_EXPECTED_NAME ?? 'ClipCash NFT';
  const expectedSymbol = process.env.SOROBAN_EXPECTED_SYMBOL ?? 'CLIP';

  const versionCheck: DeploymentReport['checks']['version'] = {
    expected: expectedVersion,
    actual: '<unavailable>',
    status: 'FAIL',
  };
  const nameCheck: DeploymentReport['checks']['name'] = {
    expected: expectedName,
    actual: '<unavailable>',
    status: 'FAIL',
  };
  const symbolCheck: DeploymentReport['checks']['symbol'] = {
    expected: expectedSymbol,
    actual: '<unavailable>',
    status: 'FAIL',
  };
  const queryCheck: DeploymentReport['checks']['testQuery'] = {
    query: 'get_default_royalty_bps()',
    result: '<unavailable>',
    status: 'FAIL',
  };

  try {
    const actual = await queryContract(
      server,
      contractId,
      passphrase,
      'version',
    );
    versionCheck.actual = formatValue(actual);
    versionCheck.status = actual === expectedVersion ? 'PASS' : 'FAIL';
    if (versionCheck.status === 'FAIL') {
      versionCheck.error = `Expected contract version ${expectedVersion}, got ${versionCheck.actual}`;
    }
  } catch (error) {
    versionCheck.error = error instanceof Error ? error.message : String(error);
  }

  try {
    const actual = await queryContract(server, contractId, passphrase, 'name');
    nameCheck.actual = formatValue(actual);
    nameCheck.status = actual === expectedName ? 'PASS' : 'FAIL';
  } catch (error) {
    nameCheck.error = error instanceof Error ? error.message : String(error);
  }

  try {
    const actual = await queryContract(
      server,
      contractId,
      passphrase,
      'symbol',
    );
    symbolCheck.actual = formatValue(actual);
    symbolCheck.status = actual === expectedSymbol ? 'PASS' : 'FAIL';
  } catch (error) {
    symbolCheck.error = error instanceof Error ? error.message : String(error);
  }

  try {
    const actual = await queryContract(
      server,
      contractId,
      passphrase,
      'get_default_royalty_bps',
    );
    const bps = typeof actual === 'bigint' ? Number(actual) : actual;
    queryCheck.result = `${formatValue(actual)} BPS`;
    queryCheck.status =
      typeof bps === 'number' &&
      Number.isInteger(bps) &&
      bps >= 0 &&
      bps <= 10000
        ? 'PASS'
        : 'FAIL';
    if (queryCheck.status === 'FAIL') {
      queryCheck.error =
        'Expected an integer royalty value between 0 and 10000 BPS';
    }
  } catch (error) {
    queryCheck.error = error instanceof Error ? error.message : String(error);
  }

  const checks = {
    version: versionCheck,
    name: nameCheck,
    symbol: symbolCheck,
    testQuery: queryCheck,
  };
  const report: DeploymentReport = {
    success: Object.values(checks).every((check) => check.status === 'PASS'),
    timestamp: new Date().toISOString(),
    contractId,
    rpcUrl,
    checks,
  };

  console.log('--- SOROBAN DEPLOYMENT VERIFICATION REPORT ---');
  console.log(`Contract ID: ${report.contractId}`);
  console.log(`RPC URL: ${report.rpcUrl}`);
  console.log(`Status: ${report.success ? 'SUCCESS' : 'FAILED'}`);
  console.log(`version(): ${versionCheck.actual} [${versionCheck.status}]`);
  if (versionCheck.error) console.error(`  ${versionCheck.error}`);
  console.log(`name(): ${nameCheck.actual} [${nameCheck.status}]`);
  if (nameCheck.error) console.error(`  ${nameCheck.error}`);
  console.log(`symbol(): ${symbolCheck.actual} [${symbolCheck.status}]`);
  if (symbolCheck.error) console.error(`  ${symbolCheck.error}`);
  console.log(
    `${queryCheck.query}: ${queryCheck.result} [${queryCheck.status}]`,
  );
  if (queryCheck.error) console.error(`  ${queryCheck.error}`);
  console.log('----------------------------------------------');

  return report;
}

if (require.main === module) {
  verifyDeployment()
    .then((report) => {
      if (!report.success) process.exitCode = 1;
    })
    .catch((error) => {
      console.error(
        'Deployment verification could not run:',
        error instanceof Error ? error.message : error,
      );
      process.exitCode = 1;
    });
}
