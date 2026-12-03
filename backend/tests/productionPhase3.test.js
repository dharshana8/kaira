import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAssignment } from '../src/models/artisanAssignment.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Order } from '../src/models/order.model.js';
import { OrderCounter, generateOrderNumber } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionPlan } from '../src/models/productionPlan.model.js';
import {
  generateProductionBatchNumber,
  generateProductionPlanNumber,
} from '../src/models/productionPlanCounter.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_phase3_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Phase3@2026!';
const RUN_TAG = `M7P3_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 7 Phase 3 – Production Progress Tracking', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let managerB;
  let artisanUser1;
  let artisanUser2;
  let financeUser;
  let qualityUser;
  let adminToken;
  let managerAToken;
  let managerBToken;
  let artisan1Token;
  let artisan2Token;
  let financeToken;
  let qualityToken;
  let clusterA;
  let artisan1;
  let artisan2;
  let product;
  let order;
  let plan;
  let batch;
  let assignment1;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      ProductionPlan.init(),
      ProductionBatch.init(),
      ArtisanAssignment.init(),
      ProductionProgress.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
      ProductionProgress.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      Customer.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [
      adminUser,
      managerA,
      managerB,
      artisanUser1,
      artisanUser2,
      financeUser,
      qualityUser,
    ] = await Promise.all([
      User.create({
        name: 'P3 Admin',
        email: `p3.admin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'P3 Manager A',
        email: `p3.managera.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'P3 Manager B',
        email: `p3.managerb.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'P3 Artisan 1',
        email: `p3.art1.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P3 Artisan 2',
        email: `p3.art2.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P3 Finance',
        email: `p3.fin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      }),
      User.create({
        name: 'P3 Quality',
        email: `p3.qi.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'QUALITY_INSPECTOR',
      }),
    ]);

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    artisan2Token = issueToken(artisanUser2);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);

    clusterA = await Cluster.create({
      clusterName: 'P3 Cluster A',
      clusterCode: `P3A-${RUN_TAG.slice(-5)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    [artisan1, artisan2] = await Promise.all([
      Artisan.create({
        user: artisanUser1._id,
        artisanCode: `P3A1-${RUN_TAG.slice(-5)}`,
        cluster: clusterA._id,
        phoneNumber: '9876543201',
        address: 'A1',
        employmentStatus: 'ACTIVE',
      }),
      Artisan.create({
        user: artisanUser2._id,
        artisanCode: `P3A2-${RUN_TAG.slice(-5)}`,
        cluster: clusterA._id,
        phoneNumber: '9876543202',
        address: 'A2',
        employmentStatus: 'ACTIVE',
      }),
    ]);

    const category = await ProductCategory.create({
      categoryName: 'P3 Cat',
      categoryCode: `P3C-${RUN_TAG.slice(-5)}`,
    });
    product = await Product.create({
      productName: 'P3 Bowl',
      productCode: `P3P-${RUN_TAG.slice(-5)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 200,
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
    const customer = await Customer.create({
      customerName: 'P3 Buyer',
      customerCode: `P3CU-${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
    order = await Order.create({
      orderNumber: await generateOrderNumber(),
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity: 10,
          unit: 'piece',
          unitPrice: 200,
          discount: 0,
          taxPercentage: 0,
          subtotal: 2000,
          taxAmount: 0,
          total: 2000,
        },
      ],
      subtotal: 2000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 2000,
      createdBy: adminUser._id,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
    ]);

    plan = await ProductionPlan.create({
      planNumber: await generateProductionPlanNumber(),
      order: order._id,
      cluster: clusterA._id,
      status: 'IN_PROGRESS',
      plannedStartDate: new Date('2026-12-05'),
      plannedEndDate: new Date('2026-12-15'),
      items: [
        {
          product: product._id,
          productNameSnapshot: product.productName,
          productCodeSnapshot: product.productCode,
          unit: 'piece',
          orderedQuantity: 10,
          plannedQuantity: 10,
          remainingQuantity: 10,
        },
      ],
      createdBy: adminUser._id,
    });

    batch = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'ORIGINAL',
      productionPlan: plan._id,
      order: order._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 10,
      remainingQuantity: 10,
      scheduledStartDate: new Date('2026-12-05'),
      scheduledEndDate: new Date('2026-12-10'),
      status: 'IN_PROGRESS',
      createdBy: adminUser._id,
    });

    assignment1 = await ArtisanAssignment.create({
      productionBatch: batch._id,
      productionPlan: plan._id,
      cluster: clusterA._id,
      artisan: artisan1._id,
      assignedQuantity: 10,
      expectedCompletionDate: new Date('2026-12-09'),
      status: 'IN_PROGRESS',
      assignedBy: managerA._id,
    });
  });

  after(async () => {
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      Customer.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('records progress, separates rejected from goodQuantity, updates plan & assignment counters, and enforces duplicate protection', async () => {
    // Artisan1 logs 6 good + 2 rejected with submissionKey
    const res1 = await fetch(`${baseUrl}/api/production/batches/${batch._id}/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({
        goodQuantityDelta: 6,
        rejectedQuantityDelta: 2,
        submissionKey: 'SUB-001',
        remarks: 'First shift output',
      }),
    });
    const body1 = await res1.json();
    assert.equal(res1.status, 201);
    assert.equal(body1.data.batch.goodQuantity, 6);
    assert.equal(body1.data.batch.rejectedQuantity, 2);
    assert.equal(body1.data.batch.remainingQuantity, 4);
    assert.equal(body1.data.progress.recordedBy._id, artisanUser1._id.toString());

    // Duplicate submissionKey rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/production/batches/${batch._id}/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({
        goodQuantityDelta: 1,
        submissionKey: 'SUB-001',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Verify ProductionPlan and ArtisanAssignment counters match
    const updatedPlan = await ProductionPlan.findById(plan._id);
    assert.equal(updatedPlan.items[0].goodQuantity, 6);
    assert.equal(updatedPlan.items[0].rejectedQuantity, 2);
    assert.equal(updatedPlan.items[0].remainingQuantity, 4);

    const updatedAssign = await ArtisanAssignment.findById(assignment1._id);
    assert.equal(updatedAssign.goodQuantity, 6);
    assert.equal(updatedAssign.rejectedQuantity, 2);

    // Overproduction (5 when only 4 remain) rejected with 400
    const overRes = await fetch(`${baseUrl}/api/production/batches/${batch._id}/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ goodQuantityDelta: 5 }),
    });
    assert.equal(overRes.status, 400);
  });

  it('tracks reworkedQuantityDelta on REWORK batches and rejects it on ORIGINAL batches', async () => {
    // Reject reworkedQuantityDelta on ORIGINAL batch
    const badRework = await fetch(
      `${baseUrl}/api/production/batches/${batch._id}/progress`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({ reworkedQuantityDelta: 1 }),
      }
    );
    assert.equal(badRework.status, 400);

    // Create REWORK batch linked to parent batch
    const reworkBatch = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'REWORK',
      parentBatch: batch._id,
      productionPlan: plan._id,
      order: order._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 2,
      remainingQuantity: 2,
      scheduledStartDate: new Date('2026-12-11'),
      scheduledEndDate: new Date('2026-12-12'),
      status: 'IN_PROGRESS',
      createdBy: adminUser._id,
    });

    const reworkRes = await fetch(
      `${baseUrl}/api/production/batches/${reworkBatch._id}/progress`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          artisan: artisan1._id.toString(),
          goodQuantityDelta: 2,
          reworkedQuantityDelta: 2,
          remarks: 'Reworked 2 rejected bowls',
        }),
      }
    );
    const reworkBody = await reworkRes.json();
    assert.equal(reworkRes.status, 201);
    assert.equal(reworkBody.data.progress.entryType, 'REWORK_COMPLETION');
    assert.equal(reworkBody.data.batch.reworkedQuantity, 2);

    const updatedPlan = await ProductionPlan.findById(plan._id);
    assert.equal(updatedPlan.items[0].reworkedQuantity, 2);
  });

  it('enforces RBAC, artisan ownership, cross-cluster denial, invalid assignment, and ledger immutability', async () => {
    // Artisan2 (not assigned to batch) -> 403
    const otherArtisan = await fetch(
      `${baseUrl}/api/production/batches/${batch._id}/progress`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${artisan2Token}`,
        },
        body: JSON.stringify({ goodQuantityDelta: 1 }),
      }
    );
    assert.equal(otherArtisan.status, 403);

    // Cluster Manager B (cross-cluster) -> 403
    const crossMgr = await fetch(
      `${baseUrl}/api/production/batches/${batch._id}/progress`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerBToken}`,
        },
        body: JSON.stringify({
          artisan: artisan1._id.toString(),
          goodQuantityDelta: 1,
        }),
      }
    );
    assert.equal(crossMgr.status, 403);

    // Invalid assignment ID -> 404
    const badAssign = await fetch(
      `${baseUrl}/api/production/batches/${batch._id}/progress`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          artisanAssignment: new mongoose.Types.ObjectId().toString(),
          goodQuantityDelta: 1,
        }),
      }
    );
    assert.equal(badAssign.status, 404);

    // Quality Inspector & Finance Manager: write 403, read 200
    for (const token of [qualityToken, financeToken]) {
      const writeDenied = await fetch(
        `${baseUrl}/api/production/batches/${batch._id}/progress`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ goodQuantityDelta: 1 }),
        }
      );
      assert.equal(writeDenied.status, 403);

      const readOk = await fetch(
        `${baseUrl}/api/production/batches/${batch._id}/progress`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(readOk.status, 200);
    }

    // Ledger immutability: no PUT/PATCH/DELETE endpoints exist
    const dummyId = new mongoose.Types.ObjectId().toString();
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const mutRes = await fetch(
        `${baseUrl}/api/production/batches/${batch._id}/progress/${dummyId}`,
        {
          method,
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      assert.equal(mutRes.status, 404);
    }
  });

  it('prevents overproduction under concurrent progress submissions via optimistic concurrency', async () => {
    const reqPayload = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({ goodQuantityDelta: 6 }),
    };

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/production/batches/${batch._id}/progress`, reqPayload),
      fetch(`${baseUrl}/api/production/batches/${batch._id}/progress`, reqPayload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 400]);

    const finalBatch = await ProductionBatch.findById(batch._id);
    assert.equal(finalBatch.goodQuantity, 6);
    assert.equal(finalBatch.remainingQuantity, 4);
  });
});
