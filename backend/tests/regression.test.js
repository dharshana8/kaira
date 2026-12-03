import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_regression_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Audit@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Regression Audit Edge Cases', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let manager;
  let cluster;
  let activeCategory;
  let inactiveCategory;
  let rawMaterial;
  let adminToken;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await ProductRecipe.deleteMany({});
    await Product.deleteMany({});
    await RawMaterial.deleteMany({});
    await ProductCategory.deleteMany({});
    await Customer.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});

    superAdmin = await User.create({
      name: 'Audit Admin',
      email: 'audit.admin@kaira.org',
      password: VALID_PASSWORD,
      role: 'SUPER_ADMIN',
    });
    manager = await User.create({
      name: 'Audit Manager',
      email: 'audit.manager@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    cluster = await Cluster.create({
      clusterName: 'Audit Cluster',
      clusterCode: 'AUD-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr',
      manager: manager._id,
      contactNumber: '9876543210',
    });
    activeCategory = await ProductCategory.create({
      categoryName: 'Active Cat',
      categoryCode: 'ACT-01',
      isActive: true,
    });
    inactiveCategory = await ProductCategory.create({
      categoryName: 'Inactive Cat',
      categoryCode: 'INACT-01',
      isActive: false,
    });
    rawMaterial = await RawMaterial.create({
      materialName: 'Bamboo Strip',
      materialCode: 'RM-BMB',
      unit: 'piece',
    });

    adminToken = issueToken(superAdmin);
  });

  after(async () => {
    await ProductRecipe.deleteMany({});
    await Product.deleteMany({});
    await RawMaterial.deleteMany({});
    await ProductCategory.deleteMany({});
    await Customer.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('rejects negative or non-numeric product prices with 400 instead of 500', async () => {
    const negRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productName: 'Neg Price Product',
        productCode: 'NP-01',
        category: activeCategory._id.toString(),
        basePrice: -10,
        sellingPrice: 100,
      }),
    });
    assert.equal(negRes.status, 400);

    const product = await Product.create({
      productName: 'Valid Product',
      productCode: 'VP-01',
      category: activeCategory._id,
      basePrice: 50,
      sellingPrice: 100,
      createdBy: superAdmin._id,
    });

    const castErrRes = await fetch(`${baseUrl}/api/products/${product._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ weight: 'not-a-number' }),
    });
    const castBody = await castErrRes.json();
    assert.equal(castErrRes.status, 400);
    assert.match(castBody.message, /Cast to Number failed|Invalid value/i);
  });

  it('rejects invalid wastagePercentage (< 0 or > 100) on product recipes', async () => {
    const product = await Product.create({
      productName: 'Basket',
      productCode: 'BSK-01',
      category: activeCategory._id,
      basePrice: 50,
      sellingPrice: 100,
      createdBy: superAdmin._id,
    });

    for (const badWastage of [-1, 105]) {
      const res = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: rawMaterial._id.toString(),
              quantityRequired: 2,
              unit: 'piece',
              wastagePercentage: badWastage,
            },
          ],
        }),
      });
      assert.equal(res.status, 400);
    }
  });

  it('rejects creating a product under an inactive category and filters inactive products', async () => {
    const inactiveCatRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productName: 'Blocked Product',
        productCode: 'BP-01',
        category: inactiveCategory._id.toString(),
        basePrice: 50,
        sellingPrice: 100,
      }),
    });
    assert.equal(inactiveCatRes.status, 400);

    const product = await Product.create({
      productName: 'Toggle Product',
      productCode: 'TP-01',
      category: activeCategory._id,
      basePrice: 50,
      sellingPrice: 100,
      cluster: cluster._id,
      createdBy: superAdmin._id,
    });

    const deactivateRes = await fetch(`${baseUrl}/api/products/${product._id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(deactivateRes.status, 200);

    const activeListRes = await fetch(`${baseUrl}/api/products?isActive=true`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const activeListBody = await activeListRes.json();
    assert.equal(activeListBody.data.products.length, 0);

    const inactiveListRes = await fetch(`${baseUrl}/api/products?isActive=false`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const inactiveListBody = await inactiveListRes.json();
    assert.equal(inactiveListBody.data.products.length, 1);
  });

  it('prevents mass assignment of protected fields on customer update', async () => {
    const customer = await Customer.create({
      customerName: 'Protected Customer',
      customerCode: 'PC-01',
      phoneNumber: '9876543210',
      cluster: cluster._id,
      createdBy: superAdmin._id,
    });

    const res = await fetch(`${baseUrl}/api/customers/${customer._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customerName: 'Updated Protected Customer',
        customerCode: 'HACKED-99',
        createdBy: manager._id.toString(),
        isActive: false,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.customer.customerName, 'Updated Protected Customer');
    assert.equal(body.data.customer.customerCode, 'PC-01');
    assert.equal(body.data.customer.createdBy._id, superAdmin._id.toString());
    assert.equal(body.data.customer.isActive, true);
  });
});
