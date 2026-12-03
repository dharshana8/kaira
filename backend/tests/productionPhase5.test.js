import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAssignment } from '../src/models/artisanAssignment.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Inventory } from '../src/models/inventory.model.js';
import { InventoryMovement } from '../src/models/inventoryMovement.model.js';
import { InventoryReservation } from '../src/models/inventoryReservation.model.js';
import { Order } from '../src/models/order.model.js';
import { OrderCounter, generateOrderNumber } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionPlan } from '../src/models/productionPlan.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { ProductionTask } from '../src/models/productionTask.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_phase5_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Phase5@2026!';
const RUN_TAG = `M7P5_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 7 Phase 5 – Full Production API Integration', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let managerB;
  let artisanUser1;
  let financeUser;
  let qualityUser;
  let adminToken;
  let managerAToken;
  let managerBToken;
  let artisan1Token;
  let financeToken;
  let qualityToken;
  let clusterA;
  let artisan1;
  let shellMaterial;
  let product;
  let recipe;
  let customer;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      Inventory.init(),
      InventoryReservation.init(),
      ProductionPlan.init(),
      ProductionBatch.init(),
      ArtisanAssignment.init(),
      ProductionTask.init(),
      ProductionProgress.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
      ProductionProgress.deleteMany({}),
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
      ProductCategory.deleteMany({}),
      Customer.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [adminUser, managerA, managerB, artisanUser1, financeUser, qualityUser] =
      await Promise.all([
        User.create({
          name: 'P5 Admin',
          email: `p5.admin.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'SUPER_ADMIN',
        }),
        User.create({
          name: 'P5 Manager A',
          email: `p5.managera.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'P5 Manager B',
          email: `p5.managerb.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'P5 Artisan 1',
          email: `p5.art1.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        }),
        User.create({
          name: 'P5 Finance',
          email: `p5.fin.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'FINANCE_MANAGER',
        }),
        User.create({
          name: 'P5 Quality',
          email: `p5.qi.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'QUALITY_INSPECTOR',
        }),
      ]);

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);

    clusterA = await Cluster.create({
      clusterName: 'P5 Cluster A',
      clusterCode: `P5A-${RUN_TAG.slice(-5)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    artisan1 = await Artisan.create({
      user: artisanUser1._id,
      artisanCode: `P5A1-${RUN_TAG.slice(-5)}`,
      cluster: clusterA._id,
      phoneNumber: '9876543201',
      address: 'A1',
      employmentStatus: 'ACTIVE',
    });

    shellMaterial = await RawMaterial.create({
      materialName: 'P5 Coconut Shell',
      materialCode: `P5SHL-${RUN_TAG.slice(-5)}`,
      unit: 'piece',
    });
    const category = await ProductCategory.create({
      categoryName: 'P5 Cat',
      categoryCode: `P5C-${RUN_TAG.slice(-5)}`,
    });
    product = await Product.create({
      productName: 'P5 Bowl',
      productCode: `P5P-${RUN_TAG.slice(-5)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 200,
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
    recipe = await ProductRecipe.create({
      product: product._id,
      version: 1,
      materials: [
        { rawMaterial: shellMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 0 },
      ],
      createdBy: adminUser._id,
    });
    customer = await Customer.create({
      customerName: 'P5 Buyer',
      customerCode: `P5CU-${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
    ]);

    await Inventory.create({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
      quantityOnHand: 50,
      reservedQuantity: 0,
      availableQuantity: 50,
      createdBy: adminUser._id,
    });
  });

  after(async () => {
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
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

  async function createConfirmedOrder(quantity = 10) {
    const ord = await Order.create({
      orderNumber: await generateOrderNumber(),
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity,
          unit: 'piece',
          unitPrice: 200,
          discount: 0,
          taxPercentage: 0,
          subtotal: quantity * 200,
          taxAmount: 0,
          total: quantity * 200,
        },
      ],
      subtotal: quantity * 200,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: quantity * 200,
      materialPlanSnapshot: {
        generatedAt: new Date(),
        recipeSnapshots: [
          {
            product: product._id,
            productCode: product.productCode,
            recipeId: recipe._id,
            recipeVersion: 1,
          },
        ],
        requirements: [
          {
            rawMaterialId: shellMaterial._id,
            materialName: shellMaterial.materialName,
            materialCode: shellMaterial.materialCode,
            unit: 'piece',
            baseQuantity: quantity,
            wastagePercentage: 0,
            wastageQuantity: 0,
            totalRequiredQuantity: quantity,
          },
        ],
      },
      createdBy: adminUser._id,
    });
    return ord;
  }

  it('executes full E2E production workflow: Plan -> Reserve -> Batch -> Assign -> Task -> Start (Order PROCESSING) -> Consume -> Progress -> QC_PENDING (Order stays PROCESSING) -> Report', async () => {
    const order = await createConfirmedOrder(10);

    // 1. Create ProductionPlan
    const planRes = await fetch(`${baseUrl}/api/production/plans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        order: order._id.toString(),
        plannedStartDate: '2026-12-05T00:00:00.000Z',
        plannedEndDate: '2026-12-15T00:00:00.000Z',
        notes: 'Priority festival batch',
      }),
    });
    const planBody = await planRes.json();
    assert.equal(planRes.status, 201);
    const planId = planBody.data.plan._id;

    // 2. Approve Plan & Allocate Materials
    await fetch(`${baseUrl}/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'APPROVED' }),
    });

    const allocRes = await fetch(
      `${baseUrl}/api/production/plans/${planId}/allocate-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    assert.equal((await allocRes.json()).data.plan.status, 'MATERIALS_ALLOCATED');

    // 3. Create Batch (10 bowls, 10 shells allocated) -> READY
    const batchRes = await fetch(`${baseUrl}/api/production/batches`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 10,
        scheduledStartDate: '2026-12-05T00:00:00.000Z',
        scheduledEndDate: '2026-12-10T00:00:00.000Z',
        materialAllocations: [
          { rawMaterial: shellMaterial._id.toString(), unit: 'piece', allocatedQuantity: 10 },
        ],
      }),
    });
    const batchBody = await batchRes.json();
    assert.equal(batchRes.status, 201);
    const batchId = batchBody.data.batch._id;

    await fetch(`${baseUrl}/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'READY' }),
    });

    // 4. Assign Artisan & Create Task
    await fetch(`${baseUrl}/api/production/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchId,
        artisan: artisan1._id.toString(),
        assignedQuantity: 10,
        expectedCompletionDate: '2026-12-09T00:00:00.000Z',
      }),
    });

    await fetch(`${baseUrl}/api/production/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        productionBatch: batchId,
        taskName: 'Carving & Polishing',
        assignedArtisan: artisan1._id.toString(),
        sequenceOrder: 1,
      }),
    });

    // 5. Start Batch -> Order automatically transitions CONFIRMED -> PROCESSING
    const startRes = await fetch(`${baseUrl}/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });
    assert.equal(startRes.status, 200);
    assert.equal((await Order.findById(order._id)).status, 'PROCESSING');

    // 6. Consume Batch Materials
    const consumeRes = await fetch(
      `${baseUrl}/api/production/batches/${batchId}/consume-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    assert.equal(consumeRes.status, 200);

    // 7. Record Progress (10 good)
    const progRes = await fetch(`${baseUrl}/api/production/batches/${batchId}/progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisan1Token}`,
      },
      body: JSON.stringify({ goodQuantityDelta: 10, remarks: 'Completed all 10' }),
    });
    assert.equal(progRes.status, 201);

    // 8. Complete Production -> QC_PENDING (Order MUST stay PROCESSING, never auto-completed!)
    await fetch(`${baseUrl}/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'PRODUCTION_COMPLETED' }),
    });
    await fetch(`${baseUrl}/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'QC_PENDING' }),
    });

    assert.equal((await ProductionPlan.findById(planId)).status, 'QC_PENDING');
    assert.equal((await Order.findById(order._id)).status, 'PROCESSING');

    // Manual bypass of QC_APPROVED blocked (403)
    const bypassQc = await fetch(`${baseUrl}/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'QC_APPROVED' }),
    });
    assert.equal(bypassQc.status, 403);

    // 9. Production Summary Report (actual MongoDB aggregation)
    const reportRes = await fetch(`${baseUrl}/api/production/reports/summary`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    const reportBody = await reportRes.json();
    assert.equal(reportRes.status, 200);
    assert.equal(reportBody.data.totalPlans, 1);
    assert.equal(reportBody.data.totals.totalGoodQuantity, 10);
    assert.equal(reportBody.data.totals.totalRemainingQuantity, 0);
  });

  it('supports quantity revision with audit history, plan cancellation releasing reservations, and RBAC enforcement', async () => {
    const order = await createConfirmedOrder(8);
    const planRes = await fetch(`${baseUrl}/api/production/plans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        order: order._id.toString(),
        plannedStartDate: '2026-12-05T00:00:00.000Z',
        plannedEndDate: '2026-12-15T00:00:00.000Z',
      }),
    });
    const planId = (await planRes.json()).data.plan._id;

    // Revise quantity 8 -> 6 with reason
    const revRes = await fetch(
      `${baseUrl}/api/production/plans/${planId}/revise-quantity`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          product: product._id.toString(),
          revisedQuantity: 6,
          reason: 'Customer reduced order scope',
        }),
      }
    );
    const revBody = await revRes.json();
    assert.equal(revRes.status, 200);
    assert.equal(revBody.data.plan.items[0].revisedQuantity, 6);
    assert.equal(revBody.data.plan.quantityRevisionHistory.length, 1);

    // Approve & allocate materials, then cancel plan -> releases reservation
    await fetch(`${baseUrl}/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'APPROVED' }),
    });
    await fetch(`${baseUrl}/api/production/plans/${planId}/allocate-materials`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });

    const cancelRes = await fetch(`${baseUrl}/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        status: 'CANCELLED',
        cancellationReason: 'Order deferred',
      }),
    });
    assert.equal(cancelRes.status, 200);

    const invAfterCancel = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(invAfterCancel.reservedQuantity, 0);
    assert.equal(invAfterCancel.availableQuantity, 50);

    // Cross-cluster Manager B & Quality Inspector read-only checks
    const crossGet = await fetch(`${baseUrl}/api/production/plans/${planId}`, {
      headers: { Authorization: `Bearer ${managerBToken}` },
    });
    assert.equal(crossGet.status, 403);

    const qiReport = await fetch(`${baseUrl}/api/production/reports/summary`, {
      headers: { Authorization: `Bearer ${qualityToken}` },
    });
    assert.equal(qiReport.status, 200);
  });
});
