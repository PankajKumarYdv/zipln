module.exports = {
  rootDir: '..',
  testEnvironment: 'node',
  testTimeout: 120000,
  setupFiles: ['<rootDir>/tests/setup.js'],
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  collectCoverageFrom: ['src/**/*.js', '!src/server.js'],
};
