export function parseTrustProxyHops(value = '1') {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function validateRuntimeConfig(env = process.env) {
  if (env.NODE_ENV === 'test') return [];
  const errors = [];
  const jwtSecret = env.JWT_SECRET;
  if (typeof jwtSecret !== 'string' || jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters');
  } else if (/(?:change|example|secret)/i.test(jwtSecret)) {
    errors.push('JWT_SECRET must not contain placeholder text');
  }
  if (parseTrustProxyHops(env.TRUST_PROXY_HOPS ?? '1') === null) {
    errors.push('TRUST_PROXY_HOPS must be a non-negative integer');
  }
  if (env.NODE_ENV === 'production' && !env.CLIENT_URL) {
    errors.push('CLIENT_URL is required in production');
  }
  if (env.NODE_ENV === 'production' && !env.PUBLIC_SHORT_URL_BASE) {
    errors.push('PUBLIC_SHORT_URL_BASE is required in production');
  }
  return errors;
}
