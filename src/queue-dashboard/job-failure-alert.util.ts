/**
 * Helpers that make failed-job alerts safe to send (#1259 / #1260).
 *
 * Alerts leave the system (email, Slack), so nothing that could carry a secret
 * or an internal stack trace may be put into them. Everything is scrubbed here
 * before it is formatted.
 */

const REDACTED = '[REDACTED]';

/** Object keys whose values must never appear in an alert. */
const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|api[-_]?key|authorization|cookie|credential|private|seed|mnemonic|signature|signed|xdr|webhook|otp|totp|session/i;

/** Free-text patterns that look like credentials. */
const SENSITIVE_TEXT: ReadonlyArray<[RegExp, string]> = [
  // Slack incoming webhooks
  [/https:\/\/hooks\.slack\.com\/[^\s"'<>)]+/gi, '[REDACTED_WEBHOOK_URL]'],
  // Bearer / basic auth values
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]'],
  // Stellar secret seeds
  [/\bS[A-Z2-7]{55}\b/g, '[REDACTED_STELLAR_SECRET]'],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, '[REDACTED_JWT]'],
  // key=value style credentials inside messages
  [/\b(password|secret|token|api[_-]?key)\s*[=:]\s*[^\s,;&"']+/gi, '$1=[REDACTED]'],
  // URLs with embedded credentials
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@'],
];

const MAX_DEPTH = 4;
const MAX_KEYS = 25;
const MAX_STRING = 200;

/** Escape text for safe interpolation into HTML emails. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Remove credential-looking substrings from free text. */
export function scrubText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SENSITIVE_TEXT) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * A failure reason that is safe to show: first line only (no stack frames),
 * credentials scrubbed, length bounded.
 */
export function safeFailureReason(reason: string | undefined | null, max = 300): string {
  if (!reason) return 'Unknown error';
  const firstLine =
    reason
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !/^at\s/.test(l)) ?? 'Unknown error';
  const scrubbed = scrubText(firstLine);
  return scrubbed.length > max ? `${scrubbed.slice(0, max)}…` : scrubbed;
}

/**
 * Deep-copy `value` with sensitive keys redacted, strings scrubbed and
 * containers bounded. Never throws (cycles and exotic values are handled).
 */
export function redactSensitive(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const scrubbed = scrubText(value);
    return scrubbed.length > MAX_STRING ? `${scrubbed.slice(0, MAX_STRING)}…` : scrubbed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object') return `[${typeof value}]`;
  if (seen.has(value as object)) return '[Circular]';
  if (depth >= MAX_DEPTH) return '[Truncated]';
  seen.add(value as object);

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_KEYS).map((v) => redactSensitive(v, depth + 1, seen));
    if (value.length > MAX_KEYS) items.push(`[+${value.length - MAX_KEYS} more]`);
    return items;
  }

  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>);
  for (const [key, v] of entries.slice(0, MAX_KEYS)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactSensitive(v, depth + 1, seen);
  }
  if (entries.length > MAX_KEYS) out['…'] = `+${entries.length - MAX_KEYS} more keys`;
  return out;
}

/** Redacted, JSON-stringified job data bounded to `maxLength` characters. */
export function summarizeJobData(data: unknown, maxLength = 500): string {
  try {
    const json = JSON.stringify(redactSensitive(data) ?? {});
    return json.length > maxLength ? `${json.slice(0, maxLength)}…` : json;
  } catch {
    return '[unserializable]';
  }
}
