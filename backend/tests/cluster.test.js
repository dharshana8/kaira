import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_cluster_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Cluster@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Cluster Management', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let artisanUser;
  let adminToken;
  let managerAToken;
  let managerBToken;
  let artisanToken;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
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
    artisanUser = await User.create({
      name: 'Artisan User',
      email: 'artisan@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisanToken = issueToken(artisanUser);
  });

  after(async () => {
    await Cluster.deleteMany({});
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('allows SUPER_ADMIN to create a cluster', async () => {
    const res = await fetch(`${baseUrl}/api/clusters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        clusterName: 'Kanchipuram Silk Cluster',
        clusterCode: 'knp-01',
        village: 'Pillaiyarpalayam',
        district: 'Kanchipuram',
        state: 'Tamil Nadu',
        address: '12 Weaver Street',
        manager: managerA._id.toString(),
        contactNumber: '+91 9876543210',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.cluster.clusterCode, 'KNP-01');
    assert.equal(body.data.cluster.manager._id, managerA._id.toString());
  });

  it('returns 409 on duplicate cluster code', async () => {
    await Cluster.create({
      clusterName: 'Existing Cluster',
      clusterCode: 'KNP-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr 1',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    const res = await fetch(`${baseUrl}/api/clusters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        clusterName: 'Duplicate Cluster',
        clusterCode: 'knp-01',
        village: 'V2',
        district: 'D2',
        state: 'Tamil Nadu',
        address: 'Addr 2',
        manager: managerB._id.toString(),
        contactNumber: '9876543211',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 409);
    assert.equal(body.success, false);
  });

  it('allows SUPER_ADMIN to update a cluster', async () => {
    const cluster = await Cluster.create({
      clusterName: 'Old Name',
      clusterCode: 'CLU-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr 1',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    const res = await fetch(`${baseUrl}/api/clusters/${cluster._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        clusterName: 'Updated Cluster Name',
        manager: managerB._id.toString(),
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.cluster.clusterName, 'Updated Cluster Name');
    assert.equal(body.data.cluster.manager._id, managerB._id.toString());
  });

  it('prevents unauthorized roles from creating clusters', async () => {
    for (const token of [managerAToken, artisanToken]) {
      const res = await fetch(`${baseUrl}/api/clusters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clusterName: 'Blocked Cluster',
          clusterCode: 'BLK-01',
          village: 'V1',
          district: 'D1',
          state: 'Tamil Nadu',
          address: 'Addr 1',
          manager: managerA._id.toString(),
          contactNumber: '9876543210',
        }),
      });
      assert.equal(res.status, 403);
    }
  });

  it('prevents CLUSTER_MANAGER from accessing or transferring another cluster', async () => {
    const clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'CLB-01',
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr 2',
      manager: managerB._id,
      contactNumber: '9876543211',
    });
    const clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'CLA-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr 1',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    // Cannot view another manager's cluster
    const getOtherRes = await fetch(`${baseUrl}/api/clusters/${clusterB._id}`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(getOtherRes.status, 403);

    // Listing only returns managerA's assigned cluster
    const listRes = await fetch(`${baseUrl}/api/clusters`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listBody.data.clusters.length, 1);
    assert.equal(listBody.data.clusters[0]._id, clusterA._id.toString());

    // Cannot transfer ownership of their own cluster
    const transferRes = await fetch(`${baseUrl}/api/clusters/${clusterA._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ manager: managerB._id.toString() }),
    });
    assert.equal(transferRes.status, 403);
  });

  it('rejects invalid cluster ID with 400', async () => {
    const res = await fetch(`${baseUrl}/api/clusters/not-a-valid-objectid`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.match(body.message, /Invalid cluster ID/i);
  });
});
