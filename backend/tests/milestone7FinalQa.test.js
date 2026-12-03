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
import { ProductionPlanCounter } from '../src/models/productionPlanCounter.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { ProductionTask } from '../src/models/productionTask.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_final_qa_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'QaAudit@2026!';
const RUN_TAG = `M7QA_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 7 Final QA Audit (Parts 2–6)', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let managerB;
  let artisanUser1;
  let artisanUser2;
  let qualityUser;
  let financeUser;
  let adminToken;
  let managerAToken;
  let managerBToken;
  let artisan1Token;
  let artisan2Token;
  let qualityToken;
  let financeToken;
  let clusterA;
  let clusterB;
  let artisan1;
  let artisan2;
  let shellMaterial;
  let product;
  let recipe;
  let customer;

  async function apiRequest(path, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  async function createConfirmedOrder({ quantity = 10, stock = 100 } = {}) {
    await Inventory.deleteMany({ cluster: clusterA._id, rawMaterial: shellMaterial._id });
    await Inventory.create({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
      quantityOnHand: stock,
      reservedQuantity: 0,
      availableQuantity: stock,
      reorderLevel: 5,
      createdBy: adminUser._id,
      updatedBy: adminUser._id,
    });

    const orderNumber = await generateOrderNumber();
    return Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          unit: product.unit,
          quantity,
          unitPrice: 500,
          discount: 0,
          taxPercentage: 0,
          subtotal: quantity * 500,
          taxAmount: 0,
          total: quantity * 500,
        },
      ],
      subtotal: quantity * 500,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: quantity * 500,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerA._id,
      materialPlanSnapshot: {
        generatedAt: new Date(),
        recipeSnapshots: [
          {
            product: product._id,
            productCode: product.productCode,
            recipeId: recipe._id,
            recipeVersion: recipe.version,
          },
        ],
        requirements: [
          {
            rawMaterialId: shellMaterial._id,
            materialName: shellMaterial.materialName,
            materialCode: shellMaterial.materialCode,
            unit: shellMaterial.unit,
            baseQuantity: quantity * 2,
            wastagePercentage: 0,
            wastageQuantity: 0,
            totalRequiredQuantity: quantity * 2,
          },
        ],
      },
      createdBy: managerA._id,
    });
  }

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.NODE_ENV = 'test';

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      ProductionPlanCounter.deleteMany({}),
      InventoryMovement.deleteMany({}),
      InventoryReservation.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      Customer.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      RawMaterial.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  beforeEach(async () => {
    await Promise.all([
      ProductionProgress.deleteMany({}),
      ProductionTask.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      ProductionPlanCounter.deleteMany({}),
      InventoryMovement.deleteMany({}),
      InventoryReservation.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      Customer.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      RawMaterial.deleteMany({}),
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
      qualityUser,
      financeUser,
    ] = await User.create([
      {
        name: 'QA Super Admin',
        email: `qa_admin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      },
      {
        name: 'QA Manager A',
        email: `qa_mgr_a_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'QA Manager B',
        email: `qa_mgr_b_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'QA Artisan 1',
        email: `qa_art1_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'QA Artisan 2',
        email: `qa_art2_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'QA Quality Inspector',
        email: `qa_qc_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'QUALITY_INSPECTOR',
      },
      {
        name: 'QA Finance Manager',
        email: `qa_fin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      },
    ]);

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    artisan2Token = issueToken(artisanUser2);
    qualityToken = issueToken(qualityUser);
    financeToken = issueToken(financeUser);

    [clusterA, clusterB] = await Cluster.create([
      {
        clusterName: 'QA Cluster Alpha',
        clusterCode: `QCA-${Date.now()}`,
        village: 'Pollachi',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        address: 'Addr Alpha',
        contactNumber: '9876543210',
        manager: managerA._id,
        createdBy: adminUser._id,
      },
      {
        clusterName: 'QA Cluster Beta',
        clusterCode: `QCB-${Date.now()}`,
        village: 'Madurai',
        district: 'Madurai',
        state: 'Tamil Nadu',
        address: 'Addr Beta',
        contactNumber: '9876543219',
        manager: managerB._id,
        createdBy: adminUser._id,
      },
    ]);

    [artisan1, artisan2] = await Artisan.create([
      {
        user: artisanUser1._id,
        cluster: clusterA._id,
        artisanCode: `QA-ART1-${Date.now()}`,
        phoneNumber: '9876543201',
        address: 'Artisan 1 Addr',
        skills: ['Coconut Carving'],
        employmentStatus: 'ACTIVE',
        createdBy: managerA._id,
      },
      {
        user: artisanUser2._id,
        cluster: clusterA._id,
        artisanCode: `QA-ART2-${Date.now()}`,
        phoneNumber: '9876543202',
        address: 'Artisan 2 Addr',
        skills: ['Polishing'],
        employmentStatus: 'ACTIVE',
        createdBy: managerA._id,
      },
    ]);

    shellMaterial = await RawMaterial.create({
      materialName: 'QA Coconut Shell',
      materialCode: `QRM-${Date.now()}`,
      unit: 'piece',
      reorderLevel: 5,
    });

    const category = await ProductCategory.create({
      categoryName: 'QA Bowls',
      categoryCode: `QCAT-${Date.now()}`,
    });

    product = await Product.create({
      productName: 'QA Shell Bowl',
      productCode: `QPRD-${Date.now()}`,
      category: category._id,
      unit: 'piece',
      basePrice: 300,
      sellingPrice: 500,
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });

    recipe = await ProductRecipe.create({
      product: product._id,
      version: 1,
      isActive: true,
      materials: [
        {
          rawMaterial: shellMaterial._id,
          quantityRequired: 2,
          unit: 'piece',
          wastagePercentage: 0,
        },
      ],
      createdBy: adminUser._id,
    });

    customer = await Customer.create({
      customerName: 'QA Eco Retail',
      customerCode: `QCUS-${Date.now()}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: managerA._id,
    });
  });

  it('PART 2: enforces Artisan RBAC, cross-cluster isolation, read-only roles, and JWT identity', async () => {
    const order = await createConfirmedOrder({ quantity: 10, stock: 100 });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerAToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-10',
      },
    });
    assert.equal(planRes.status, 201);
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'APPROVED' },
    });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 10,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-08',
      },
    });
    assert.equal(batchRes.status, 201);
    const batchId = batchRes.data.data.batch._id;

    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'READY' },
    });
    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'IN_PROGRESS' },
    });

    // Assign Artisan 1 (6 units) and Artisan 2 (4 units)
    const assign1Res = await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: batchId,
        artisan: artisan1._id.toString(),
        assignedQuantity: 6,
        expectedCompletionDate: '2026-12-07',
      },
    });
    assert.equal(assign1Res.status, 201);
    const assign1Id = assign1Res.data.data.assignment._id;

    const assign2Res = await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: batchId,
        artisan: artisan2._id.toString(),
        assignedQuantity: 4,
        expectedCompletionDate: '2026-12-07',
      },
    });
    assert.equal(assign2Res.status, 201);
    const assign2Id = assign2Res.data.data.assignment._id;

    // Tasks for Artisan 1 and Artisan 2
    const task1Res = await apiRequest('/api/production/tasks', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: batchId,
        taskName: 'Carve Bowls',
        assignedArtisan: artisan1._id.toString(),
        sequenceOrder: 1,
      },
    });
    assert.equal(task1Res.status, 201);
    const task1Id = task1Res.data.data.task._id;

    const task2Res = await apiRequest('/api/production/tasks', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: batchId,
        taskName: 'Polish Bowls',
        assignedArtisan: artisan2._id.toString(),
        sequenceOrder: 2,
      },
    });
    assert.equal(task2Res.status, 201);
    const task2Id = task2Res.data.data.task._id;

    // 1. Artisan 1 can access own assignment & task
    const a1List = await apiRequest('/api/production/assignments', { token: artisan1Token });
    assert.equal(a1List.status, 200);
    assert.equal(a1List.data.data.assignments.length, 1);
    assert.equal(a1List.data.data.assignments[0]._id, assign1Id);

    const t1List = await apiRequest('/api/production/tasks', { token: artisan1Token });
    assert.equal(t1List.status, 200);
    assert.equal(t1List.data.data.tasks.length, 1);
    assert.equal(t1List.data.data.tasks[0]._id, task1Id);

    // 2. Artisan 1 cannot access Artisan 2's assignment or task
    assert.equal(
      (await apiRequest(`/api/production/assignments/${assign2Id}`, { token: artisan1Token }))
        .status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/production/tasks/${task2Id}`, { token: artisan1Token })).status,
      403
    );

    // 3. Artisan 1 cannot update Artisan 2's assignment or task
    assert.equal(
      (
        await apiRequest(`/api/production/assignments/${assign2Id}/status`, {
          method: 'PATCH',
          token: artisan1Token,
          body: { status: 'ACCEPTED' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/production/tasks/${task2Id}/status`, {
          method: 'PATCH',
          token: artisan1Token,
          body: { status: 'IN_PROGRESS' },
        })
      ).status,
      403
    );

    // 4. Artisan cannot create assignments, plans, or batches
    assert.equal(
      (
        await apiRequest('/api/production/assignments', {
          method: 'POST',
          token: artisan1Token,
          body: {
            productionBatch: batchId,
            artisan: artisan1._id.toString(),
            assignedQuantity: 1,
            expectedCompletionDate: '2026-12-07',
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest('/api/production/batches', {
          method: 'POST',
          token: artisan1Token,
          body: {
            productionPlan: planId,
            product: product._id.toString(),
            plannedQuantity: 1,
            scheduledStartDate: '2026-12-02',
            scheduledEndDate: '2026-12-08',
          },
        })
      ).status,
      403
    );

    // 5. Artisan cannot manipulate batch ownership/status
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${batchId}`, {
          method: 'PUT',
          token: artisan1Token,
          body: { notes: 'Hijack' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${batchId}/status`, {
          method: 'PATCH',
          token: artisan1Token,
          body: { status: 'CANCELLED' },
        })
      ).status,
      403
    );

    // 6. Artisan cannot spoof artisanAssignment or recordedBy or cluster in progress/queries
    const spoofProgress = await apiRequest(`/api/production/batches/${batchId}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: {
        artisanAssignment: assign2Id,
        artisan: artisan2._id.toString(),
        recordedBy: managerA._id.toString(),
        goodQuantityDelta: 1,
      },
    });
    assert.equal(spoofProgress.status, 403);

    // Valid progress by Artisan 1 must attribute recordedBy & artisan to Artisan 1 from JWT
    const legitProgress = await apiRequest(`/api/production/batches/${batchId}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: {
        artisan: artisan2._id.toString(), // attempted spoof ignored
        recordedBy: managerA._id.toString(), // attempted spoof ignored
        goodQuantityDelta: 2,
      },
    });
    assert.equal(legitProgress.status, 201);
    assert.equal(legitProgress.data.data.progress.artisan._id, artisan1._id.toString());
    assert.equal(legitProgress.data.data.progress.recordedBy._id, artisanUser1._id.toString());

    // 7. Cluster Manager B cannot access Cluster A's production data
    assert.equal(
      (await apiRequest(`/api/production/plans/${planId}`, { token: managerBToken })).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/production/plans?cluster=${clusterA._id}`, {
          token: managerBToken,
        })
      ).status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/production/batches/${batchId}`, { token: managerBToken })).status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/production/assignments/${assign1Id}`, { token: managerBToken }))
        .status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/production/tasks/${task1Id}`, { token: managerBToken })).status,
      403
    );

    // 8. Quality Inspector & Finance Manager are read-only
    for (const roToken of [qualityToken, financeToken]) {
      assert.equal((await apiRequest('/api/production/plans', { token: roToken })).status, 200);
      assert.equal((await apiRequest('/api/production/batches', { token: roToken })).status, 200);
      assert.equal(
        (await apiRequest('/api/production/reports/summary', { token: roToken })).status,
        200
      );
      assert.equal(
        (
          await apiRequest(`/api/production/plans/${planId}/status`, {
            method: 'PATCH',
            token: roToken,
            body: { status: 'CANCELLED' },
          })
        ).status,
        403
      );
      assert.equal(
        (
          await apiRequest(`/api/production/batches/${batchId}/progress`, {
            method: 'POST',
            token: roToken,
            body: { goodQuantityDelta: 1 },
          })
        ).status,
        403
      );
    }

    // 9. Unauthenticated returns 401
    assert.equal((await apiRequest('/api/production/plans')).status, 401);

    // 10. Super Admin retains authorized access
    assert.equal(
      (await apiRequest(`/api/production/plans/${planId}`, { token: adminToken })).status,
      200
    );
  });

  it('PART 3: prevents duplicate concurrent consumption on same batch and audits competing batches', async () => {
    const order = await createConfirmedOrder({ quantity: 10, stock: 50 }); // requires 20 pcs
    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerAToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-10',
      },
    });
    const planId = planRes.data.data.plan._id;
    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'APPROVED' },
    });
    await apiRequest(`/api/production/plans/${planId}/allocate-materials`, {
      method: 'POST',
      token: managerAToken,
    });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
        materialAllocations: [{ rawMaterial: shellMaterial._id.toString(), allocatedQuantity: 10 }],
      },
    });
    assert.equal(batchRes.status, 201);
    const batch1Id = batchRes.data.data.batch._id;

    // Send 2 simultaneous consume-materials requests for the SAME batch
    const [c1, c2] = await Promise.all([
      apiRequest(`/api/production/batches/${batch1Id}/consume-materials`, {
        method: 'POST',
        token: managerAToken,
      }),
      apiRequest(`/api/production/batches/${batch1Id}/consume-materials`, {
        method: 'POST',
        token: managerAToken,
      }),
    ]);

    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    // Verify repeated request cannot consume again
    const c3 = await apiRequest(`/api/production/batches/${batch1Id}/consume-materials`, {
      method: 'POST',
      token: managerAToken,
    });
    assert.equal(c3.status, 409);

    // Verify InventoryMovement not duplicated and balances exact (stock 50, reserved 20 -> consumed 10 -> onHand 40, reserved 10, available 30)
    const movements = await InventoryMovement.find({
      referenceType: 'BATCH_CONSUMPTION',
      referenceId: batch1Id,
    });
    assert.equal(movements.length, 1);

    const inv = await Inventory.findOne({ cluster: clusterA._id, rawMaterial: shellMaterial._id });
    assert.equal(inv.quantityOnHand, 40);
    assert.equal(inv.reservedQuantity, 10);
    assert.equal(inv.availableQuantity, 30);

    const resDoc = await InventoryReservation.findOne({
      order: order._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(resDoc.consumedQuantity, 10);
    assert.equal(resDoc.remainingReservedQuantity, 10);
    assert.equal(resDoc.status, 'PARTIALLY_CONSUMED');
  });

  it('PART 4: verifies multi-batch plan completion, QC gate, order sync, rework/replacement rules, and duplicates', async () => {
    const order = await createConfirmedOrder({ quantity: 10, stock: 50 });
    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerAToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-10',
      },
    });
    const planId = planRes.data.data.plan._id;
    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'APPROVED' },
    });

    // Create 2 batches of 5 each
    const b1Res = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
      },
    });
    const b2Res = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
      },
    });
    const b1Id = b1Res.data.data.batch._id;
    const b2Id = b2Res.data.data.batch._id;

    // Assign Artisan 1 to both batches
    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: b1Id,
        artisan: artisan1._id.toString(),
        assignedQuantity: 5,
        expectedCompletionDate: '2026-12-05',
      },
    });
    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: b2Id,
        artisan: artisan1._id.toString(),
        assignedQuantity: 5,
        expectedCompletionDate: '2026-12-05',
      },
    });

    // Start both batches
    for (const id of [b1Id, b2Id]) {
      await apiRequest(`/api/production/batches/${id}/status`, {
        method: 'PATCH',
        token: managerAToken,
        body: { status: 'READY' },
      });
      await apiRequest(`/api/production/batches/${id}/status`, {
        method: 'PATCH',
        token: managerAToken,
        body: { status: 'IN_PROGRESS' },
      });
    }

    // Complete Batch 1 (4 good, 1 rejected)
    const prog1 = await apiRequest(`/api/production/batches/${b1Id}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: { goodQuantityDelta: 4, rejectedQuantityDelta: 1, submissionKey: 'b1-k1' },
    });
    assert.equal(prog1.status, 201);

    // Duplicate progress submission with same submissionKey -> 409
    const dupProg = await apiRequest(`/api/production/batches/${b1Id}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: { goodQuantityDelta: 1, submissionKey: 'b1-k1' },
    });
    assert.equal(dupProg.status, 409);

    await apiRequest(`/api/production/batches/${b1Id}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'PRODUCTION_COMPLETED' },
    });
    await apiRequest(`/api/production/batches/${b1Id}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'QC_PENDING' },
    });

    // Plan must NOT move to QC_PENDING prematurely
    let planCheck = await apiRequest(`/api/production/plans/${planId}`, { token: managerAToken });
    assert.equal(planCheck.data.data.plan.status, 'IN_PROGRESS');

    // Replacement batch on b2 (which has 0 rejected) is blocked -> 400
    const blockedReplace = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        batchType: 'REPLACEMENT',
        parentBatch: b2Id,
        plannedQuantity: 1,
        scheduledStartDate: '2026-12-03',
        scheduledEndDate: '2026-12-07',
      },
    });
    assert.equal(blockedReplace.status, 400);

    // Rework batch on b1 (which has 1 rejected) succeeds -> 201
    const reworkRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        batchType: 'REWORK',
        parentBatch: b1Id,
        plannedQuantity: 1,
        scheduledStartDate: '2026-12-03',
        scheduledEndDate: '2026-12-07',
      },
    });
    assert.equal(reworkRes.status, 201);
    const reworkId = reworkRes.data.data.batch._id;

    // Complete Batch 2 (5 good)
    await apiRequest(`/api/production/batches/${b2Id}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: { goodQuantityDelta: 5 },
    });
    await apiRequest(`/api/production/batches/${b2Id}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'PRODUCTION_COMPLETED' },
    });
    await apiRequest(`/api/production/batches/${b2Id}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'QC_PENDING' },
    });

    // Still 1 unit remaining on plan (total good = 9 / 10) and rework batch not QC_PENDING -> plan still IN_PROGRESS
    planCheck = await apiRequest(`/api/production/plans/${planId}`, { token: managerAToken });
    assert.equal(planCheck.data.data.plan.status, 'IN_PROGRESS');

    // Complete Rework batch (1 good) -> plan items fulfilled & all batches QC_PENDING -> Plan moves to QC_PENDING
    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionBatch: reworkId,
        artisan: artisan1._id.toString(),
        assignedQuantity: 1,
        expectedCompletionDate: '2026-12-07',
      },
    });
    await apiRequest(`/api/production/batches/${reworkId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'READY' },
    });
    await apiRequest(`/api/production/batches/${reworkId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'IN_PROGRESS' },
    });
    await apiRequest(`/api/production/batches/${reworkId}/progress`, {
      method: 'POST',
      token: artisan1Token,
      body: { goodQuantityDelta: 1, reworkedQuantityDelta: 1 },
    });
    await apiRequest(`/api/production/batches/${reworkId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'PRODUCTION_COMPLETED' },
    });
    await apiRequest(`/api/production/batches/${reworkId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'QC_PENDING' },
    });

    planCheck = await apiRequest(`/api/production/plans/${planId}`, { token: managerAToken });
    assert.equal(planCheck.data.data.plan.status, 'QC_PENDING');

    // Order must remain PROCESSING
    const orderDoc = await Order.findById(order._id);
    assert.equal(orderDoc.status, 'PROCESSING');

    // Production cannot set QC_APPROVED or REWORK_REQUIRED directly
    assert.equal(
      (
        await apiRequest(`/api/production/plans/${planId}/status`, {
          method: 'PATCH',
          token: managerAToken,
          body: { status: 'QC_APPROVED' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${b1Id}/status`, {
          method: 'PATCH',
          token: managerAToken,
          body: { status: 'QC_APPROVED' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${b1Id}/status`, {
          method: 'PATCH',
          token: managerAToken,
          body: { status: 'REWORK_REQUIRED' },
        })
      ).status,
      403
    );

    // Invalid status transition rejected -> 400
    assert.equal(
      (
        await apiRequest(`/api/production/plans/${planId}/status`, {
          method: 'PATCH',
          token: managerAToken,
          body: { status: 'DRAFT' },
        })
      ).status,
      400
    );
  });

  it('PART 5 & 6: verifies inventory integrity, double-release prevention, validation, and mass-assignment protection', async () => {
    // Invalid ObjectId -> 400
    assert.equal(
      (await apiRequest('/api/production/plans/not-an-id', { token: managerAToken })).status,
      400
    );

    const order = await createConfirmedOrder({ quantity: 10, stock: 30 }); // requires 20
    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerAToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-10',
      },
    });
    const planId = planRes.data.data.plan._id;

    // Mass-assignment protection on PUT /plans/:id -> 403
    assert.equal(
      (
        await apiRequest(`/api/production/plans/${planId}`, {
          method: 'PUT',
          token: managerAToken,
          body: { status: 'QC_APPROVED' },
        })
      ).status,
      403
    );

    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'APPROVED' },
    });
    await apiRequest(`/api/production/plans/${planId}/allocate-materials`, {
      method: 'POST',
      token: managerAToken,
    });

    // Over-allocation (> 20) blocked -> 400
    const overAllocBatch = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 10,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
        materialAllocations: [{ rawMaterial: shellMaterial._id.toString(), allocatedQuantity: 25 }],
      },
    });
    assert.equal(overAllocBatch.status, 400);

    // Cancel plan releases reservations cleanly; double cancel rejected -> 400
    const cancelRes = await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'CANCELLED', cancellationReason: 'Audit cancellation' },
    });
    assert.equal(cancelRes.status, 200);

    const invAfterCancel = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(invAfterCancel.reservedQuantity, 0);
    assert.equal(invAfterCancel.availableQuantity, 30);

    const doubleCancel = await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'CANCELLED' },
    });
    assert.equal(doubleCancel.status, 400);
  });

  it('PART 3b: tests simultaneous allocation and consumption competition across two different batches', async () => {
    const order = await createConfirmedOrder({ quantity: 10, stock: 50 }); // requires 20 pcs
    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerAToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-10',
      },
    });
    const planId = planRes.data.data.plan._id;
    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerAToken,
      body: { status: 'APPROVED' },
    });
    await apiRequest(`/api/production/plans/${planId}/allocate-materials`, {
      method: 'POST',
      token: managerAToken,
    });

    const b1Res = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
      },
    });
    const b2Res = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerAToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-02',
        scheduledEndDate: '2026-12-06',
      },
    });
    const b1Id = b1Res.data.data.batch._id;
    const b2Id = b2Res.data.data.batch._id;

    // Legitimately allocate 10 to Batch 1 and 10 to Batch 2 (total 20 = reserved 20)
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${b1Id}/allocate-materials`, {
          method: 'POST',
          token: managerAToken,
          body: {
            materialAllocations: [
              { rawMaterial: shellMaterial._id.toString(), allocatedQuantity: 10 },
            ],
          },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiRequest(`/api/production/batches/${b2Id}/allocate-materials`, {
          method: 'POST',
          token: managerAToken,
          body: {
            materialAllocations: [
              { rawMaterial: shellMaterial._id.toString(), allocatedQuantity: 10 },
            ],
          },
        })
      ).status,
      200
    );

    // Simultaneously consume Batch 1 (10) and Batch 2 (10)
    const [r1, r2] = await Promise.all([
      apiRequest(`/api/production/batches/${b1Id}/consume-materials`, {
        method: 'POST',
        token: managerAToken,
      }),
      apiRequest(`/api/production/batches/${b2Id}/consume-materials`, {
        method: 'POST',
        token: managerAToken,
      }),
    ]);

    // Check final inventory & reservation state
    const inv = await Inventory.findOne({ cluster: clusterA._id, rawMaterial: shellMaterial._id });
    const resDoc = await InventoryReservation.findOne({
      order: order._id,
      rawMaterial: shellMaterial._id,
    });
    const movements = await InventoryMovement.find({
      referenceType: 'BATCH_CONSUMPTION',
      referenceId: { $in: [b1Id, b2Id] },
    });

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(movements.length, 2);
    assert.equal(inv.quantityOnHand, 30, `Expected quantityOnHand=30, got ${inv.quantityOnHand}`);
    assert.equal(inv.reservedQuantity, 0, `Expected reservedQuantity=0, got ${inv.reservedQuantity}`);
    assert.equal(
      resDoc.remainingReservedQuantity,
      0,
      `Expected remainingReservedQuantity=0, got ${resDoc.remainingReservedQuantity}`
    );
  });
});
