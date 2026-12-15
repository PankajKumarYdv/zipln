import { spawnSync } from 'node:child_process';

describe('Pro seed script safeguards', () => {
  test('refuses production before attempting a database connection', () => {
    const result = spawnSync(process.execPath, ['scripts/seedProTestUser.js'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SEED_PRO_EMAIL: '',
        SEED_PRO_PASSWORD: '',
        MONGODB_URI: '',
      },
      timeout: 10_000,
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Refusing to run in production');
    expect(result.stdout + result.stderr).not.toMatch(/Password[: ]/i);
    expect(result.stderr).not.toContain('Failed:');
  });
});
