export function validateRuntimeConfig(env = process.env) {
  if (env.NODE_ENV === 'test') return [];
  const errors = [];
  const jwtSecret = env.JWT_SECRET;
  if (typeof jwtSecret !== 'string' || jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters');
  } else if (/(?:change|example|secret)/i.test(jwtSecret)) {
    errors.push('JWT_SECRET must not contain placeholder text');
  }
  if (env.NODE_ENV === 'production' && !env.CLIENT_URL) {
    errors.push('CLIENT_URL is required in production');
  }
  return errors;
}
