import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_google_auth_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';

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

describe('Google OAuth Authentication', () => {
  let server;
  let baseUrl;
  let mockProfile = {
    googleId: 'google-sub-1001',
    email: 'artisan.gmail@gmail.com',
    emailVerified: true,
    name: 'Kavitha Selvam',
    avatar: 'https://lh3.googleusercontent.com/a/avatar-test',
  };

  before(async () => {
    await connectDB(TEST_MONGODB_URI);

    const app = createApp({
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
      loginRateLimitMax: 50,
      googleClientId: 'test-google-client-id.apps.googleusercontent.com',
      googleClientSecret: 'test-google-client-secret',
      googleRedirectUri: 'http://localhost:5173/auth/google/callback',
      verifyGoogleFn: async ({ code, idToken }) => {
        if (!code && !idToken) {
          throw Object.assign(new Error('Missing credential'), { statusCode: 400 });
        }
        return mockProfile;
      },
    });

    ({ server, baseUrl } = await startTestServer(app));
  });

  beforeEach(async () => {
    await User.deleteMany({});
    mockProfile = {
      googleId: 'google-sub-1001',
      email: 'artisan.gmail@gmail.com',
      emailVerified: true,
      name: 'Kavitha Selvam',
      avatar: 'https://lh3.googleusercontent.com/a/avatar-test',
    };
  });

  after(async () => {
    await User.deleteMany({});
    await disconnectDB();
    await stopTestServer(server);
  });

  it('exposes safe public Google OAuth config without leaking client secret', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google/config`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.enabled, true);
    assert.equal(body.data.codeFlowEnabled, true);
    assert.equal(body.data.clientId, 'test-google-client-id.apps.googleusercontent.com');
    assert.equal(body.data.clientSecret, undefined);
  });

  it('creates a new Google user as inactive pending approval and issues JWT only after activation', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'valid-oauth-code',
        redirectUri: 'http://localhost:5173/auth/google/callback',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 202);
    assert.equal(body.success, true);
    assert.equal(body.data.pendingApproval, true);
    assert.equal(body.data.token, undefined);
    assert.equal(body.data.user.email, 'artisan.gmail@gmail.com');
    assert.equal(body.data.user.authProvider, 'google');
    assert.equal(body.data.user.role, 'ARTISAN');
    assert.equal(body.data.user.isActive, false);
    assert.equal(body.data.user.emailVerified, true);
    assert.equal(body.data.user.password, undefined);

    // Subsequent attempt before admin approval is blocked with 403
    const blockedRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    assert.equal(blockedRes.status, 403);

    // Activate user (simulating Super Admin approval) and verify login succeeds
    await User.findByIdAndUpdate(body.data.user._id, { isActive: true });
    const loginRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const loginBody = await loginRes.json();
    assert.equal(loginRes.status, 200);
    const decoded = jwt.verify(loginBody.data.token, TEST_JWT_SECRET);
    assert.equal(decoded.sub, loginBody.data.user._id);
    assert.equal(decoded.role, 'ARTISAN');
  });

  it('links an existing SUPER_ADMIN local account to Google on matching verified Gmail', async () => {
    const admin = await User.create({
      name: 'Kottravai Admin',
      email: 'admin.kottravai@gmail.com',
      password: 'StrongPassword@2026',
      role: 'SUPER_ADMIN',
    });

    mockProfile = {
      googleId: 'google-sub-admin',
      email: 'admin.kottravai@gmail.com',
      emailVerified: true,
      name: 'Kottravai Admin',
      avatar: 'https://lh3.googleusercontent.com/a/admin-pic',
    };

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.user._id, admin._id.toString());
    assert.equal(body.data.user.role, 'SUPER_ADMIN');
    assert.equal(body.data.user.authProvider, 'both');
    assert.equal(body.data.user.googleId, 'google-sub-admin');
    assert.equal(body.data.user.avatar, 'https://lh3.googleusercontent.com/a/admin-pic');
  });

  it('rejects unverified Google email with 403', async () => {
    mockProfile.emailVerified = false;

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'unverified-token' }),
    });
    const body = await res.json();

    assert.equal(res.status, 403);
    assert.match(body.message, /verified/i);
  });

  it('rejects inactive user signing in with Google with 403', async () => {
    await User.create({
      name: 'Suspended User',
      email: 'artisan.gmail@gmail.com',
      googleId: 'google-sub-1001',
      authProvider: 'google',
      isActive: false,
    });

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const body = await res.json();

    assert.equal(res.status, 403);
    assert.match(body.message, /inactive/i);
  });

  it('returns clear 400 error if Google-only user attempts password login', async () => {
    await User.create({
      name: 'Google Only',
      email: 'googleonly@gmail.com',
      googleId: 'google-only-sub',
      authProvider: 'google',
      emailVerified: true,
    });

    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'googleonly@gmail.com',
        password: 'AnyPassword@123',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.match(body.message, /Google Sign-In/i);
  });

  it('allows SUPER_ADMIN to approve or deny a login by email with a greeting', async () => {
    const admin = await User.create({
      name: 'Super Admin',
      email: 'super@kottravai.local',
      password: 'Password@123',
      role: 'SUPER_ADMIN',
      isActive: true,
    });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'super@kottravai.local', password: 'Password@123' }),
    });
    const loginBody = await loginRes.json();
    const adminToken = loginBody.data.token;

    // Pre-approve a new Google email with a custom greeting
    const approveRes = await fetch(`${baseUrl}/api/auth/users/review-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        email: 'artisan.gmail@gmail.com',
        action: 'APPROVE',
        greeting: 'Vanakkam! Welcome to Kottravai Cluster.',
      }),
    });
    const approveBody = await approveRes.json();
    assert.equal(approveRes.status, 200);
    assert.equal(approveBody.data.user.isActive, true);
    assert.equal(approveBody.data.user.approvalStatus, 'APPROVED');
    assert.equal(approveBody.data.user.approvalGreeting, 'Vanakkam! Welcome to Kottravai Cluster.');

    // Pre-approved email logs in directly with 200 + JWT
    const googleRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const googleBody = await googleRes.json();
    assert.equal(googleRes.status, 200);
    assert.ok(googleBody.data.token);
    assert.equal(googleBody.data.user.approvalGreeting, 'Vanakkam! Welcome to Kottravai Cluster.');

    // Deny the user with a greeting/reason and verify Google login is blocked with 403
    const denyRes = await fetch(`${baseUrl}/api/auth/users/review-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        email: 'artisan.gmail@gmail.com',
        action: 'DENY',
        greeting: 'Sorry, this Gmail is not assigned to a cluster yet.',
      }),
    });
    const denyBody = await denyRes.json();
    assert.equal(denyRes.status, 200);
    assert.equal(denyBody.data.user.isActive, false);
    assert.equal(denyBody.data.user.approvalStatus, 'DENIED');

    const blockedRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const blockedBody = await blockedRes.json();
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedBody.message, 'Sorry, this Gmail is not assigned to a cluster yet.');
  });
});
