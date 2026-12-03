import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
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
import {
  generateProductionBatchNumber,
  generateProductionPlanNumber,
} from '../src/models/productionPlanCounter.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_phase4_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Phase4@2026!';
const RUN_TAG = `M7P4_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 7 Phase 4 – Batch-Level Inventory Integration', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let artisanUser;
  let financeUser;
  let adminToken;
  let managerAToken;
  let artisanToken;
  let financeToken;
  let clusterA;
  let shellMaterial;
  let polishMaterial;
  let product;
  let recipe;
  let customer;
  let order;
  let plan;
  let batch1;
  let batch2;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      Inventory.init(),
      InventoryReservation.init(),
      ProductionPlan.init(),
      ProductionBatch.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
      ProductCategory.deleteMany({}),
      Customer.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [adminUser, managerA, artisanUser, financeUser] = await Promise.all([
      User.create({
        name: 'P4 Admin',
        email: `p4.admin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'P4 Manager A',
        email: `p4.managera.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'P4 Artisan',
        email: `p4.art.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'P4 Finance',
        email: `p4.fin.${RUN_TAG}@kaira.org`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      }),
    ]);

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    artisanToken = issueToken(artisanUser);
    financeToken = issueToken(financeUser);

    clusterA = await Cluster.create({
      clusterName: 'P4 Cluster A',
      clusterCode: `P4A-${RUN_TAG.slice(-5)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });

    shellMaterial = await RawMaterial.create({
      materialName: 'P4 Coconut Shell',
      materialCode: `P4SHL-${RUN_TAG.slice(-5)}`,
      unit: 'piece',
    });
    polishMaterial = await RawMaterial.create({
      materialName: 'P4 Natural Polish',
      materialCode: `P4POL-${RUN_TAG.slice(-5)}`,
      unit: 'ml',
    });

    const category = await ProductCategory.create({
      categoryName: 'P4 Cat',
      categoryCode: `P4C-${RUN_TAG.slice(-5)}`,
    });
    product = await Product.create({
      productName: 'P4 Bowl',
      productCode: `P4P-${RUN_TAG.slice(-5)}`,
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
        { rawMaterial: polishMaterial._id, quantityRequired: 10, unit: 'ml', wastagePercentage: 0 },
      ],
      createdBy: adminUser._id,
    });
    customer = await Customer.create({
      customerName: 'P4 Buyer',
      customerCode: `P4CU-${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
    ]);

    // Seed Inventory: 20 shells, 200 ml polish
    await Inventory.create([
      {
        cluster: clusterA._id,
        rawMaterial: shellMaterial._id,
        quantityOnHand: 20,
        reservedQuantity: 0,
        availableQuantity: 20,
        createdBy: adminUser._id,
      },
      {
        cluster: clusterA._id,
        rawMaterial: polishMaterial._id,
        quantityOnHand: 200,
        reservedQuantity: 0,
        availableQuantity: 200,
        createdBy: adminUser._id,
      },
    ]);

    // Confirmed order for 10 bowls (requires 10 shells, 100 ml polish)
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
            baseQuantity: 10,
            wastagePercentage: 0,
            wastageQuantity: 0,
            totalRequiredQuantity: 10,
          },
          {
            rawMaterialId: polishMaterial._id,
            materialName: polishMaterial.materialName,
            materialCode: polishMaterial.materialCode,
            unit: 'ml',
            baseQuantity: 100,
            wastagePercentage: 0,
            wastageQuantity: 0,
            totalRequiredQuantity: 100,
          },
        ],
      },
      createdBy: adminUser._id,
    });

    plan = await ProductionPlan.create({
      planNumber: await generateProductionPlanNumber(),
      order: order._id,
      cluster: clusterA._id,
      status: 'APPROVED',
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

    batch1 = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'ORIGINAL',
      productionPlan: plan._id,
      order: order._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 4,
      remainingQuantity: 4,
      scheduledStartDate: new Date('2026-12-05'),
      scheduledEndDate: new Date('2026-12-08'),
      status: 'READY',
      createdBy: adminUser._id,
    });

    batch2 = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'ORIGINAL',
      productionPlan: plan._id,
      order: order._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 6,
      remainingQuantity: 6,
      scheduledStartDate: new Date('2026-12-09'),
      scheduledEndDate: new Date('2026-12-12'),
      status: 'READY',
      createdBy: adminUser._id,
    });
  });

  after(async () => {
    await Promise.all([
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
      ProductCategory.deleteMany({}),
      Customer.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('allocates plan materials, enforces batch allocation limits, consumes Batch 1 & Batch 2 independently, and blocks duplicate consumption', async () => {
    // 1. Reserve materials at plan level
    const planAllocRes = await fetch(
      `${baseUrl}/api/production/plans/${plan._id}/allocate-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    const planAllocBody = await planAllocRes.json();
    assert.equal(planAllocRes.status, 200);
    assert.equal(planAllocBody.data.plan.status, 'MATERIALS_ALLOCATED');

    // 2. Allocate 4 shells + 40 ml polish to Batch 1
    const b1AllocRes = await fetch(
      `${baseUrl}/api/production/batches/${batch1._id}/allocate-materials`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          materialAllocations: [
            { rawMaterial: shellMaterial._id.toString(), unit: 'piece', allocatedQuantity: 4 },
            { rawMaterial: polishMaterial._id.toString(), unit: 'ml', allocatedQuantity: 40 },
          ],
        }),
      }
    );
    assert.equal(b1AllocRes.status, 200);

    // 3. Over-allocating Batch 2 (7 shells when only 6 remain unallocated) -> 400
    const overAllocRes = await fetch(
      `${baseUrl}/api/production/batches/${batch2._id}/allocate-materials`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          materialAllocations: [
            { rawMaterial: shellMaterial._id.toString(), unit: 'piece', allocatedQuantity: 7 },
          ],
        }),
      }
    );
    assert.equal(overAllocRes.status, 400);

    // Allocate 6 shells + 60 ml polish to Batch 2
    const b2AllocRes = await fetch(
      `${baseUrl}/api/production/batches/${batch2._id}/allocate-materials`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          materialAllocations: [
            { rawMaterial: shellMaterial._id.toString(), unit: 'piece', allocatedQuantity: 6 },
            { rawMaterial: polishMaterial._id.toString(), unit: 'ml', allocatedQuantity: 60 },
          ],
        }),
      }
    );
    assert.equal(b2AllocRes.status, 200);

    // 4. Consume Batch 1 ONLY -> PARTIALLY_CONSUMED (4 consumed, 6 remaining reserved)
    const consume1 = await fetch(
      `${baseUrl}/api/production/batches/${batch1._id}/consume-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    const consume1Body = await consume1.json();
    assert.equal(consume1.status, 200);
    assert.equal(consume1Body.data.batch.materialConsumed, true);

    const shellInvAfterB1 = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(shellInvAfterB1.quantityOnHand, 16);
    assert.equal(shellInvAfterB1.reservedQuantity, 6);
    assert.equal(shellInvAfterB1.availableQuantity, 10);

    const shellResvAfterB1 = await InventoryReservation.findOne({
      order: order._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(shellResvAfterB1.status, 'PARTIALLY_CONSUMED');
    assert.equal(shellResvAfterB1.consumedQuantity, 4);
    assert.equal(shellResvAfterB1.remainingReservedQuantity, 6);

    // 5. Duplicate consumption on Batch 1 -> 409
    const dupConsume1 = await fetch(
      `${baseUrl}/api/production/batches/${batch1._id}/consume-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    assert.equal(dupConsume1.status, 409);

    // 6. Consume Batch 2 -> CONSUMED (10 consumed, 0 remaining reserved)
    const consume2 = await fetch(
      `${baseUrl}/api/production/batches/${batch2._id}/consume-materials`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    assert.equal(consume2.status, 200);

    const shellResvAfterB2 = await InventoryReservation.findOne({
      order: order._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(shellResvAfterB2.status, 'CONSUMED');
    assert.equal(shellResvAfterB2.consumedQuantity, 10);
    assert.equal(shellResvAfterB2.remainingReservedQuantity, 0);

    // Verify InventoryMovement BATCH_CONSUMPTION entries
    const batch1Movs = await InventoryMovement.find({
      referenceType: 'BATCH_CONSUMPTION',
      referenceId: batch1._id,
    });
    assert.equal(batch1Movs.length, 2);
    assert.ok(batch1Movs.every((m) => m.movementType === 'ISSUE'));
  });

  it('prevents concurrent consumption on the same batch and releases only unconsumed remaining reservation on order cancellation', async () => {
    await fetch(`${baseUrl}/api/production/plans/${plan._id}/allocate-materials`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });

    await fetch(`${baseUrl}/api/production/batches/${batch1._id}/allocate-materials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        materialAllocations: [
          { rawMaterial: shellMaterial._id.toString(), unit: 'piece', allocatedQuantity: 4 },
        ],
      }),
    });

    // Concurrent consume requests on Batch 1 -> [200, 409]
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/production/batches/${batch1._id}/consume-materials`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }),
      fetch(`${baseUrl}/api/production/batches/${batch1._id}/consume-materials`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }),
    ]);
    assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);

    // Cancel order -> releases ONLY remaining 6 shells (not the 4 already consumed!)
    const cancelRes = await fetch(`${baseUrl}/api/orders/${order._id}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancellationReason: 'Partial production cancelled' }),
    });
    assert.equal(cancelRes.status, 200);

    const shellInvFinal = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(shellInvFinal.quantityOnHand, 16);
    assert.equal(shellInvFinal.reservedQuantity, 0);
    assert.equal(shellInvFinal.availableQuantity, 16);
  });

  it('enforces RBAC on plan allocation and batch consumption', async () => {
    for (const token of [artisanToken, financeToken]) {
      const allocDenied = await fetch(
        `${baseUrl}/api/production/plans/${plan._id}/allocate-materials`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      assert.equal(allocDenied.status, 403);

      const consumeDenied = await fetch(
        `${baseUrl}/api/production/batches/${batch1._id}/consume-materials`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      assert.equal(consumeDenied.status, 403);
    }
  });
});
