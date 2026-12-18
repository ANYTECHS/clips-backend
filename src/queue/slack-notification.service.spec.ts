import { EventEmitter } from 'events';

const requestMock = jest.fn();
jest.mock('https', () => ({ request: (...args: unknown[]) => requestMock(...args) }));

import { SlackNotificationService } from './slack-notification.service';

/** Build a fake https.request that answers with `status` (or errors/times out). */
function fakeRequest(opts: { status?: number; error?: Error; timeout?: boolean } = {}) {
  const req: any = new EventEmitter();
  req.write = jest.fn();
  req.destroy = jest.fn((err?: Error) => {
    if (err) setImmediate(() => req.emit('error', err));
  });
  req.end = jest.fn(() => {
    setImmediate(() => {
      if (opts.error) return req.emit('error', opts.error);
      if (opts.timeout) return req.emit('timeout');
      const res: any = new EventEmitter();
      res.statusCode = opts.status ?? 200;
      requestMock.mock.calls[requestMock.mock.calls.length - 1][1](res);
      res.emit('data', Buffer.from('ok'));
      res.emit('end');
    });
  });
  return req;
}

describe('SlackNotificationService (#1260)', () => {
  const OLD_ENV = process.env;
  let service: SlackNotificationService;

  beforeEach(() => {
    process.env = { ...OLD_ENV };
    delete process.env.SLACK_WEBHOOK_URL;
    delete process.env.SLACK_CHANNEL;
    delete process.env.SLACK_DEFAULT_CHANNEL;
    delete process.env.SLACK_WEBHOOK_ALLOWED_HOSTS;
    requestMock.mockReset();
    service = new SlackNotificationService();
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('is a no-op returning false when no webhook is configured', async () => {
    expect(service.isConfigured()).toBe(false);
    await expect(service.notify('hello')).resolves.toBe(false);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('posts JSON to the configured hooks.slack.com webhook and returns true', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T0/B0/XYZ';
    process.env.SLACK_CHANNEL = '#alerts';
    requestMock.mockImplementation(() => fakeRequest({ status: 200 }));

    await expect(service.notify('job failed')).resolves.toBe(true);

    const [options] = requestMock.mock.calls[0];
    expect(options.hostname).toBe('hooks.slack.com');
    expect(options.path).toBe('/services/T0/B0/XYZ');
    expect(options.method).toBe('POST');
    expect(options.timeout).toBeGreaterThan(0);
    const req = requestMock.mock.results[0].value;
    expect(JSON.parse(req.write.mock.calls[0][0])).toEqual({ text: 'job failed', channel: '#alerts' });
  });

  it('scrubs credential-looking text from the message before sending', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T0/B0/XYZ';
    requestMock.mockImplementation(() => fakeRequest());
    await service.notify('failed: password=hunter2');
    const req = requestMock.mock.results[0].value;
    expect(req.write.mock.calls[0][0]).not.toContain('hunter2');
  });

  it.each([
    ['not a url', 'not-a-url'],
    ['http scheme', 'http://hooks.slack.com/services/T0/B0/XYZ'],
    ['unlisted host', 'https://evil.example.com/services/T0/B0/XYZ'],
  ])('skips (never sends) for an invalid webhook: %s', async (_label, url) => {
    process.env.SLACK_WEBHOOK_URL = url;
    await expect(service.notify('x')).resolves.toBe(false);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('allows extra hosts from SLACK_WEBHOOK_ALLOWED_HOSTS', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://slack-proxy.internal.example/hook';
    process.env.SLACK_WEBHOOK_ALLOWED_HOSTS = 'slack-proxy.internal.example';
    requestMock.mockImplementation(() => fakeRequest());
    await expect(service.notify('x')).resolves.toBe(true);
  });

  it('rejects on a non-2xx response without leaking the webhook URL', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T0/B0/SECRETPART';
    requestMock.mockImplementation(() => fakeRequest({ status: 404 }));
    const err = await service.notify('x').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('HTTP 404');
    expect(err.message).not.toContain('SECRETPART');
  });

  it('rejects on network errors with a URL-free message', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T0/B0/SECRETPART';
    const netErr: NodeJS.ErrnoException = Object.assign(
      new Error('getaddrinfo ENOTFOUND hooks.slack.com'),
      { code: 'ENOTFOUND' },
    );
    requestMock.mockImplementation(() => fakeRequest({ error: netErr }));
    const err = await service.notify('x').catch((e) => e);
    expect(err.message).toBe('Failed to send Slack notification: ENOTFOUND');
    expect(err.message).not.toContain('SECRETPART');
  });

  it('times out instead of hanging', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T0/B0/XYZ';
    requestMock.mockImplementation(() => fakeRequest({ timeout: true }));
    await expect(service.notify('x')).rejects.toThrow(/timed out/);
  });
});
