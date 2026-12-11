import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB, getDatabaseStatus } from '../src/config/db.js';
import { validateEnv } from '../src/config/env.js';
import { errorHandler, notFoundHandler } from '../src/middleware/error.middleware.js';
import { AppError } from '../src/utils/appError.js';

// Always use a local test database URI.
// Never pick up the production MONGODB_URI (which may point to Atlas).
// Set TEST_MONGODB_URI env var to override in CI.
const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/kottravai_test';

async function startTestServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

async function stopTestServer(server) {
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('Environment validation', () => {
  it('rejects missing MONGODB_URI', () => {
    assert.throws(
      () => validateEnv({ NODE_ENV: 'test', PORT: '5000' }),
      /Missing required environment variable: MONGODB_URI/
    );
  });

  it('rejects invalid MONGODB_URI scheme', () => {
    assert.throws(
      () => validateEnv({ MONGODB_URI: 'http://localhost:27017/db' }),
      /Invalid MONGODB_URI format/
    );
  });

  it('rejects invalid PORT', () => {
    assert.throws(
      () => validateEnv({ MONGODB_URI: TEST_MONGODB_URI, PORT: '99999' }),
      /Invalid PORT/
    );
  });

  it('rejects invalid NODE_ENV', () => {
    assert.throws(
      () => validateEnv({ MONGODB_URI: TEST_MONGODB_URI, NODE_ENV: 'staging' }),
      /Invalid NODE_ENV/
    );
  });

  it('rejects unsafe or invalid ML service URLs', () => {
    assert.throws(
      () =>
        validateEnv({
          MONGODB_URI: TEST_MONGODB_URI,
          JWT_SECRET: 'test-secret-key-at-least-32-characters-long',
          ML_SERVICE_URL: 'https://user:pass@example.com/analyze',
        }),
      /Invalid ML_SERVICE_URL/
    );
  });

  it('parses valid environment configuration', () => {
    const parsed = validateEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      MONGODB_URI: TEST_MONGODB_URI,
      CORS_ORIGIN: 'http://localhost:3000, https://example.com',
      JWT_SECRET: 'test-secret-key-at-least-32-characters-long',
      ML_SERVICE_URL: 'http://localhost:8000/',
    });
    assert.equal(parsed.nodeEnv, 'test');
    assert.equal(parsed.port, 4000);
    assert.equal(parsed.mongodbUri, TEST_MONGODB_URI);
    assert.deepEqual(parsed.corsOrigin, ['http://localhost:3000', 'https://example.com']);
    assert.equal(parsed.mlServiceUrl, 'http://localhost:8000');
  });
});

describe('Express server, 404, and centralized error handling', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp();
    // Add a test route on a separate sub-app only for error middleware verification
    const testApp = express();
    testApp.use(express.json());
    testApp.get('/boom', () => {
      throw new AppError('Simulated operational failure', 422);
    });
    testApp.post('/echo', (req, res) => res.json(req.body));
    testApp.use(app);
    testApp.use(notFoundHandler);
    testApp.use(errorHandler);

    ({ server, baseUrl } = await startTestServer(testApp));
  });

  after(async () => {
    await stopTestServer(server);
  });

  it('returns 404 JSON for undefined routes', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent`);
    const body = await res.json();

    assert.equal(res.status, 404);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Route not found: GET /api/non-existent');
  });

  it('returns 400 JSON for malformed JSON payloads', async () => {
    const res = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"invalid": ',
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Invalid JSON payload in request body.');
  });

  it('forwards operational AppError through centralized error handler', async () => {
    const res = await fetch(`${baseUrl}/boom`);
    const body = await res.json();

    assert.equal(res.status, 422);
    assert.deepEqual(body, {
      success: false,
      message: 'Simulated operational failure',
    });
  });
});

describe('Database connection and GET /api/health', () => {
  let server;
  let baseUrl;

  before(async () => {
    await disconnectDB();
    const app = createApp();
    ({ server, baseUrl } = await startTestServer(app));
  });

  after(async () => {
    await disconnectDB();
    await stopTestServer(server);
  });

  it('does not falsely report connected when database is disconnected', async () => {
    assert.equal(getDatabaseStatus(), 'disconnected');

    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.deepEqual(body, {
      success: false,
      message: 'Kottravai Backend is running',
      database: 'disconnected',
    });
  });

  it('handles database connection failures cleanly', async () => {
    await assert.rejects(
      () =>
        connectDB('mongodb://127.0.0.1:27999/kottravai_unreachable', {
          serverSelectionTimeoutMS: 500,
        }),
      /MongoDB connection failed:/
    );

    assert.equal(getDatabaseStatus(), 'disconnected');

    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.database, 'disconnected');
  });

  it('connects to MongoDB and reports healthy status on GET /api/health', async () => {
    await connectDB(TEST_MONGODB_URI);
    assert.equal(getDatabaseStatus(), 'connected');

    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      success: true,
      message: 'Kottravai Backend is running',
      database: 'connected',
    });
  });

  it('GET /health (root alias) returns 200 when connected', async () => {
    const res = await fetch(`${baseUrl}/health`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      success: true,
      message: 'Kottravai Backend is running',
      database: 'connected',
    });
  });

  it('GET /health (root alias) returns 503 when disconnected', async () => {
    await disconnectDB();
    const res = await fetch(`${baseUrl}/health`);
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.database, 'disconnected');
  });

  it('reflects disconnection on GET /api/health after disconnectDB()', async () => {
    await disconnectDB();
    assert.equal(getDatabaseStatus(), 'disconnected');

    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.deepEqual(body, {
      success: false,
      message: 'Kottravai Backend is running',
      database: 'disconnected',
    });
  });
});
