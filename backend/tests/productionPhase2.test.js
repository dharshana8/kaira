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
import { ProductionTask } from '../src/models/productionTask.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_phase2_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Phase2@2026!';
const RUN_TAG = `M7P2_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 7 Phase 2 – Artisan Assignment & Production Task Management', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let managerB;
  let artisanUser1;
  let artisanUser2;
  let artisanUserB;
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
  let clusterB;
  let artisan1;
  let artisan2;
  let inactiveArtisan;
  let artisanB;
  let batchA;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      ProductionPlan.init(),
      ProductionBatch.init(),
      ArtisanAssignment.init(),
      ProductionTask.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
      ProductionTask.deleteMany({}),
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
      artisanUserB,
      financeUser,
      qualityUser,
    ] = await Promise.all([
      User.create({
        name: 'P2 Admin',
        email: `p2.admin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'P2 Manager A',
        email: `p2.managera.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'P2 Manager B',
        email: `p2.managerb.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'P2 Artisan 1',
        email: `p2.art1.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P2 Artisan 2',
        email: `p2.art2.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P2 Artisan B',
        email: `p2.artb.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P2 Finance',
        email: `p2.fin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      }),
      User.create({
        name: 'P2 Quality',
        email: `p2.qi.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'QUALITY_INSPECTOR',
      }),
    ]);

    const inactiveUser = await User.create({
      name: 'P2 Inactive Artisan',
      email: `p2.inact.${RUN_TAG}@kaira.org`,
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    artisan2Token = issueToken(artisanUser2);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);

    clusterA = await Cluster.create({
      clusterName: 'P2 Cluster A',
      clusterCode: `P2A-${RUN_TAG.slice(-5)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'P2 Cluster B',
      clusterCode: `P2B-${RUN_TAG.slice(-5)}`,
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    [artisan1, artisan2, inactiveArtisan, artisanB] = await Promise.all([
      Artisan.create({
        user: artisanUser1._id,
        artisanCode: `P2A1-${RUN_TAG.slice(-5)}`,
        cluster: clusterA._id,
        phoneNumber: '9876543201',
        address: 'A1',
        employmentStatus: 'ACTIVE',
      }),
      Artisan.create({
        user: artisanUser2._id,
        artisanCode: `P2A2-${RUN_TAG.slice(-5)}`,
        cluster: clusterA._id,
        phoneNumber: '9876543202',
        address: 'A2',
        employmentStatus: 'ACTIVE',
      }),
      Artisan.create({
        user: inactiveUser._id,
        artisanCode: `P2IN-${RUN_TAG.slice(-5)}`,
        cluster: clusterA._id,
        phoneNumber: '9876543203',
        address: 'A3',
        employmentStatus: 'INACTIVE',
      }),
      Artisan.create({
        user: artisanUserB._id,
        artisanCode: `P2AB-${RUN_TAG.slice(-5)}`,
        cluster: clusterB._id,
        phoneNumber: '9876543204',
        address: 'B1',
        employmentStatus: 'ACTIVE',
      }),
    ]);

    const category = await ProductCategory.create({
      categoryName: 'P2 Cat',
      categoryCode: `P2C-${RUN_TAG.slice(-5)}`,
    });
    const product = await Product.create({
      productName: 'P2 Bowl',
      productCode: `P2P-${RUN_TAG.slice(-5)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 200,
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
    const customer = await Customer.create({
      customerName: 'P2 Buyer',
      customerCode: `P2CU-${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
    const order = await Order.create({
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
    const plan = await ProductionPlan.create({
      planNumber: await generateProductionPlanNumber(),
      order: order._id,
      cluster: clusterA._id,
      plannedStartDate: new Date('2026-12-05'),
      plannedEndDate: new Date('2026-12-15'),
      items: [
        {
          product: product._id,
          productNameSnapshot: product.productName,
          productCodeSnapshot: product.productCode,
          unit: 'piece',
          orderedQuantity: 10,
          remainingQuantity: 10,
        },
      ],
      createdBy: adminUser._id,
    });
    batchA = await ProductionBatch.create({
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
      status: 'READY',
      createdBy: adminUser._id,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
    ]);
  });

  after(async () => {
    await Promise.all([
      ProductionTask.deleteMany({}),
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

  it('assigns active artisan, rejects inactive/cross-cluster/invalid-batch/over-assignment/duplicates', async () => {
    // Valid assignment (6 of 10)
    const okRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisan1._id.toString(),
        assignedQuantity: 6,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    const okBody = await okRes.json();
    assert.equal(okRes.status, 201);
    assert.equal(okBody.data.assignment.assignedQuantity, 6);
    assert.equal(okBody.data.assignment.status, 'ASSIGNED');

    // Duplicate active assignment for same artisan on same batch -> 409
    const dupRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisan1._id.toString(),
        assignedQuantity: 2,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Over-assignment (5 when only 4 remain) -> 400
    const overRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisan2._id.toString(),
        assignedQuantity: 5,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(overRes.status, 400);

    // Inactive artisan -> 400
    const inactiveRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: inactiveArtisan._id.toString(),
        assignedQuantity: 2,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(inactiveRes.status, 400);

    // Cross-cluster artisan -> 403
    const crossRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisanB._id.toString(),
        assignedQuantity: 2,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(crossRes.status, 403);

    // Invalid batch ID -> 400 / nonexistent -> 404
    const badBatch = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: new mongoose.Types.ObjectId().toString(),
        artisan: artisan2._id.toString(),
        assignedQuantity: 2,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(badBatch.status, 404);
  });

  it('supports reassignment with preserved history and valid/invalid assignment transitions', async () => {
    const createRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisan1._id.toString(),
        assignedQuantity: 8,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    const oldId = (await createRes.json()).data.assignment._id;

    // Reassign to artisan2
    const reassignRes = await fetch(
      `${baseUrl}/api/production/assignments/${oldId}/reassign`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          newArtisan: artisan2._id.toString(),
          reason: 'Artisan 1 workload rebalanced',
        }),
      }
    );
    const reassignBody = await reassignRes.json();
    assert.equal(reassignRes.status, 200);
    assert.equal(reassignBody.data.assignment.artisan._id, artisan2._id.toString());
    assert.equal(reassignBody.data.assignment.reassignedFrom._id, oldId);

    const oldDoc = await ArtisanAssignment.findById(oldId);
    assert.equal(oldDoc.status, 'REASSIGNED');

    const newId = reassignBody.data.assignment._id;

    // Invalid transition ASSIGNED -> COMPLETED rejected (400)
    const badTrans = await fetch(`${baseUrl}/api/production/assignments/${newId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan2Token}`,
      },
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(badTrans.status, 400);

    // Artisan1 cannot update Artisan2's assignment -> 403
    const otherArtisan = await fetch(
      `${baseUrl}/api/production/assignments/${newId}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${artisan1Token}`,
        },
        body: JSON.stringify({ status: 'ACCEPTED' }),
      }
    );
    assert.equal(otherArtisan.status, 403);

    // Artisan2 transitions ACCEPTED -> IN_PROGRESS -> COMPLETED
    for (const status of ['ACCEPTED', 'IN_PROGRESS', 'COMPLETED']) {
      const res = await fetch(`${baseUrl}/api/production/assignments/${newId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${artisan2Token}`,
        },
        body: JSON.stringify({ status }),
      });
      assert.equal(res.status, 200);
    }
  });

  it('creates tasks, validates transitions, enforces artisan ownership, and prevents reopening completed tasks', async () => {
    const createTaskRes = await fetch(`${baseUrl}/api/production/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        taskName: 'Shell Sanding & Polishing',
        description: 'Smooth interior and apply natural polish',
        assignedArtisan: artisan1._id.toString(),
        sequenceOrder: 1,
        deadline: '2026-12-08T00:00:00.000Z',
      }),
    });
    const taskBody = await createTaskRes.json();
    assert.equal(createTaskRes.status, 201);
    assert.equal(taskBody.data.task.status, 'PENDING');
    const taskId = taskBody.data.task._id;

    // Artisan2 cannot update Artisan1's task -> 403
    const otherRes = await fetch(`${baseUrl}/api/production/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan2Token}`,
      },
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });
    assert.equal(otherRes.status, 403);

    // Artisan1 starts and completes task
    const startRes = await fetch(`${baseUrl}/api/production/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });
    assert.equal(startRes.status, 200);
    assert.ok((await startRes.json()).data.task.startedAt);

    const completeRes = await fetch(`${baseUrl}/api/production/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(completeRes.status, 200);
    assert.ok((await completeRes.json()).data.task.completedAt);

    // Completed task cannot be reopened -> 400
    const reopenRes = await fetch(`${baseUrl}/api/production/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });
    assert.equal(reopenRes.status, 400);
  });

  it('filters production lists by selected cluster and preserves manager isolation', async () => {
    const assignmentRes = await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        artisan: artisan1._id.toString(),
        assignedQuantity: 1,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });
    assert.equal(assignmentRes.status, 201);

    const taskRes = await fetch(`${baseUrl}/api/production/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        taskName: 'Cluster filter test',
        assignedArtisan: artisan1._id.toString(),
      }),
    });
    assert.equal(taskRes.status, 201);

    for (const resource of ['batches', 'assignments', 'tasks']) {
      const selectedCluster = await fetch(
        `${baseUrl}/api/production/${resource}?cluster=${clusterA._id}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal(selectedCluster.status, 200);
      assert.equal((await selectedCluster.json()).data[resource].length, 1);

      const otherCluster = await fetch(
        `${baseUrl}/api/production/${resource}?cluster=${clusterB._id}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal(otherCluster.status, 200);
      assert.equal((await otherCluster.json()).data[resource].length, 0);

      const managerDenied = await fetch(
        `${baseUrl}/api/production/${resource}?cluster=${clusterB._id}`,
        { headers: { Authorization: `Bearer ${managerAToken}` } }
      );
      assert.equal(managerDenied.status, 403);
    }
  });

  it('enforces RBAC for unauthenticated, Cluster Manager B, Finance Manager, and Quality Inspector', async () => {
    const unauth = await fetch(`${baseUrl}/api/production/tasks`);
    assert.equal(unauth.status, 401);

    // Manager B cannot create assignments/tasks in Cluster A -> 403
    const crossMgr = await fetch(`${baseUrl}/api/production/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerBToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchA._id.toString(),
        taskName: 'Cross Cluster Task',
      }),
    });
    assert.equal(crossMgr.status, 403);

    // Finance & Quality Inspector: read-only (GET 200, POST 403)
    for (const token of [financeToken, qualityToken]) {
      const readAssign = await fetch(`${baseUrl}/api/production/assignments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(readAssign.status, 200);

      const readTasks = await fetch(`${baseUrl}/api/production/tasks`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(readTasks.status, 200);

      const writeDenied = await fetch(`${baseUrl}/api/production/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          productionBatch: batchA._id.toString(),
          taskName: 'Blocked Task',
        }),
      });
      assert.equal(writeDenied.status, 403);
    }
  });
});
