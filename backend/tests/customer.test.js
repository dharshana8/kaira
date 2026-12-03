import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_customer_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Customer@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Customer Management', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let financeUser;
  let artisanUser;
  let clusterA;
  let clusterB;
  let adminToken;
  let managerAToken;
  let financeToken;
  let artisanToken;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await Customer.deleteMany({});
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
    financeUser = await User.create({
      name: 'Finance Manager',
      email: 'finance@kaira.org',
      password: VALID_PASSWORD,
      role: 'FINANCE_MANAGER',
    });
    artisanUser = await User.create({
      name: 'Artisan User',
      email: 'artisan@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'CLA-01',
      village: 'V1',
      district: 'Kanchipuram',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'CLB-01',
      village: 'V2',
      district: 'Madurai',
      state: 'Tamil Nadu',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    financeToken = issueToken(financeUser);
    artisanToken = issueToken(artisanUser);
  });

  after(async () => {
    await Customer.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('allows SUPER_ADMIN to create a customer (including without email)', async () => {
    const res = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customerName: 'Sundaram Handlooms',
        customerCode: 'cust-001',
        phoneNumber: '+91 9876543210',
        district: 'Kanchipuram',
        state: 'Tamil Nadu',
        pincode: '631501',
        customerType: 'WHOLESALE',
        cluster: clusterA._id.toString(),
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.customer.customerCode, 'CUST-001');
    assert.equal(body.data.customer.customerType, 'WHOLESALE');
    assert.equal(body.data.customer.email, undefined);
  });

  it('returns 409 on duplicate customer code', async () => {
    await Customer.create({
      customerName: 'First',
      customerCode: 'CUST-001',
      phoneNumber: '9876543210',
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customerName: 'Second',
        customerCode: 'cust-001',
        phoneNumber: '9876543211',
      }),
    });

    assert.equal(res.status, 409);
  });

  it('rejects invalid customer data with 400', async () => {
    const res = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customerName: 'Bad Customer',
        customerCode: 'CUST-002',
        email: 'invalid-email',
        phoneNumber: '9876543210',
      }),
    });

    assert.equal(res.status, 400);
  });

  it('retrieves customer by ID', async () => {
    const customer = await Customer.create({
      customerName: 'Meera Crafts',
      customerCode: 'CUST-003',
      email: 'meera@crafts.in',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers/${customer._id}`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customer.customerCode, 'CUST-003');
  });

  it('updates customer information and blocks FINANCE_MANAGER from modifying', async () => {
    const customer = await Customer.create({
      customerName: 'Old Name',
      customerCode: 'CUST-004',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    const deniedRes = await fetch(`${baseUrl}/api/customers/${customer._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${financeToken}`,
      },
      body: JSON.stringify({ customerName: 'Blocked Update' }),
    });
    assert.equal(deniedRes.status, 403);

    const res = await fetch(`${baseUrl}/api/customers/${customer._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ customerName: 'Updated Crafts', district: 'Kanchipuram' }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customer.customerName, 'Updated Crafts');
  });

  it('supports search, filtering, and pagination on GET /api/customers', async () => {
    await Customer.create([
      {
        customerName: 'Alpha Textiles',
        customerCode: 'C-01',
        phoneNumber: '9000000001',
        district: 'Kanchipuram',
        customerType: 'WHOLESALE',
        cluster: clusterA._id,
        createdBy: superAdmin._id,
      },
      {
        customerName: 'Beta Retail',
        customerCode: 'C-02',
        phoneNumber: '9000000002',
        district: 'Madurai',
        customerType: 'RETAILER',
        cluster: clusterB._id,
        createdBy: superAdmin._id,
      },
      {
        customerName: 'Alpha Boutique',
        customerCode: 'C-03',
        phoneNumber: '9000000003',
        district: 'Kanchipuram',
        customerType: 'RETAILER',
        cluster: clusterA._id,
        createdBy: superAdmin._id,
      },
    ]);

    const res = await fetch(
      `${baseUrl}/api/customers?search=Alpha&district=Kanchipuram&page=1&limit=1`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customers.length, 1);
    assert.equal(body.data.pagination.total, 2);
    assert.equal(body.data.pagination.totalPages, 2);
  });

  it('prevents unauthorized roles from creating customers', async () => {
    for (const token of [artisanToken, financeToken]) {
      const res = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customerName: 'Blocked',
          customerCode: 'C-99',
          phoneNumber: '9876543210',
        }),
      });
      assert.equal(res.status, 403);
    }
  });

  it('prevents CLUSTER_MANAGER from accessing another cluster customer', async () => {
    const customerB = await Customer.create({
      customerName: 'Cluster B Customer',
      customerCode: 'CB-01',
      phoneNumber: '9876543299',
      cluster: clusterB._id,
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers/${customerB._id}`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(res.status, 403);
  });

  it('updates customer active status by authorized users', async () => {
    const customer = await Customer.create({
      customerName: 'Status Customer',
      customerCode: 'CS-01',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers/${customer._id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ isActive: false }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customer.isActive, false);
  });

  it('returns empty order history without fabricating records when Order model does not exist', async () => {
    const customer = await Customer.create({
      customerName: 'Order History Customer',
      customerCode: 'CO-01',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers/${customer._id}/orders`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customerId, customer._id.toString());
    assert.deepEqual(body.data.orders, []);
    assert.equal(body.data.orderModuleAvailable, true);
  });
});
