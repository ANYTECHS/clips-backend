import { HttpException, HttpStatus } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController — worker shutdown reflection (Issue #975)', () => {
  let controller: HealthController;
  let mockRedisMemoryService: any;
  let mockRedisService: any;
  let mockRedisHealthService: any;
  let mockQueueHealthService: any;
  let mockSorobanHealthService: any;
  let mockGracefulShutdown: any;

  beforeEach(() => {
    mockRedisMemoryService = { getStats: jest.fn() };
    mockRedisService = {};
    mockRedisHealthService = {
      check: jest.fn().mockResolvedValue({
        status: 'healthy',
        service: 'redis',
        connected: true,
        latencyMs: 5,
      }),
    };
    mockQueueHealthService = {
      getQueueHealth: jest.fn().mockResolvedValue({
        status: 'healthy',
        queues: [],
        totalJobsAcrossQueues: 0,
        systemWideFailureRate: 0,
        timestamp: new Date().toISOString(),
      }),
    };
    mockSorobanHealthService = { check: jest.fn() };
    mockGracefulShutdown = {
      isShuttingDown: jest.fn().mockReturnValue(false),
      getRegisteredWorkerCount: jest.fn().mockReturnValue(5),
    };

    controller = new HealthController(
      mockRedisMemoryService,
      mockRedisService,
      mockRedisHealthService,
      mockQueueHealthService,
      mockSorobanHealthService,
      mockGracefulShutdown,
    );
  });

  it('returns healthy status when not shutting down', async () => {
    const result = await controller.getHealth();
    expect(result.status).toBe('healthy');
    expect(result.workers.shuttingDown).toBe(false);
    expect(result.workers.registered).toBe(5);
  });

  it('returns draining status when workers are shutting down (SIGTERM)', async () => {
    mockGracefulShutdown.isShuttingDown.mockReturnValue(true);

    const result = await controller.getHealth();
    expect(result.status).toBe('draining');
    expect(result.workers.shuttingDown).toBe(true);
    expect(result.workers.registered).toBe(5);
  });

  it('reflects degraded queue health when workers are shutting down', async () => {
    mockGracefulShutdown.isShuttingDown.mockReturnValue(true);

    const result = await controller.checkQueueHealth();
    expect(result.status).toBe('degraded');
  });

  it('returns the configured Soroban contract health when healthy', async () => {
    const result = {
      status: 'healthy',
      network: 'testnet',
      contractId: 'contract-id',
      version: '1.0.0',
      collectionName: 'ClipCash NFTs',
      rpcReachable: true,
    };
    mockSorobanHealthService.check.mockResolvedValue(result);

    await expect(controller.checkSoroban()).resolves.toEqual(result);
  });

  it('returns HTTP 503 with the health result when the Soroban contract is unhealthy', async () => {
    const result = {
      status: 'unhealthy',
      network: 'testnet',
      contractId: '',
      version: null,
      collectionName: null,
      rpcReachable: false,
      error: 'SOROBAN_NFT_CONTRACT_ID is not configured',
    };
    mockSorobanHealthService.check.mockResolvedValue(result);

    const error = await controller
      .checkSoroban()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((error as HttpException).getResponse()).toEqual(result);
  });

  it('returns unhealthy main health status when Redis is unavailable', async () => {
    mockRedisHealthService.check.mockResolvedValue({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'ECONNREFUSED',
    });

    const result = await controller.getHealth();
    expect(result.status).toBe('unhealthy');
    expect(result.redis).toEqual({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'ECONNREFUSED',
    });
  });

  it('returns healthy Redis status on GET /health/redis', async () => {
    const result = await controller.checkRedis();
    expect(result).toEqual({
      status: 'healthy',
      service: 'redis',
      connected: true,
      latencyMs: 5,
    });
  });

  it('returns HTTP 503 on GET /health/redis when Redis is unhealthy', async () => {
    mockRedisHealthService.check.mockResolvedValue({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'Redis ping failed',
    });

    const error = await controller
      .checkRedis()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((error as HttpException).getResponse()).toEqual({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'Redis ping failed',
    });
  });
});
