import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/user.model.js';
import { seedSuperAdmin } from '../scripts/seedSuperAdmin.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_superadmin_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'SuperAdmin@2026!';

describe('Super Admin Bootstrap', () => {
  let server;
  let baseUrl;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  after(async () => {
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('creates the initial Super Admin with hashed password', async () => {
    const result = await seedSuperAdmin({
      name: 'Kaira Super Admin',
      email: 'superadmin@kaira.org',
      password: VALID_PASSWORD,
    });

    assert.equal(result.created, true);
    assert.equal(result.user.role, 'SUPER_ADMIN');
    assert.equal(result.user.email, 'superadmin@kaira.org');
    assert.equal(result.user.password, undefined);

    const saved = await User.findOne({ email: 'superadmin@kaira.org' }).select('+password');
    assert.ok(saved);
    assert.notEqual(saved.password, VALID_PASSWORD);
    assert.ok(saved.password.startsWith('$2'));
  });

  it('prevents duplicate Super Admin creation on repeated execution', async () => {
    const first = await seedSuperAdmin({
      name: 'First Admin',
      email: 'first@kaira.org',
      password: VALID_PASSWORD,
    });
    assert.equal(first.created, true);

    const second = await seedSuperAdmin({
      name: 'Second Admin',
      email: 'second@kaira.org',
      password: VALID_PASSWORD,
    });
    assert.equal(second.created, false);
    assert.match(second.message, /already exists/i);

    const count = await User.countDocuments({ role: 'SUPER_ADMIN' });
    assert.equal(count, 1);
  });

  it('prevents public Super Admin registration via API', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Public Attacker',
        email: 'public.admin@kaira.org',
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(await User.countDocuments({ role: 'SUPER_ADMIN' }), 0);
  });
});
