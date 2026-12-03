import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { authenticate, authorizeRoles } from '../src/middleware/auth.middleware.js';
import { errorHandler, notFoundHandler } from '../src/middleware/error.middleware.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_auth_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Artisan@2026!';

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

describe('Authentication and Role-Based Access Control', () => {
  let server;
  let baseUrl;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);

    const app = createApp({
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
      loginRateLimitMax: 50,
    });

    // Mount a protected test route to verify authorizeRoles middleware end-to-end
    const rbacTestApp = express();
    rbacTestApp.set('jwtSecret', TEST_JWT_SECRET);
    rbacTestApp.get(
      '/api/test-rbac/cluster-ops',
      authenticate,
      authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
      (req, res) => {
        res.status(200).json({
          success: true,
          role: req.user.role,
        });
      }
    );
    rbacTestApp.use(app);
    rbacTestApp.use(notFoundHandler);
    rbacTestApp.use(errorHandler);

    ({ server, baseUrl } = await startTestServer(rbacTestApp));
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  after(async () => {
    await User.deleteMany({});
    await disconnectDB();
    await stopTestServer(server);
  });

  it('registers a user successfully with default ARTISAN role and hashed password', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Meenakshi Devi',
        email: 'meenakshi@kaira.org',
        password: VALID_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.user.name, 'Meenakshi Devi');
    assert.equal(body.data.user.email, 'meenakshi@kaira.org');
    assert.equal(body.data.user.role, 'ARTISAN');
    assert.equal(body.data.user.isActive, true);
    assert.equal(body.data.user.password, undefined);
    assert.ok(body.data.token);

    const saved = await User.findOne({ email: 'meenakshi@kaira.org' }).select('+password');
    assert.ok(saved);
    assert.notEqual(saved.password, VALID_PASSWORD);
    assert.ok(saved.password.startsWith('$2'));
  });

  it('rejects duplicate email registration with 409', async () => {
    await User.create({
      name: 'Existing User',
      email: 'dup@kaira.org',
      password: VALID_PASSWORD,
    });

    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Another User',
        email: 'DUP@kaira.org',
        password: VALID_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 409);
    assert.equal(body.success, false);
    assert.match(body.message, /already exists/i);
  });

  it('rejects invalid email format with 400', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Invalid Email',
        email: 'not-an-email',
        password: VALID_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.match(body.message, /valid email/i);
  });

  it('rejects weak password with 400', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Weak Pass',
        email: 'weak@kaira.org',
        password: '123',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.match(body.message, /Password must be/i);
  });

  it('blocks unauthorized SUPER_ADMIN self-registration with 403', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Attacker',
        email: 'attacker@kaira.org',
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.match(body.message, /SUPER_ADMIN/i);
  });

  it('allows an authenticated SUPER_ADMIN to register a privileged role', async () => {
    const admin = await User.create({
      name: 'Root Admin',
      email: 'admin@kaira.org',
      password: VALID_PASSWORD,
      role: 'SUPER_ADMIN',
    });
    const adminToken = jwt.sign(
      { sub: admin._id.toString(), role: admin.role },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );

    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Cluster Lead',
        email: 'lead@kaira.org',
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.data.user.role, 'CLUSTER_MANAGER');
  });

  it('logs in successfully and returns JWT containing user ID and role without password', async () => {
    const user = await User.create({
      name: 'Ravi Kumar',
      email: 'ravi@kaira.org',
      password: VALID_PASSWORD,
      role: 'QUALITY_INSPECTOR',
    });

    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'ravi@kaira.org',
        password: VALID_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.user.password, undefined);
    assert.equal(body.data.user.role, 'QUALITY_INSPECTOR');

    const decoded = jwt.verify(body.data.token, TEST_JWT_SECRET);
    assert.equal(decoded.sub, user._id.toString());
    assert.equal(decoded.role, 'QUALITY_INSPECTOR');
  });

  it('rejects login with incorrect password with 401', async () => {
    await User.create({
      name: 'Ravi Kumar',
      email: 'ravi@kaira.org',
      password: VALID_PASSWORD,
    });

    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'ravi@kaira.org',
        password: 'WrongPassword@1',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Invalid email or password.');
  });

  it('rejects inactive user on login and on authenticated endpoints', async () => {
    const inactiveUser = await User.create({
      name: 'Inactive Artisan',
      email: 'inactive@kaira.org',
      password: VALID_PASSWORD,
      isActive: false,
    });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'inactive@kaira.org',
        password: VALID_PASSWORD,
      }),
    });
    const loginBody = await loginRes.json();
    assert.equal(loginRes.status, 403);
    assert.match(loginBody.message, /inactive/i);

    const token = jwt.sign(
      { sub: inactiveUser._id.toString(), role: inactiveUser.role },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 403);
  });

  it('rejects access without authentication token with 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
  });

  it('rejects invalid JWT token with 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.match(body.message, /Invalid authentication token/i);
  });

  it('rejects expired JWT token with 401', async () => {
    const user = await User.create({
      name: 'Expired User',
      email: 'expired@kaira.org',
      password: VALID_PASSWORD,
    });
    const expiredToken = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      TEST_JWT_SECRET,
      { expiresIn: -10 }
    );

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.match(body.message, /expired/i);
  });

  it('returns authenticated user profile on GET /api/auth/me without password', async () => {
    const user = await User.create({
      name: 'Lakshmi Bai',
      email: 'lakshmi@kaira.org',
      password: VALID_PASSWORD,
      role: 'FINANCE_MANAGER',
    });
    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.user.email, 'lakshmi@kaira.org');
    assert.equal(body.data.user.role, 'FINANCE_MANAGER');
    assert.equal(body.data.user.password, undefined);
  });

  it('enforces authorizeRoles(...roles) for permitted and forbidden roles', async () => {
    const manager = await User.create({
      name: 'Cluster Manager',
      email: 'cm@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    const artisan = await User.create({
      name: 'Artisan',
      email: 'artisan@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    const managerToken = jwt.sign(
      { sub: manager._id.toString(), role: manager.role },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );
    const artisanToken = jwt.sign(
      { sub: artisan._id.toString(), role: artisan.role },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );

    const allowedRes = await fetch(`${baseUrl}/api/test-rbac/cluster-ops`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.equal(allowedRes.status, 200);

    const deniedRes = await fetch(`${baseUrl}/api/test-rbac/cluster-ops`, {
      headers: { Authorization: `Bearer ${artisanToken}` },
    });
    const deniedBody = await deniedRes.json();
    assert.equal(deniedRes.status, 403);
    assert.equal(deniedBody.success, false);
    assert.match(deniedBody.message, /Insufficient permissions/i);
  });

  it('enforces rate limiting on POST /api/auth/login', async () => {
    const limitedApp = createApp({
      jwtSecret: TEST_JWT_SECRET,
      loginRateLimitMax: 2,
    });
    const { server: limitedServer, baseUrl: limitedUrl } = await startTestServer(limitedApp);

    try {
      for (let i = 0; i < 2; i += 1) {
        const res = await fetch(`${limitedUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'nobody@kaira.org', password: VALID_PASSWORD }),
        });
        assert.equal(res.status, 401);
      }

      const blockedRes = await fetch(`${limitedUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@kaira.org', password: VALID_PASSWORD }),
      });
      const blockedBody = await blockedRes.json();
      assert.equal(blockedRes.status, 429);
      assert.equal(blockedBody.success, false);
      assert.match(blockedBody.message, /Too many login attempts/i);
    } finally {
      await stopTestServer(limitedServer);
    }
  });
});
