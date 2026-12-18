import {
  escapeHtml,
  redactSensitive,
  safeFailureReason,
  scrubText,
  summarizeJobData,
} from './job-failure-alert.util';

describe('job-failure-alert.util', () => {
  describe('escapeHtml', () => {
    it('escapes HTML metacharacters', () => {
      expect(escapeHtml(`<script>alert("x")&'</script>`)).toBe(
        '&lt;script&gt;alert(&quot;x&quot;)&amp;&#39;&lt;/script&gt;',
      );
    });

    it('handles null/undefined/numbers', () => {
      expect(escapeHtml(undefined)).toBe('');
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(42)).toBe('42');
    });
  });

  describe('scrubText', () => {
    it('removes Slack webhook URLs, bearer tokens, stellar seeds and JWTs', () => {
      const seed = 'S' + 'A'.repeat(55);
      const text = [
        'post to https://hooks.slack.com/services/T000/B000/XXXXXXXX failed',
        'Authorization: Bearer abcdef1234567890',
        `key ${seed}`,
        'jwt eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl',
        'password=hunter2 and api_key: abc123',
        'db at postgres://user:pass@host/db',
      ].join(' | ');
      const out = scrubText(text);
      expect(out).not.toContain('hooks.slack.com');
      expect(out).not.toContain('abcdef1234567890');
      expect(out).not.toContain(seed);
      expect(out).not.toContain('eyJhbGciOi');
      expect(out).not.toContain('hunter2');
      expect(out).not.toContain('abc123');
      expect(out).not.toContain('user:pass');
    });
  });

  describe('safeFailureReason', () => {
    it('keeps only the first line and drops stack frames', () => {
      const reason = 'Error: boom\n    at Foo.bar (/app/src/x.ts:1:1)\n    at baz';
      expect(safeFailureReason(reason)).toBe('Error: boom');
    });

    it('skips leading stack lines', () => {
      expect(safeFailureReason('   at foo (x.ts:1)\nReal message')).toBe('Real message');
    });

    it('defaults and truncates', () => {
      expect(safeFailureReason(undefined)).toBe('Unknown error');
      expect(safeFailureReason('')).toBe('Unknown error');
      const long = 'x'.repeat(1000);
      expect(safeFailureReason(long, 50).length).toBe(51);
    });

    it('scrubs credentials in the reason', () => {
      expect(safeFailureReason('request failed: token=abc.def')).toContain('token=[REDACTED]');
    });
  });

  describe('redactSensitive', () => {
    it('redacts sensitive keys at any depth and keeps benign data', () => {
      const out = redactSensitive({
        userId: 7,
        clipId: 3,
        password: 'p',
        nested: { accessToken: 't', apiKey: 'k', ok: 'yes', stellarXdr: 'AAAA' },
        list: [{ secret: 's', name: 'n' }],
      }) as any;
      expect(out.userId).toBe(7);
      expect(out.password).toBe('[REDACTED]');
      expect(out.nested.accessToken).toBe('[REDACTED]');
      expect(out.nested.apiKey).toBe('[REDACTED]');
      expect(out.nested.stellarXdr).toBe('[REDACTED]');
      expect(out.nested.ok).toBe('yes');
      expect(out.list[0].secret).toBe('[REDACTED]');
      expect(out.list[0].name).toBe('n');
    });

    it('survives circular structures and bounds depth/size', () => {
      const a: any = { name: 'a' };
      a.self = a;
      expect((redactSensitive(a) as any).self).toBe('[Circular]');

      const big: Record<string, number> = {};
      for (let i = 0; i < 100; i++) big[`k${i}`] = i;
      expect(Object.keys(redactSensitive(big) as object).length).toBeLessThanOrEqual(26);

      const deep = { a: { b: { c: { d: { e: 1 } } } } };
      expect(JSON.stringify(redactSensitive(deep))).toContain('[Truncated]');
    });

    it('does not mutate its input', () => {
      const input = { password: 'x', a: 1 };
      redactSensitive(input);
      expect(input.password).toBe('x');
    });
  });

  describe('summarizeJobData', () => {
    it('returns redacted JSON bounded to the max length', () => {
      const out = summarizeJobData({ userId: 1, token: 'secret', note: 'x'.repeat(2000) }, 100);
      expect(out).not.toContain('secret');
      expect(out.length).toBeLessThanOrEqual(101);
    });

    it('handles undefined data and unserializable values', () => {
      expect(summarizeJobData(undefined)).toBe('{}');
      expect(summarizeJobData({ n: BigInt(5) })).toContain('"5"');
    });
  });
});
