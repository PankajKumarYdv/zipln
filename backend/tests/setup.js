process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-value-with-at-least-32-characters';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGOMS_DOWNLOAD_DIR = `${process.cwd()}/.mongo-binaries`;
process.env.MONGOMS_VERSION = '7.0.14';
process.env.MONGOMS_DEBUG = 'false';
