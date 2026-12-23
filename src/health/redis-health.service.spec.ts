import { RedisHealthService } from './redis-health.service';

describe('RedisHealthService (Issue #1261)', () => {
  let service: RedisHealthService;
  let mockRedisService: { ping: jest.Mock };

  beforeEach(() => {
    mockRedisService = {
      ping: jest.fn(),
    };
    service = new RedisHealthService(mockRedisService as any);
  });

  it('returns healthy status with latencyMs when Redis ping succeeds', async () => {
    mockRedisService.ping.mockResolvedValue(true);

    const result = await service.check();

    expect(mockRedisService.ping).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('healthy');
    expect(result.service).toBe('redis');
    expect(result.connected).toBe(true);
    expect(typeof result.latencyMs).toBe('number');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('returns unhealthy status when Redis ping returns false', async () => {
    mockRedisService.ping.mockResolvedValue(false);

    const result = await service.check();

    expect(result).toEqual({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'Redis ping failed',
    });
  });

  it('handles Redis connection errors gracefully', async () => {
    mockRedisService.ping.mockRejectedValue(new Error('ECONNREFUSED'));

    const result = await service.check();

    expect(result).toEqual({
      status: 'unhealthy',
      service: 'redis',
      connected: false,
      latencyMs: null,
      message: 'ECONNREFUSED',
    });
  });
});
