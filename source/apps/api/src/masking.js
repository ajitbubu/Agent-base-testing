const DEFAULT_KEYS = [
  /authorization/i, /proxy-authorization/i, /cookie/i, /set-cookie/i, /password/i, /passwd/i,
  /secret/i, /token/i, /api[-_]?key/i, /client[-_]?secret/i, /private[-_]?key/i,
  /certificate/i, /connection[-_]?string/i, /database[-_]?url/i, /credential/i
];

const VALUE_PATTERNS = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]"],
  [/\bBasic\s+[A-Za-z0-9+/=]+/gi, "Basic [REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]"],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, "[REDACTED_CERTIFICATE]"],
  [/(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"']+/gi, "[REDACTED_CONNECTION_STRING]"],
  [/(api[_-]?key|password|client[_-]?secret|access[_-]?token)\s*[=:]\s*[^\s,;&]+/gi, "$1=[REDACTED]"]
];

export class MaskingEngine {
  constructor({ sensitiveKeys = [], patterns = [] } = {}) {
    this.sensitiveKeys = [...DEFAULT_KEYS, ...sensitiveKeys.map((key) => key instanceof RegExp ? key : new RegExp(String(key), "i"))];
    this.patterns = [...VALUE_PATTERNS, ...patterns];
    this.metrics = { masked: 0, failures: 0 };
  }

  isSensitiveKey(key) { return this.sensitiveKeys.some((pattern) => pattern.test(String(key))); }

  maskString(value) {
    let output = String(value);
    for (const [pattern, replacement] of this.patterns) {
      const next = output.replace(pattern, replacement);
      if (next !== output) this.metrics.masked += 1;
      output = next;
    }
    return output;
  }

  mask(value, seen = new WeakSet()) {
    try {
      if (typeof value === "string") return this.maskString(value);
      if (value === null || typeof value !== "object") return value;
      if (seen.has(value)) return "[CIRCULAR]";
      seen.add(value);
      if (Array.isArray(value)) return value.map((item) => this.mask(item, seen));
      const output = {};
      for (const [key, item] of Object.entries(value)) output[key] = this.isSensitiveKey(key) ? "[REDACTED]" : this.mask(item, seen);
      return output;
    } catch {
      this.metrics.failures += 1;
      return "[MASKING_FAILED_CLOSED]";
    }
  }

  forLog(value) { return this.mask(value); }
  forTrace(value) { return this.mask(value); }
  forArtifact(value) { return this.mask(value); }
  forAi(value, { prohibitedFields = [] } = {}) {
    const masked = this.mask(value);
    if (!masked || typeof masked !== "object" || Array.isArray(masked)) return masked;
    const copy = { ...masked };
    for (const field of prohibitedFields) delete copy[field];
    return copy;
  }
}

export const maskingEngine = new MaskingEngine();

export function containsPlaintextSecret(value, candidates = []) {
  const serialized = JSON.stringify(value);
  return candidates.filter(Boolean).some((candidate) => serialized.includes(String(candidate)));
}
