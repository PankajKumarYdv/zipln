export function validateRuntimeConfig(env = process.env) {
  if (env.NODE_ENV === 'test') return [];
  const errors = [];
  if (typeof env.JWT_SECRET !== 'string' || env.JWT_SECRET.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters');
  }
  if (env.NODE_ENV === 'production' && !env.CLIENT_URL) {
    errors.push('CLIENT_URL is required in production');
  }
  return errors;
}
