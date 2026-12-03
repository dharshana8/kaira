import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_artisan_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Artisan@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Artisan Management', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let clusterA;
  let clusterB;
  let adminToken;
  let managerAToken;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await Artisan.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});

    superAdmin = await User.create({
      name: 'Super Admin',
      email: 'admin@kaira.org',
      password: VALID_PASSWORD,
      role: 'SUPER_ADMIN',
    });
    managerA = await User.create({
      name: 'Manager A',
      email: 'managera@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    managerB = await User.create({
      name: 'Manager B',
      email: 'managerb@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });

    clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'CLA-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'CLB-01',
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
  });

  after(async () => {
    await Artisan.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('allows SUPER_ADMIN to create an artisan with linked ARTISAN user', async () => {
    const res = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Kalaivani',
        email: 'kalaivani@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'art-001',
        cluster: clusterA._id.toString(),
        phoneNumber: '+91 9876543210',
        address: '10 Loom Lane',
        skills: ['Silk Weaving', 'Natural Dyeing'],
        experienceYears: 8,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.artisan.artisanCode, 'ART-001');
    assert.equal(body.data.artisan.user.role, 'ARTISAN');
    assert.equal(body.data.artisan.user.password, undefined);
    assert.equal(body.data.artisan.cluster._id, clusterA._id.toString());
  });

  it('allows CLUSTER_MANAGER to create an artisan in their assigned cluster', async () => {
    const res = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        name: 'Selvi',
        email: 'selvi@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-002',
        cluster: clusterA._id.toString(),
        phoneNumber: '9876543212',
        address: '22 Weaver Colony',
        skills: ['Handloom'],
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.data.artisan.artisanCode, 'ART-002');
  });

  it('prevents CLUSTER_MANAGER from creating an artisan in another cluster', async () => {
    const res = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        name: 'Blocked Artisan',
        email: 'blocked@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-003',
        cluster: clusterB._id.toString(),
        phoneNumber: '9876543213',
        address: 'Addr',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(await User.findOne({ email: 'blocked@kaira.org' }), null);
  });

  it('rejects duplicate artisan email with 409', async () => {
    await User.create({
      name: 'Existing',
      email: 'dup@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    const res = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Duplicate',
        email: 'DUP@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-004',
        cluster: clusterA._id.toString(),
        phoneNumber: '9876543214',
        address: 'Addr',
      }),
    });

    assert.equal(res.status, 409);
    assert.equal(await Artisan.findOne({ artisanCode: 'ART-004' }), null);
  });

  it('rejects invalid cluster assignment without leaving orphan User records', async () => {
    const invalidRes = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Invalid Cluster',
        email: 'orphan1@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-005',
        cluster: 'not-an-id',
        phoneNumber: '9876543215',
        address: 'Addr',
      }),
    });
    assert.equal(invalidRes.status, 400);
    assert.equal(await User.findOne({ email: 'orphan1@kaira.org' }), null);

    const missingId = new mongoose.Types.ObjectId().toString();
    const missingRes = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Missing Cluster',
        email: 'orphan2@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-006',
        cluster: missingId,
        phoneNumber: '9876543216',
        address: 'Addr',
      }),
    });
    assert.equal(missingRes.status, 404);
    assert.equal(await User.findOne({ email: 'orphan2@kaira.org' }), null);
  });

  it('prevents ARTISAN from creating another artisan account', async () => {
    const artisanUser = await User.create({
      name: 'Artisan 1',
      email: 'art1@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });
    const artisanToken = issueToken(artisanUser);

    const res = await fetch(`${baseUrl}/api/artisans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisanToken}`,
      },
      body: JSON.stringify({
        name: 'Artisan 2',
        email: 'art2@kaira.org',
        password: VALID_PASSWORD,
        artisanCode: 'ART-007',
        cluster: clusterA._id.toString(),
        phoneNumber: '9876543217',
        address: 'Addr',
      }),
    });

    assert.equal(res.status, 403);
  });

  it('allows artisan to access their own profile and blocks access to another artisan profile', async () => {
    const user1 = await User.create({
      name: 'Artisan One',
      email: 'one@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });
    const user2 = await User.create({
      name: 'Artisan Two',
      email: 'two@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    const artisan1 = await Artisan.create({
      user: user1._id,
      artisanCode: 'ART-101',
      cluster: clusterA._id,
      phoneNumber: '9876543201',
      address: 'Address 1',
      skills: ['Weaving'],
    });
    const artisan2 = await Artisan.create({
      user: user2._id,
      artisanCode: 'ART-102',
      cluster: clusterB._id,
      phoneNumber: '9876543202',
      address: 'Address 2',
      skills: ['Pottery'],
    });

    const token1 = issueToken(user1);

    const ownRes = await fetch(`${baseUrl}/api/artisans/${artisan1._id}/profile`, {
      headers: { Authorization: `Bearer ${token1}` },
    });
    const ownBody = await ownRes.json();
    assert.equal(ownRes.status, 200);
    assert.equal(ownBody.data.profile.artisanCode, 'ART-101');

    const otherRes = await fetch(`${baseUrl}/api/artisans/${artisan2._id}/profile`, {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert.equal(otherRes.status, 403);

    // Artisan cannot modify administrative fields on their own record
    const escalateRes = await fetch(`${baseUrl}/api/artisans/${artisan1._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token1}`,
      },
      body: JSON.stringify({ employmentStatus: 'SUSPENDED' }),
    });
    assert.equal(escalateRes.status, 403);
  });

  it('returns cluster artisans on GET /api/clusters/:id/artisans with cluster scoping', async () => {
    const user1 = await User.create({
      name: 'Artisan One',
      email: 'cone@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });
    await Artisan.create({
      user: user1._id,
      artisanCode: 'ART-201',
      cluster: clusterA._id,
      phoneNumber: '9876543299',
      address: 'Addr',
    });

    const allowedRes = await fetch(`${baseUrl}/api/clusters/${clusterA._id}/artisans`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const allowedBody = await allowedRes.json();
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedBody.data.artisans.length, 1);

    const forbiddenRes = await fetch(`${baseUrl}/api/clusters/${clusterB._id}/artisans`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(forbiddenRes.status, 403);
  });
});
