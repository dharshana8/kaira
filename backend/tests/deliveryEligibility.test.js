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
import { DeliveryRecord } from '../src/models/deliveryRecord.model.js';
import { DeliveryCounter } from '../src/models/deliveryCounter.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_delivery_eligibility_test';
const TEST_JWT_SECRET = 'kaira-test-deliv-secret-key-32charslongkey';
const VALID_PASSWORD = 'DelivElig@2026!';
const RUN_TAG = `DELIV_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Delivery Eligibility Tests', () => {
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

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      QCInspection.init(),
      ProductionPlan.init(),
      ProductionBatch.init(),
      DeliveryRecord.init(),
    ]);

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      DeliveryRecord.deleteMany({}),
      DeliveryCounter.deleteMany({}),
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
      DeliveryRecord.deleteMany({}),
      DeliveryCounter.deleteMany({}),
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
      { name: 'DE Admin', email: `de.admin.${RUN_TAG}@kaira.test`, password: VALID_PASSWORD, role: 'SUPER_ADMIN' },
      { name: 'DE Manager', email: `de.mgr.${RUN_TAG}@kaira.test`, password: VALID_PASSWORD, role: 'CLUSTER_MANAGER' },
      { name: 'DE Finance', email: `de.fin.${RUN_TAG}@kaira.test`, password: VALID_PASSWORD, role: 'FINANCE_MANAGER' },
      { name: 'DE Quality', email: `de.qi.${RUN_TAG}@kaira.test`, password: VALID_PASSWORD, role: 'QUALITY_INSPECTOR' },
      { name: 'DE Artisan', email: `de.art.${RUN_TAG}@kaira.test`, password: VALID_PASSWORD, role: 'ARTISAN' },
    ]);

    adminToken = issueToken(adminUser);
    managerToken = issueToken(managerUser);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);
    artisanToken = issueToken(artisanUser);

    clusterA = await Cluster.create({
      clusterName: 'DE Cluster A',
      clusterCode: `DECA${RUN_TAG.slice(-6)}`,
      village: 'Village1',
      district: 'District1',
      state: 'Tamil Nadu',
      address: '1 DE Village Road',
      manager: managerUser._id,
      contactNumber: '9876543210',
    });

    artisan1 = await Artisan.create({
      user: artisanUser._id,
      cluster: clusterA._id,
      artisanCode: `DEA1${RUN_TAG.slice(-5)}`,
      phoneNumber: '9876543201',
      address: 'Artisan 1 Addr',
      employmentStatus: 'ACTIVE',
    });

    shellMaterial = await RawMaterial.create({
      materialName: 'DE Shell',
      materialCode: `DESHL${RUN_TAG.slice(-5)}`,
      unit: 'piece',
    });

    const category = await ProductCategory.create({
      categoryName: 'DE Cat',
      categoryCode: `DECAT${RUN_TAG.slice(-5)}`,
    });

    product = await Product.create({
      productName: 'DE Bowl',
      productCode: `DEPRD${RUN_TAG.slice(-5)}`,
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
      materials: [{ rawMaterial: shellMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 0 }],
      createdBy: adminUser._id,
    });

    customer = await Customer.create({
      customerName: 'DE Buyer',
      customerCode: `DECUS${RUN_TAG.slice(-5)}`,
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

  function makeSnapshot(qty) {
    return {
      generatedAt: new Date(),
      recipeSnapshots: [{ product: product._id, productCode: product.productCode, recipeId: product._id, recipeVersion: 1 }],
      requirements: [{ rawMaterialId: shellMaterial._id, materialName: 'DE Shell', materialCode: shellMaterial.materialCode, unit: 'piece', baseQuantity: qty, wastagePercentage: 0, wastageQuantity: 0, totalRequiredQuantity: qty }],
    };
  }

  async function createFullyApprovedOrder(quantity = 5) {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [{ product: product._id, productName: product.productName, productCode: product.productCode, quantity, unit: 'piece', unitPrice: 200, discount: 0, taxPercentage: 0, subtotal: quantity * 200, taxAmount: 0, total: quantity * 200 }],
      subtotal: quantity * 200,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: quantity * 200,
      materialPlanSnapshot: makeSnapshot(quantity),
      createdBy: adminUser._id,
    });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerToken,
      body: { order: order._id.toString(), plannedStartDate: '2026-12-01', plannedEndDate: '2026-12-15' },
    });
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'APPROVED' } });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerToken,
      body: { productionPlan: planId, product: product._id.toString(), plannedQuantity: quantity, scheduledStartDate: '2026-12-01', scheduledEndDate: '2026-12-10' },
    });
    const batchId = batchRes.data.data.batch._id;

    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerToken,
      body: { productionBatch: batchId, artisan: artisan1._id.toString(), assignedQuantity: quantity, expectedCompletionDate: '2026-12-08' },
    });

    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'READY' } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'IN_PROGRESS' } });
    await apiRequest(`/api/production/batches/${batchId}/progress`, { method: 'POST', token: artisanToken, body: { goodQuantityDelta: quantity } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'PRODUCTION_COMPLETED' } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'QC_PENDING' } });
    await apiRequest(`/api/quality-control/batches/${batchId}/approve`, { method: 'PATCH', token: qualityToken, body: { notes: 'All passed QC' } });

    const updatedOrder = await Order.findById(order._id);
    assert.equal(updatedOrder.status, 'COMPLETED');

    return { orderId: order._id.toString(), planId, batchId };
  }

  it('1. Fully QC-approved order is delivery eligible', async () => {
    const { orderId } = await createFullyApprovedOrder(5);

    const eligRes = await apiRequest(`/api/delivery-eligibility/${orderId}`, { token: financeToken });

    assert.equal(eligRes.status, 200);
    const result = eligRes.data.data;
    assert.equal(result.deliveryEligible, true);
    assert.equal(result.qcSummary.approvedBatches, 1);
    assert.equal(result.qcSummary.rejectedBatches, 0);
  });

  it('2. Order with rejected batch is NOT delivery eligible', async () => {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [{ product: product._id, productName: product.productName, productCode: product.productCode, quantity: 5, unit: 'piece', unitPrice: 200, discount: 0, taxPercentage: 0, subtotal: 1000, taxAmount: 0, total: 1000 }],
      subtotal: 1000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1000,
      materialPlanSnapshot: makeSnapshot(5),
      createdBy: adminUser._id,
    });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerToken,
      body: { order: order._id.toString(), plannedStartDate: '2026-12-01', plannedEndDate: '2026-12-15' },
    });
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'APPROVED' } });

    const batchRes = await apiRequest('/api/production/batches', {
      method: 'POST',
      token: managerToken,
      body: { productionPlan: planId, product: product._id.toString(), plannedQuantity: 5, scheduledStartDate: '2026-12-01', scheduledEndDate: '2026-12-10' },
    });
    const batchId = batchRes.data.data.batch._id;

    await apiRequest('/api/production/assignments', {
      method: 'POST',
      token: managerToken,
      body: { productionBatch: batchId, artisan: artisan1._id.toString(), assignedQuantity: 5, expectedCompletionDate: '2026-12-08' },
    });

    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'READY' } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'IN_PROGRESS' } });
    await apiRequest(`/api/production/batches/${batchId}/progress`, { method: 'POST', token: artisanToken, body: { goodQuantityDelta: 4, rejectedQuantityDelta: 1 } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'PRODUCTION_COMPLETED' } });
    await apiRequest(`/api/production/batches/${batchId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'QC_PENDING' } });
    await apiRequest(`/api/quality-control/batches/${batchId}/reject`, { method: 'PATCH', token: qualityToken, body: { notes: 'Failed QC.' } });

    const eligRes = await apiRequest(`/api/delivery-eligibility/${order._id.toString()}`, { token: financeToken });
    assert.equal(eligRes.status, 200);
    assert.equal(eligRes.data.data.deliveryEligible, false);
    assert.ok(eligRes.data.data.reason.includes('rework') || eligRes.data.data.reason.includes('Rework') || eligRes.data.data.reason.includes('require'));
  });

  it('3. Order without production plan is not delivery eligible', async () => {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [{ product: product._id, productName: product.productName, productCode: product.productCode, quantity: 3, unit: 'piece', unitPrice: 200, discount: 0, taxPercentage: 0, subtotal: 600, taxAmount: 0, total: 600 }],
      subtotal: 600,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 600,
      materialPlanSnapshot: makeSnapshot(3),
      createdBy: adminUser._id,
    });

    const eligRes = await apiRequest(`/api/delivery-eligibility/${order._id.toString()}`, { token: financeToken });
    assert.equal(eligRes.status, 200);
    assert.equal(eligRes.data.data.deliveryEligible, false);
    assert.ok(eligRes.data.data.reason.includes('production plan') || eligRes.data.data.reason.includes('No active'));
  });

  it('4. Delivery eligibility uses actual QC results, not order status alone', async () => {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [{ product: product._id, productName: product.productName, productCode: product.productCode, quantity: 3, unit: 'piece', unitPrice: 200, discount: 0, taxPercentage: 0, subtotal: 600, taxAmount: 0, total: 600 }],
      subtotal: 600,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 600,
      materialPlanSnapshot: makeSnapshot(3),
      createdBy: adminUser._id,
    });

    const planRes = await apiRequest('/api/production/plans', {
      method: 'POST',
      token: managerToken,
      body: { order: order._id.toString(), plannedStartDate: '2026-12-01', plannedEndDate: '2026-12-15' },
    });
    const planId = planRes.data.data.plan._id;

    await apiRequest(`/api/production/plans/${planId}/status`, { method: 'PATCH', token: managerToken, body: { status: 'APPROVED' } });

    // Plan is APPROVED but no batches are QC_APPROVED — should not be eligible
    const eligRes = await apiRequest(`/api/delivery-eligibility/${order._id.toString()}`, { token: financeToken });
    assert.equal(eligRes.status, 200);
    assert.equal(eligRes.data.data.deliveryEligible, false);
  });

  it('5. List orders with delivery eligibility', async () => {
    const { orderId: approvedOrderId } = await createFullyApprovedOrder(3);

    const listRes = await apiRequest('/api/delivery-eligibility/', { token: financeToken });

    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.data.data.results));

    const found = listRes.data.data.results.find(
      (r) => r.orderId.toString() === approvedOrderId.toString()
    );
    assert.ok(found, 'Approved order not found in delivery eligibility list');
    assert.equal(found.deliveryEligible, true);
  });

  it('6. Creates and dispatches a delivery for a QC-approved order', async () => {
    const { orderId } = await createFullyApprovedOrder(2);

    const createRes = await apiRequest('/api/deliveries', {
      method: 'POST',
      token: managerToken,
      body: { order: orderId },
    });
    assert.equal(createRes.status, 201);
    const deliveryId = createRes.data.data.delivery._id;

    const detailsRes = await apiRequest(`/api/deliveries/${deliveryId}/details`, {
      method: 'PATCH',
      token: managerToken,
      body: { carrierName: 'Kaira Logistics', trackingNumber: 'KLR-1001', scheduledDeliveryDate: '2026-12-20' },
    });
    assert.equal(detailsRes.status, 200);
    assert.equal(detailsRes.data.data.delivery.status, 'SCHEDULED');

    const dispatchRes = await apiRequest(`/api/deliveries/${deliveryId}/dispatch`, {
      method: 'PATCH',
      token: managerToken,
      body: {},
    });
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.data.data.delivery.status, 'DISPATCHED');

    const historyRes = await apiRequest(`/api/deliveries/${deliveryId}/history`, { token: financeToken });
    assert.equal(historyRes.status, 200);
    assert.ok(historyRes.data.data.history.length >= 3);
  });

  it('7. Rejects delivery creation for a non-QC-approved order', async () => {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      confirmedBy: managerUser._id,
      orderItems: [{ product: product._id, productName: product.productName, productCode: product.productCode, quantity: 1, unit: 'piece', unitPrice: 200, discount: 0, taxPercentage: 0, subtotal: 200, taxAmount: 0, total: 200 }],
      subtotal: 200,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 200,
      materialPlanSnapshot: makeSnapshot(1),
      createdBy: adminUser._id,
    });

    const createRes = await apiRequest('/api/delivery', {
      method: 'POST',
      token: financeToken,
      body: { orderId: order._id.toString() },
    });
    assert.equal(createRes.status, 409);
  });

  it('8. Supports delivered, failed, and rescheduled delivery states', async () => {
    const { orderId } = await createFullyApprovedOrder(1);
    const createRes = await apiRequest('/api/deliveries', { method: 'POST', token: financeToken, body: { order: orderId } });
    const deliveryId = createRes.data.data.delivery._id;

    await apiRequest(`/api/deliveries/${deliveryId}/details`, {
      method: 'PATCH',
      token: financeToken,
      body: { carrierName: 'Kaira Freight', trackingNumber: 'KF-22', scheduledDeliveryDate: '2026-12-18' },
    });
    await apiRequest(`/api/deliveries/${deliveryId}/dispatch`, { method: 'PATCH', token: financeToken, body: {} });

    const failedRes = await apiRequest(`/api/deliveries/${deliveryId}/failed`, {
      method: 'PATCH',
      token: financeToken,
      body: { failureReason: 'Recipient unavailable' },
    });
    assert.equal(failedRes.status, 200);
    assert.equal(failedRes.data.data.delivery.status, 'FAILED');

    const rescheduleRes = await apiRequest(`/api/deliveries/${deliveryId}/reschedule`, {
      method: 'PATCH',
      token: financeToken,
      body: { scheduledDeliveryDate: '2026-12-22' },
    });
    assert.equal(rescheduleRes.status, 200);
    assert.equal(rescheduleRes.data.data.delivery.status, 'SCHEDULED');

    await apiRequest(`/api/deliveries/${deliveryId}/dispatch`, { method: 'PATCH', token: financeToken, body: {} });
    await apiRequest(`/api/deliveries/${deliveryId}/status`, {
      method: 'PATCH',
      token: financeToken,
      body: { status: 'IN_TRANSIT' },
    });
    const deliveredRes = await apiRequest(`/api/deliveries/${deliveryId}/delivered`, {
      method: 'PATCH',
      token: financeToken,
      body: { receivedBy: 'Customer', deliveryProof: 'pod-001' },
    });
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.data.data.delivery.status, 'DELIVERED');
  });
});
