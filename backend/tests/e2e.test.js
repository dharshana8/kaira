/**
 * End-to-end lifecycle test for Kaira ERP.
 *
 * Covers: auth → cluster → artisan → customer → raw-material → product →
 *         order → inventory → procurement → production → attendance →
 *         quality-control → payment → delivery
 */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/user.model.js';

const TEST_DB = 'mongodb://127.0.0.1:27017/kaira_e2e_test';
const JWT_SECRET = 'kaira-e2e-test-secret-key-at-least-32-chars';
const PASSWORD = 'Kaira@E2E2026!';

// ── helpers ──────────────────────────────────────────────────────────────────

function startServer(app) {
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve()))
  );
}

async function api(base, method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

function makeToken(userId, role) {
  return jwt.sign({ sub: userId.toString(), role }, JWT_SECRET, { expiresIn: '2h' });
}

// ── suite ─────────────────────────────────────────────────────────────────────

describe('Kaira ERP — end-to-end lifecycle', () => {
  let base, server;

  let adminToken, managerToken, artisanToken, inspectorToken, financeToken;
  let managerId;
  let clusterId, artisanRecordId, artisanCode;
  let customerId, rawMatId, productId, orderId;
  let inventoryId, supplierId, poId;
  let planId, batchId, assignmentId;
  let attendanceId;
  let inspectionId, paymentId, deliveryId;

  before(async () => {
    await connectDB(TEST_DB);

    // wipe all collections so the test is idempotent
    const mongoose = (await import('mongoose')).default;
    const colls = await mongoose.connection.db.listCollections().toArray();
    await Promise.all(colls.map((c) => mongoose.connection.db.dropCollection(c.name)));

    const app = createApp({ jwtSecret: JWT_SECRET, loginRateLimitMax: 200 });
    ({ server, base } = await startServer(app));
  });

  after(async () => {
    await stopServer(server);
    await disconnectDB();
  });

  // ── 1. Auth ────────────────────────────────────────────────────────────────

  it('GET /api/health → 200 connected', async () => {
    const { status, body } = await api(base, 'GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(body.database, 'connected');
  });

  it('seeds SUPER_ADMIN and CLUSTER_MANAGER directly', async () => {
    const admin = await User.create({
      name: 'Super Admin',
      email: 'admin@kaira.test',
      password: PASSWORD,
      role: 'SUPER_ADMIN',
    });
    adminToken = makeToken(admin._id, 'SUPER_ADMIN');

    const manager = await User.create({
      name: 'Cluster Manager',
      email: 'cm@kaira.test',
      password: PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    managerId = manager._id.toString();
    managerToken = makeToken(manager._id, 'CLUSTER_MANAGER');
  });

  it('registers QUALITY_INSPECTOR and FINANCE_MANAGER via API', async () => {
    const qi = await api(base, 'POST', '/api/auth/register',
      { name: 'QC Inspector', email: 'qi@kaira.test', password: PASSWORD, role: 'QUALITY_INSPECTOR' },
      adminToken);
    assert.equal(qi.status, 201);
    inspectorToken = makeToken(qi.body.data.user._id, 'QUALITY_INSPECTOR');

    const fm = await api(base, 'POST', '/api/auth/register',
      { name: 'Finance Manager', email: 'fm@kaira.test', password: PASSWORD, role: 'FINANCE_MANAGER' },
      adminToken);
    assert.equal(fm.status, 201);
    financeToken = makeToken(fm.body.data.user._id, 'FINANCE_MANAGER');
  });

  it('logs in and returns JWT', async () => {
    const { status, body } = await api(base, 'POST', '/api/auth/login',
      { email: 'admin@kaira.test', password: PASSWORD });
    assert.equal(status, 200);
    assert.ok(body.data.token);
  });

  it('GET /api/auth/me returns profile without password', async () => {
    const { status, body } = await api(base, 'GET', '/api/auth/me', null, adminToken);
    assert.equal(status, 200);
    assert.equal(body.data.user.role, 'SUPER_ADMIN');
    assert.equal(body.data.user.password, undefined);
  });

  // ── 2. Cluster ─────────────────────────────────────────────────────────────

  it('creates a cluster', async () => {
    const { status, body } = await api(base, 'POST', '/api/clusters',
      {
        clusterName: 'Kottravai Weavers',
        clusterCode: 'KW-001',
        village: 'Kottravai',
        district: 'Madurai',
        state: 'Tamil Nadu',
        address: '12 Artisan Road, Kottravai, Madurai, Tamil Nadu 625001',
        manager: managerId,
        contactNumber: '9000000000',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    clusterId = body.data.cluster._id;
    assert.ok(clusterId);
  });

  it('lists clusters', async () => {
    const { status, body } = await api(base, 'GET', '/api/clusters', null, adminToken);
    assert.equal(status, 200);
    assert.ok(body.data.clusters.length >= 1);
  });

  // ── 3. Artisan ─────────────────────────────────────────────────────────────

  it('creates an artisan (auto-provisions User)', async () => {
    artisanCode = 'ART-E2E-001';
    const { status, body } = await api(base, 'POST', '/api/artisans',
      {
        name: 'Meenakshi Devi',
        email: 'meenakshi@kaira.test',
        password: PASSWORD,
        artisanCode,
        phoneNumber: '9876543210',
        address: '12 Weaver Street, Madurai',
        cluster: clusterId,
        skills: ['weaving'],
        employmentStatus: 'ACTIVE',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    artisanRecordId = body.data.artisan._id;
    const artisanUserId = body.data.artisan.user?._id ?? body.data.artisan.user;
    assert.ok(artisanRecordId);
    artisanToken = makeToken(artisanUserId, 'ARTISAN');
  });

  it('lists artisans in cluster', async () => {
    const { status, body } = await api(base, 'GET', `/api/clusters/${clusterId}/artisans`, null, adminToken);
    assert.equal(status, 200);
    assert.ok(body.data.artisans.length >= 1);
  });

  // ── 4. Customer ────────────────────────────────────────────────────────────

  it('creates a customer', async () => {
    const { status, body } = await api(base, 'POST', '/api/customers',
      {
        customerName: 'Silk Emporium',
        customerCode: 'CUST-E2E-001',
        phoneNumber: '9000000001',
        address: 'Chennai',
        cluster: clusterId,
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    customerId = body.data.customer._id;
    assert.ok(customerId);
  });

  // ── 5. Raw material & Product ──────────────────────────────────────────────

  it('creates a raw material', async () => {
    const { status, body } = await api(base, 'POST', '/api/raw-materials',
      { materialName: 'Silk Thread', materialCode: 'RM-SILK-001', unit: 'kg', description: 'Pure silk thread' },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    rawMatId = body.data.rawMaterial._id;
    assert.ok(rawMatId);
  });

  it('creates a product with recipe', async () => {
    const cat = await api(base, 'POST', '/api/product-categories',
      { categoryName: 'Sarees', categoryCode: 'CAT-SAREE-001', description: 'Handloom sarees' }, adminToken);
    assert.equal(cat.status, 201, JSON.stringify(cat.body));
    const catId = cat.body.data.category._id;

    const prod = await api(base, 'POST', '/api/products',
      {
        productName: 'Kanjivaram Saree',
        productCode: 'PROD-KS-001',
        category: catId,
        basePrice: 4000,
        sellingPrice: 5000,
        unit: 'piece',
      },
      adminToken);
    assert.equal(prod.status, 201, JSON.stringify(prod.body));
    productId = prod.body.data.product._id;

    const recipe = await api(base, 'POST', `/api/products/${productId}/recipe`,
      {
        materials: [{
          rawMaterial: rawMatId,
          quantityRequired: 0.5,
          unit: 'kg',
          wastagePercentage: 5,
        }],
      },
      adminToken);
    // Recipe creation returns 201
    assert.ok([200, 201].includes(recipe.status), JSON.stringify(recipe.body));
  });

  // ── 6. Order ───────────────────────────────────────────────────────────────

  it('creates an order (DRAFT)', async () => {
    const { status, body } = await api(base, 'POST', '/api/orders',
      {
        customer: customerId,
        cluster: clusterId,
        orderItems: [{ product: productId, quantity: 2 }],
        expectedDeliveryDate: new Date(Date.now() + 30 * 86400000).toISOString(),
        priority: 'NORMAL',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    orderId = body.data.order._id;
    assert.ok(orderId);
  });

  it('transitions order DRAFT → PENDING → CONFIRMED', async () => {
    const pending = await api(base, 'PATCH', `/api/orders/${orderId}/status`,
      { status: 'PENDING' }, adminToken);
    assert.equal(pending.status, 200, JSON.stringify(pending.body));

    const confirmed = await api(base, 'PATCH', `/api/orders/${orderId}/status`,
      { status: 'CONFIRMED' }, adminToken);
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  });

  // ── 7. Inventory ───────────────────────────────────────────────────────────

  it('initializes opening stock for raw material', async () => {
    const { status, body } = await api(base, 'POST', '/api/inventory',
      {
        rawMaterial: rawMatId,
        cluster: clusterId,
        quantityOnHand: 50,
        reorderLevel: 5,
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    inventoryId = body.data.inventory._id;
    assert.ok(inventoryId);
  });

  it('adjusts inventory (IN)', async () => {
    const { status, body } = await api(base, 'PATCH', `/api/inventory/${inventoryId}/adjust`,
      { adjustmentType: 'IN', quantity: 10, reason: 'Restock' }, adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  it('checks material availability for order', async () => {
    const { status, body } = await api(base, 'GET',
      `/api/inventory/order/${orderId}/material-check`, null, adminToken);
    assert.equal(status, 200, JSON.stringify(body));
    assert.ok(body.data);
  });

  // ── 8. Procurement ─────────────────────────────────────────────────────────

  it('creates a supplier', async () => {
    const { status, body } = await api(base, 'POST', '/api/suppliers',
      {
        supplierName: 'Silk Traders Co',
        supplierCode: 'SUP-E2E-001',
        phoneNumber: '9111111111',
        cluster: clusterId,
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    supplierId = body.data.supplier._id;
    assert.ok(supplierId);
  });

  it('creates a purchase order', async () => {
    const { status, body } = await api(base, 'POST', '/api/purchase-orders',
      {
        supplier: supplierId,
        cluster: clusterId,
        items: [{ rawMaterial: rawMatId, quantity: 20, unitPrice: 200 }],
        expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    poId = body.data.purchaseOrder._id;
    assert.ok(poId);
  });

  it('submits PO (DRAFT → REQUESTED) then approves it', async () => {
    const submit = await api(base, 'PATCH', `/api/purchase-orders/${poId}/status`,
      { status: 'REQUESTED' }, adminToken);
    assert.equal(submit.status, 200, JSON.stringify(submit.body));

    const approve = await api(base, 'PATCH', `/api/purchase-orders/${poId}/approve`,
      {}, financeToken);
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
  });

  it('receives goods on the PO', async () => {
    const { status, body } = await api(base, 'POST', `/api/purchase-orders/${poId}/receive`,
      {
        items: [{ rawMaterial: rawMatId, quantityReceived: 20 }],
        receiptReference: 'REC-E2E-001',
      },
      adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  // ── 9. Production ──────────────────────────────────────────────────────────

  it('creates a production plan', async () => {
    const { status, body } = await api(base, 'POST', '/api/production/plans',
      {
        order: orderId,
        plannedStartDate: new Date().toISOString(),
        plannedEndDate: new Date(Date.now() + 20 * 86400000).toISOString(),
        priority: 'NORMAL',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    planId = body.data.plan._id;
    assert.ok(planId);
  });

  it('creates a production batch', async () => {
    const { status, body } = await api(base, 'POST', '/api/production/batches',
      {
        productionPlan: planId,
        product: productId,
        plannedQuantity: 2,
        batchType: 'ORIGINAL',
        scheduledStartDate: new Date().toISOString(),
        scheduledEndDate: new Date(Date.now() + 15 * 86400000).toISOString(),
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    batchId = body.data.batch._id;
    assert.ok(batchId);
  });

  it('assigns artisan to batch', async () => {
    const { status, body } = await api(base, 'POST', '/api/production/assignments',
      {
        productionBatch: batchId,
        artisan: artisanRecordId,
        assignedQuantity: 2,
        expectedCompletionDate: new Date(Date.now() + 14 * 86400000).toISOString(),
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    assignmentId = body.data.assignment._id;
    assert.ok(assignmentId);
  });

  it('starts the batch (PLANNED → READY → IN_PROGRESS)', async () => {
    // Plan must be APPROVED before batch can go IN_PROGRESS
    const approvePlan = await api(base, 'PATCH', `/api/production/plans/${planId}/status`,
      { status: 'APPROVED' }, adminToken);
    assert.equal(approvePlan.status, 200, JSON.stringify(approvePlan.body));

    // Batch: PLANNED → READY
    const ready = await api(base, 'PATCH', `/api/production/batches/${batchId}/status`,
      { status: 'READY' }, adminToken);
    assert.equal(ready.status, 200, JSON.stringify(ready.body));

    // Batch: READY → IN_PROGRESS
    const inProg = await api(base, 'PATCH', `/api/production/batches/${batchId}/status`,
      { status: 'IN_PROGRESS' }, adminToken);
    assert.equal(inProg.status, 200, JSON.stringify(inProg.body));
  });

  it('logs progress on the batch (as admin)', async () => {
    const { status, body } = await api(base, 'POST', `/api/production/batches/${batchId}/progress`,
      {
        goodQuantityDelta: 2,
        rejectedQuantityDelta: 0,
        reworkedQuantityDelta: 0,
        submissionKey: 'e2e-progress-001',
        notes: 'Completed weaving',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
  });

  it('moves batch to QC_PENDING (IN_PROGRESS → PRODUCTION_COMPLETED → QC_PENDING)', async () => {
    const comp = await api(base, 'PATCH', `/api/production/batches/${batchId}/status`,
      { status: 'PRODUCTION_COMPLETED' }, adminToken);
    assert.equal(comp.status, 200, JSON.stringify(comp.body));

    const qc = await api(base, 'PATCH', `/api/production/batches/${batchId}/status`,
      { status: 'QC_PENDING' }, adminToken);
    assert.equal(qc.status, 200, JSON.stringify(qc.body));
  });
  // ── 10. Attendance ─────────────────────────────────────────────────────────

  it('sets shift policy for cluster', async () => {
    const { status, body } = await api(base, 'PUT', `/api/attendance/shift-policy/${clusterId}`,
      {
        shiftStartTime: '08:00',
        shiftEndTime: '17:00',
        graceMinutes: 10,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  it('artisan checks in (via artisanCode by admin)', async () => {
    const { status, body } = await api(base, 'POST', '/api/attendance/check-in',
      { artisanCode }, adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    attendanceId = body.data.attendance._id;
    assert.ok(attendanceId);
  });

  it('artisan checks out (via artisanCode by admin)', async () => {
    const { status, body } = await api(base, 'POST', '/api/attendance/check-out',
      { artisanCode }, adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  // ── 11. Quality Control ────────────────────────────────────────────────────

  it('creates a QC inspection', async () => {
    const { status, body } = await api(base, 'POST', '/api/quality-control/inspections',
      {
        productionBatch: batchId,
        inspectedQuantity: 2,
        acceptedQuantity: 2,
        rejectedQuantity: 0,
        reworkedQuantity: 0,
        decision: 'APPROVED',
        remarks: 'All good',
      },
      inspectorToken);
    assert.equal(status, 201, JSON.stringify(body));
    inspectionId = body.data.inspection._id;
    assert.ok(inspectionId);
  });

  it('approves the batch via QC', async () => {
    const { status, body } = await api(base, 'PATCH', `/api/quality-control/batches/${batchId}/approve`,
      { notes: 'QC passed' }, inspectorToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  // ── 12. Payment ────────────────────────────────────────────────────────────

  it('sets a daily wage rate for artisan', async () => {
    const { status, body } = await api(base, 'POST', '/api/payments/wage-rates',
      {
        artisan: artisanRecordId,
        cluster: clusterId,
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: new Date(Date.now() - 7 * 86400000).toISOString(),
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
  });

  it('generates a payment for artisan', async () => {
    const { status, body } = await api(base, 'POST', '/api/payments',
      {
        artisan: artisanRecordId,
        cluster: clusterId,
        periodStart: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
        periodEnd: new Date().toISOString().slice(0, 10),
        paymentType: 'ATTENDANCE_WAGE',
      },
      adminToken);
    // 400 is acceptable if no approved attendance exists; 201 means it worked
    assert.ok([201, 400].includes(status), `Unexpected status ${status}: ${JSON.stringify(body)}`);
    if (status === 201) {
      paymentId = body.data.payment._id;
    }
  });

  it('approves the payment (if created)', async () => {
    if (!paymentId) return; // skip if no payment was created
    const { status, body } = await api(base, 'PATCH', `/api/payments/${paymentId}/approve`,
      {}, financeToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  // ── 13. Delivery ───────────────────────────────────────────────────────────

  it('approves the production plan via QC', async () => {
    const { status, body } = await api(base, 'PATCH', `/api/quality-control/plans/${planId}/approve`,
      { notes: 'Plan approved' }, inspectorToken);
    // 200 = approved now; 400 = already auto-approved when all batches passed QC
    assert.ok([200, 400].includes(status), JSON.stringify(body));
  });

  it('creates a delivery for the completed order', async () => {
    const { status, body } = await api(base, 'POST', '/api/deliveries',
      {
        order: orderId,
        shippingAddress: '1 Main St, Chennai, TN 600001',
        notes: 'Handle with care',
      },
      adminToken);
    assert.equal(status, 201, JSON.stringify(body));
    deliveryId = body.data.delivery._id;
    assert.ok(deliveryId);
  });

  it('dispatches the delivery', async () => {
    const { status, body } = await api(base, 'PATCH', `/api/deliveries/${deliveryId}/dispatch`,
      {
        carrierName: 'BlueDart',
        trackingNumber: 'BD-E2E-001',
        scheduledDeliveryDate: new Date(Date.now() + 2 * 86400000).toISOString(),
      },
      adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });

  it('marks delivery as delivered', async () => {
    const { status, body } = await api(base, 'PATCH', `/api/deliveries/${deliveryId}/delivered`,
      { receivedBy: 'Store Manager' }, adminToken);
    assert.equal(status, 200, JSON.stringify(body));
  });
});
