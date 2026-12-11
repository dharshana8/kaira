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
import { Order } from '../src/models/order.model.js';
import { OrderCounter, generateOrderNumber } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionPlan } from '../src/models/productionPlan.model.js';
import { ProductionPlanCounter } from '../src/models/productionPlanCounter.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { QCInspection } from '../src/models/qcInspection.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_qc_inspection_test';
const TEST_JWT_SECRET = 'kaira-test-qci-secret-key-32charslongkey';
const VALID_PASSWORD = 'QcInspect@2026!';
const RUN_TAG = `QCI_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('QC Inspection History Tests', () => {
  let server;
  let baseUrl;
  let adminUser, managerUser, financeUser, qualityUser, artisanUser;
  let adminToken, managerToken, financeToken, qualityToken, artisanToken;
  let clusterA;
  let artisan1;
  let shellMaterial, product, customer;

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

  /**
   * Advances a batch through the full workflow to QC_PENDING.
   */
  async function bringBatchToQcPending(planId, batchId) {
    // Start batch
    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'READY' },
    });
    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'IN_PROGRESS' },
    });

    // Record progress
    await apiRequest(`/api/production/batches/${batchId}/progress`, {
      method: 'POST',
      token: artisanToken,
      body: { goodQuantityDelta: 5, rejectedQuantityDelta: 1 },
    });

    // Complete
    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'PRODUCTION_COMPLETED' },
    });
    await apiRequest(`/api/production/batches/${batchId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'QC_PENDING' },
    });
  }

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      QCInspection.init(),
      ProductionPlan.init(),
      ProductionBatch.init(),
      ArtisanAssignment.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      QCInspection.deleteMany({}),
      ProductionProgress.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      ProductionPlanCounter.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      RawMaterial.deleteMany({}),
      Customer.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  beforeEach(async () => {
    await Promise.all([
      QCInspection.deleteMany({}),
      ProductionProgress.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      ProductionPlanCounter.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      RawMaterial.deleteMany({}),
      Customer.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [adminUser, managerUser, financeUser, qualityUser, artisanUser] = await User.create([
      {
        name: 'QCI Admin',
        email: `qci.admin.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      },
      {
        name: 'QCI Manager',
        email: `qci.mgr.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'QCI Finance',
        email: `qci.fin.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      },
      {
        name: 'QCI Quality',
        email: `qci.qi.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'QUALITY_INSPECTOR',
      },
      {
        name: 'QCI Artisan',
        email: `qci.art.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
    ]);

    adminToken = issueToken(adminUser);
    managerToken = issueToken(managerUser);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);
    artisanToken = issueToken(artisanUser);

    clusterA = await Cluster.create({
      clusterName: 'QCI Cluster A',
      clusterCode: `QCIA${RUN_TAG.slice(-6)}`,
      village: 'Village1',
      district: 'District1',
      state: 'Tamil Nadu',
      address: '1 QCI Village Road',
      manager: managerUser._id,
      contactNumber: '9876543210',
    });

    artisan1 = await Artisan.create({
      user: artisanUser._id,
      cluster: clusterA._id,
      artisanCode: `QCIA1${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543201',
      address: 'Artisan 1 Addr',
      employmentStatus: 'ACTIVE',
    });

    shellMaterial = await RawMaterial.create({
      materialName: 'QCI Shell',
      materialCode: `QCISHL${RUN_TAG.slice(-5)}`,
      unit: 'piece',
    });

    const category = await ProductCategory.create({
      categoryName: 'QCI Cat',
      categoryCode: `QCICAT${RUN_TAG.slice(-5)}`,
    });

    product = await Product.create({
      productName: 'QCI Bowl',
      productCode: `QCIPRD${RUN_TAG.slice(-5)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 200,
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });

    await ProductRecipe.create({
      product: product._id,
      version: 1,
      isActive: true,
      materials: [
        { rawMaterial: shellMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 0 },
      ],
      createdBy: adminUser._id,
    });

    customer = await Customer.create({
      customerName: 'QCI Buyer',
      customerCode: `QCICUS${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: adminUser._id,
    });

    await Inventory.create({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
      quantityOnHand: 100,
      reservedQuantity: 0,
      availableQuantity: 100,
      reorderLevel: 5,
      createdBy: adminUser._id,
      updatedBy: adminUser._id,
    });
  });

  async function createBatchAtQcPending() {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity: 6,
          unit: 'piece',
          unitPrice: 200,
          discount: 0,
          taxPercentage: 0,
          subtotal: 1200,
          taxAmount: 0,
          total: 1200,
        },
      ],
      subtotal: 1200,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1200,
      materialPlanSnapshot: {
        generatedAt: new Date(),
        recipeSnapshots: [{ product: product._id, productCode: product.productCode, recipeId: product._id, recipeVersion: 1 }],
        requirements: [{ rawMaterialId: shellMaterial._id, materialName: 'QCI Shell', materialCode: shellMaterial.materialCode, unit: 'piece', baseQuantity: 6, wastagePercentage: 0, wastageQuantity: 0, totalRequiredQuantity: 6 }],
      },
      createdBy: adminUser._id,
    });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-15',
      },
    });
    assert.equal(planRes.status, 201);
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'APPROVED' },
    });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 6,
        scheduledStartDate: '2026-12-01',
        scheduledEndDate: '2026-12-10',
      },
    });
    assert.equal(batchRes.status, 201);
    const batchId = batchRes.data.data.batch._id;

    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerToken,
      body: {
        productionBatch: batchId,
        artisan: artisan1._id.toString(),
        assignedQuantity: 6,
        expectedCompletionDate: '2026-12-08',
      },
    });

    await bringBatchToQcPending(planId, batchId);

    return { planId, batchId, orderId: order._id.toString() };
  }

  it('1. Create QC inspection for a QC_PENDING batch', async () => {
    const { batchId } = await createBatchAtQcPending();

    const inspRes = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 4,
        rejectedQuantity: 1,
        reworkedQuantity: 0,
        decision: 'REWORK_REQUIRED',
        remarks: 'One item has surface defects.',
        defectDetails: [
          { defectType: 'Surface Scratch', affectedQuantity: 1, severity: 'MINOR' },
        ],
      },
    });

    assert.equal(inspRes.status, 201);
    const inspection = inspRes.data.data.inspection;
    assert.ok(inspection._id);
    assert.ok(inspection.inspectionNumber.startsWith('KAIRA-QCI-'));
    assert.equal(inspection.inspectedQuantity, 5);
    assert.equal(inspection.acceptedQuantity, 4);
    assert.equal(inspection.rejectedQuantity, 1);
    assert.equal(inspection.decision, 'REWORK_REQUIRED');
    assert.equal(inspection.defectDetails.length, 1);
    assert.ok(inspection.inspector);
  });

  it('2. Inspection history is preserved on reinspection (no overwrite)', async () => {
    const { batchId } = await createBatchAtQcPending();

    // First inspection
    const insp1 = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 3,
        rejectedQuantity: 2,
        decision: 'REWORK_REQUIRED',
        remarks: 'Two defective items.',
      },
    });
    assert.equal(insp1.status, 201);

    // The batch is now REWORK_REQUIRED after QC decision — but status transitions
    // are managed separately via the qc/batches/:id/reject route.
    // We test the history API: even if batch is reinspected, old records persist.
    const insp2 = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
        decision: 'APPROVED',
        remarks: 'All items passed after rework.',
      },
    });
    assert.equal(insp2.status, 201);

    // Fetch batch inspection history
    const histRes = await apiRequest(`/api/quality-control/batches/${batchId}/inspections`, {
      token: qualityToken,
    });
    assert.equal(histRes.status, 200);
    // Both inspections are preserved
    assert.equal(histRes.data.data.inspections.length, 2);
  });

  it('3. Get inspection by ID', async () => {
    const { batchId } = await createBatchAtQcPending();

    const createRes = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 6,
        acceptedQuantity: 6,
        rejectedQuantity: 0,
        decision: 'APPROVED',
        remarks: 'All good.',
      },
    });
    const inspectionId = createRes.data.data.inspection._id;

    const getRes = await apiRequest(`/api/quality-control/inspections/${inspectionId}`, {
      token: qualityToken,
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.data.data.inspection._id, inspectionId);
    assert.equal(getRes.data.data.inspection.decision, 'APPROVED');
  });

  it('4. Filter inspection history by batch', async () => {
    const batch1 = await createBatchAtQcPending();
    const batch2 = await createBatchAtQcPending();

    // Inspect batch1 twice
    await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batch1.batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });
    await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batch1.batchId,
        inspectedQuantity: 1,
        acceptedQuantity: 1,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });

    // Inspect batch2 once
    await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batch2.batchId,
        inspectedQuantity: 6,
        acceptedQuantity: 6,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });

    // Filter by batch1
    const histRes = await apiRequest(
      `/api/quality-control/inspections?batch=${batch1.batchId}`,
      { token: qualityToken }
    );
    assert.equal(histRes.status, 200);
    assert.equal(histRes.data.data.inspections.length, 2);
    for (const insp of histRes.data.data.inspections) {
      assert.equal(insp.productionBatch.batchNumber || insp.productionBatch._id, insp.productionBatch.batchNumber || batch1.batchId);
    }
  });

  it('5. Quantity validation — sum cannot exceed inspected', async () => {
    const { batchId } = await createBatchAtQcPending();

    const invalidRes = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 4,
        rejectedQuantity: 3, // 4+3 > 5
        decision: 'REWORK_REQUIRED',
      },
    });

    assert.equal(invalidRes.status, 400);
    assert.ok(
      invalidRes.data.message.includes('cannot exceed inspectedQuantity') ||
      invalidRes.data.message.includes('inspectedQuantity')
    );
  });

  it('6. Only QC-eligible batches can be inspected', async () => {
    // Create a batch but do NOT advance it to QC_PENDING
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity: 5,
          unit: 'piece',
          unitPrice: 200,
          discount: 0,
          taxPercentage: 0,
          subtotal: 1000,
          taxAmount: 0,
          total: 1000,
        },
      ],
      subtotal: 1000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1000,
      materialPlanSnapshot: {
        generatedAt: new Date(),
        recipeSnapshots: [{ product: product._id, productCode: product.productCode, recipeId: product._id, recipeVersion: 1 }],
        requirements: [{ rawMaterialId: shellMaterial._id, materialName: 'QCI Shell', materialCode: shellMaterial.materialCode, unit: 'piece', baseQuantity: 5, wastagePercentage: 0, wastageQuantity: 0, totalRequiredQuantity: 5 }],
      },
      createdBy: adminUser._id,
    });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerToken,
      body: {
        order: order._id.toString(),
        plannedStartDate: '2026-12-01',
        plannedEndDate: '2026-12-15',
      },
    });
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, {
      method: 'PATCH',
      token: managerToken,
      body: { status: 'APPROVED' },
    });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerToken,
      body: {
        productionPlan: planId,
        product: product._id.toString(),
        plannedQuantity: 5,
        scheduledStartDate: '2026-12-01',
        scheduledEndDate: '2026-12-10',
      },
    });
    const batchId = batchRes.data.data.batch._id;
    // Batch is in PLANNED state — not QC_PENDING

    const invalidRes = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });

    assert.equal(invalidRes.status, 400);
    assert.ok(invalidRes.data.message.includes('PLANNED') || invalidRes.data.message.includes('QC_PENDING'));
  });

  it('7. Finance Manager can read inspection history (read-only)', async () => {
    const { batchId } = await createBatchAtQcPending();

    await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: qualityToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });

    // Finance can read
    const listRes = await apiRequest('/api/quality-control/inspections', {
      token: financeToken,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.data.inspections.length, 1);

    // Finance cannot write
    const writeRes = await apiRequest('/api/quality-control/inspections', {
      method: 'POST',
      token: financeToken,
      body: {
        productionBatch: batchId,
        inspectedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
        decision: 'APPROVED',
      },
    });
    assert.equal(writeRes.status, 403);
  });

  it('8. Plan approval is blocked until every batch passes QC', async () => {
    const { planId, orderId } = await createBatchAtQcPending();
    const response = await apiRequest(`/api/quality-control/plans/${planId}/approve`, {
      method: 'PATCH',
      token: qualityToken,
    });

    assert.equal(response.status, 409, JSON.stringify(response.data));
    assert.match(response.data.message, /All production batches must be QC-approved/);
    assert.equal((await Order.findById(orderId)).status, 'PROCESSING');
  });
});
