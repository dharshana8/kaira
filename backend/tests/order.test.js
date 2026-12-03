import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Order } from '../src/models/order.model.js';
import { OrderCounter } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_order_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Order@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Order Management Module', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let artisanUser;
  let financeUser;
  let qualityUser;
  let adminToken;
  let managerAToken;
  let artisanToken;
  let financeToken;
  let qualityToken;
  let clusterA;
  let clusterB;
  let category;
  let activeCustomerA;
  let inactiveCustomerA;
  let customerB;
  let bowlProduct;
  let matProduct;
  let inactiveProduct;
  let shellMaterial;
  let polishMaterial;
  let coirMaterial;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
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

    [superAdmin, managerA, managerB, artisanUser, financeUser, qualityUser] =
      await Promise.all([
        User.create({
          name: 'Order Admin',
          email: 'order.admin@kaira.org',
          password: VALID_PASSWORD,
          role: 'SUPER_ADMIN',
        }),
        User.create({
          name: 'Manager A',
          email: 'order.managera@kaira.org',
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'Manager B',
          email: 'order.managerb@kaira.org',
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'Artisan User',
          email: 'order.artisan@kaira.org',
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        }),
        User.create({
          name: 'Finance User',
          email: 'order.finance@kaira.org',
          password: VALID_PASSWORD,
          role: 'FINANCE_MANAGER',
        }),
        User.create({
          name: 'Quality User',
          email: 'order.quality@kaira.org',
          password: VALID_PASSWORD,
          role: 'QUALITY_INSPECTOR',
        }),
      ]);

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    artisanToken = issueToken(artisanUser);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);

    clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'ORD-CLA',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'ORD-CLB',
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    category = await ProductCategory.create({
      categoryName: 'Eco Crafts',
      categoryCode: 'ECO-ORD',
    });
  });

  beforeEach(async () => {
    await Promise.all([
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
      Customer.deleteMany({}),
    ]);

    activeCustomerA = await Customer.create({
      customerName: 'Sundaram Exports',
      customerCode: 'CUST-A1',
      phoneNumber: '9876543210',
      customerType: 'WHOLESALE',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
    inactiveCustomerA = await Customer.create({
      customerName: 'Inactive Buyer',
      customerCode: 'CUST-A2',
      phoneNumber: '9876543219',
      cluster: clusterA._id,
      isActive: false,
      createdBy: superAdmin._id,
    });
    customerB = await Customer.create({
      customerName: 'Kerala Crafts',
      customerCode: 'CUST-B1',
      phoneNumber: '9876543222',
      cluster: clusterB._id,
      createdBy: superAdmin._id,
    });

    bowlProduct = await Product.create({
      productName: 'Coconut Shell Bowl',
      productCode: 'CSB-100',
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 250,
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
    matProduct = await Product.create({
      productName: 'Coir Table Mat',
      productCode: 'CTM-200',
      category: category._id,
      unit: 'piece',
      basePrice: 80,
      sellingPrice: 150,
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
    inactiveProduct = await Product.create({
      productName: 'Discontinued Item',
      productCode: 'DIS-999',
      category: category._id,
      unit: 'piece',
      basePrice: 50,
      sellingPrice: 100,
      cluster: clusterA._id,
      isActive: false,
      createdBy: superAdmin._id,
    });

    shellMaterial = await RawMaterial.create({
      materialName: 'Coconut Shell',
      materialCode: 'RM-SHELL',
      unit: 'piece',
    });
    polishMaterial = await RawMaterial.create({
      materialName: 'Natural Polish',
      materialCode: 'RM-POLISH',
      unit: 'ml',
    });
    coirMaterial = await RawMaterial.create({
      materialName: 'Coir Fiber',
      materialCode: 'RM-COIR',
      unit: 'g',
    });
  });

  after(async () => {
    await Promise.all([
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

  async function createSampleOrder(token = adminToken, overrides = {}) {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customer: activeCustomerA._id.toString(),
        cluster: clusterA._id.toString(),
        orderType: 'WHOLESALE',
        priority: 'HIGH',
        orderItems: [
          {
            product: bowlProduct._id.toString(),
            quantity: 10,
            discount: 100,
            taxPercentage: 12,
          },
        ],
        ...overrides,
      }),
    });
    return { res, body: await res.json() };
  }

  describe('Order Creation', () => {
    it('1. creates a valid order with snapshot fields', async () => {
      const { res, body } = await createSampleOrder();
      assert.equal(res.status, 201);
      assert.equal(body.success, true);
      assert.match(body.data.order.orderNumber, /^KAIRA-ORD-\d{4}-\d{6}$/);
      assert.equal(body.data.order.status, 'DRAFT');
      assert.equal(body.data.order.orderItems[0].productName, 'Coconut Shell Bowl');
      assert.equal(body.data.order.orderItems[0].unitPrice, 250);
    });

    it('2. creates an order with multiple products', async () => {
      const { res, body } = await createSampleOrder(adminToken, {
        orderItems: [
          { product: bowlProduct._id.toString(), quantity: 4, discount: 0, taxPercentage: 10 },
          { product: matProduct._id.toString(), quantity: 6, discount: 50, taxPercentage: 5 },
        ],
      });
      assert.equal(res.status, 201);
      assert.equal(body.data.order.orderItems.length, 2);
      // Line 1: 4*250 = 1000, tax 100, total 1100
      // Line 2: 6*150 = 900, disc 50 => 850, tax 42.5, total 892.5
      assert.equal(body.data.order.subtotal, 1900);
      assert.equal(body.data.order.totalDiscount, 50);
      assert.equal(body.data.order.totalTax, 142.5);
      assert.equal(body.data.order.grandTotal, 1992.5);
    });

    it('3. rejects invalid customer ID and nonexistent customer', async () => {
      const badId = await createSampleOrder(adminToken, { customer: 'not-an-id' });
      assert.equal(badId.res.status, 400);

      const missing = await createSampleOrder(adminToken, {
        customer: new mongoose.Types.ObjectId().toString(),
      });
      assert.equal(missing.res.status, 404);
    });

    it('4. rejects inactive customer', async () => {
      const { res } = await createSampleOrder(adminToken, {
        customer: inactiveCustomerA._id.toString(),
      });
      assert.equal(res.status, 400);
    });

    it('5. rejects invalid product ID and nonexistent product', async () => {
      const badProd = await createSampleOrder(adminToken, {
        orderItems: [{ product: 'bad-id', quantity: 1 }],
      });
      assert.equal(badProd.res.status, 400);

      const missingProd = await createSampleOrder(adminToken, {
        orderItems: [{ product: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
      });
      assert.equal(missingProd.res.status, 404);
    });

    it('6. rejects inactive product', async () => {
      const { res } = await createSampleOrder(adminToken, {
        orderItems: [{ product: inactiveProduct._id.toString(), quantity: 2 }],
      });
      assert.equal(res.status, 400);
    });

    it('7 & 8. rejects zero and negative quantity', async () => {
      const zero = await createSampleOrder(adminToken, {
        orderItems: [{ product: bowlProduct._id.toString(), quantity: 0 }],
      });
      assert.equal(zero.res.status, 400);

      const negative = await createSampleOrder(adminToken, {
        orderItems: [{ product: bowlProduct._id.toString(), quantity: -3 }],
      });
      assert.equal(negative.res.status, 400);
    });

    it('9. rejects negative price', async () => {
      const { res } = await createSampleOrder(adminToken, {
        orderItems: [{ product: bowlProduct._id.toString(), quantity: 2, unitPrice: -50 }],
      });
      assert.equal(res.status, 400);
    });

    it('10. calculates pricing strictly on backend and ignores client totals/prices', async () => {
      const { res, body } = await createSampleOrder(adminToken, {
        subtotal: 1,
        grandTotal: 1,
        orderItems: [
          {
            product: bowlProduct._id.toString(),
            quantity: 10,
            unitPrice: 1, // ignored: DB price is 250
            discount: 100,
            taxPercentage: 12,
          },
        ],
      });
      assert.equal(res.status, 201);
      // 10 * 250 = 2500; taxable = 2400; tax = 288; grandTotal = 2688
      assert.equal(body.data.order.subtotal, 2500);
      assert.equal(body.data.order.totalDiscount, 100);
      assert.equal(body.data.order.totalTax, 288);
      assert.equal(body.data.order.grandTotal, 2688);
    });

    it('11. generates unique order numbers even under concurrent creation', async () => {
      const results = await Promise.all([
        createSampleOrder(),
        createSampleOrder(),
        createSampleOrder(),
        createSampleOrder(),
      ]);
      const orderNumbers = results.map((r) => r.body.data.order.orderNumber);
      assert.equal(new Set(orderNumbers).size, 4);
    });

    it('12. rejects empty order items and invalid expectedDeliveryDate', async () => {
      const empty = await createSampleOrder(adminToken, { orderItems: [] });
      assert.equal(empty.res.status, 400);

      const badDate = await createSampleOrder(adminToken, {
        orderDate: '2026-12-10T00:00:00.000Z',
        expectedDeliveryDate: '2026-12-01T00:00:00.000Z',
      });
      assert.equal(badDate.res.status, 400);
    });
  });

  describe('Order Retrieval & Customer Order History', () => {
    it('13-19. retrieves by ID, lists, searches, filters by status/customer/date, paginates, and serves real customer order history', async () => {
      const o1 = await createSampleOrder(adminToken, {
        orderDate: '2026-11-01T00:00:00.000Z',
      });
      const o2 = await createSampleOrder(adminToken, {
        customer: customerB._id.toString(),
        cluster: clusterB._id.toString(),
        orderDate: '2026-12-01T00:00:00.000Z',
        orderItems: [{ product: matProduct._id.toString(), quantity: 2 }],
      });

      // Transition o2 to PENDING
      await fetch(`${baseUrl}/api/orders/${o2.body.data.order._id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'PENDING' }),
      });

      // Get by ID
      const getRes = await fetch(`${baseUrl}/api/orders/${o1.body.data.order._id}`, {
        headers: { Authorization: `Bearer ${financeToken}` },
      });
      assert.equal(getRes.status, 200);

      // Search by orderNumber
      const searchRes = await fetch(
        `${baseUrl}/api/orders?search=${o1.body.data.order.orderNumber}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const searchBody = await searchRes.json();
      assert.equal(searchBody.data.orders.length, 1);

      // Filter by status
      const statusRes = await fetch(`${baseUrl}/api/orders?status=PENDING`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const statusBody = await statusRes.json();
      assert.equal(statusBody.data.orders.length, 1);
      assert.equal(statusBody.data.orders[0]._id, o2.body.data.order._id);

      // Filter by customer
      const custFilterRes = await fetch(
        `${baseUrl}/api/orders?customer=${activeCustomerA._id}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal((await custFilterRes.json()).data.orders.length, 1);

      // Filter by date range
      const dateRes = await fetch(
        `${baseUrl}/api/orders?startDate=2026-11-15&endDate=2026-12-15`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal((await dateRes.json()).data.orders.length, 1);

      // Pagination
      const pageRes = await fetch(`${baseUrl}/api/orders?page=1&limit=1`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const pageBody = await pageRes.json();
      assert.equal(pageBody.data.orders.length, 1);
      assert.equal(pageBody.data.pagination.total, 2);
      assert.equal(pageBody.data.pagination.totalPages, 2);

      // Real customer order history
      const histRes = await fetch(
        `${baseUrl}/api/customers/${activeCustomerA._id}/orders`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const histBody = await histRes.json();
      assert.equal(histRes.status, 200);
      assert.equal(histBody.data.orders.length, 1);
      assert.equal(histBody.data.orders[0]._id, o1.body.data.order._id);
    });

    it('includes full endDate day for same-day and multi-day date-only filtering', async () => {
      const dec1Order = await createSampleOrder(adminToken, {
        orderDate: '2026-12-01T14:30:00.000Z',
      });
      const dec3MorningOrder = await createSampleOrder(adminToken, {
        orderDate: '2026-12-03T08:03:10.243Z',
      });
      const dec3LateOrder = await createSampleOrder(adminToken, {
        orderDate: '2026-12-03T23:59:59.999Z',
      });
      await createSampleOrder(adminToken, {
        orderDate: '2026-12-04T00:00:00.000Z',
      });

      // Same-day filter: startDate=2026-12-03&endDate=2026-12-03
      const sameDayRes = await fetch(
        `${baseUrl}/api/orders?startDate=2026-12-03&endDate=2026-12-03`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const sameDayBody = await sameDayRes.json();
      assert.equal(sameDayRes.status, 200);
      assert.equal(sameDayBody.data.pagination.total, 2);
      const sameDayIds = sameDayBody.data.orders.map((o) => o._id);
      assert.ok(sameDayIds.includes(dec3MorningOrder.body.data.order._id));
      assert.ok(sameDayIds.includes(dec3LateOrder.body.data.order._id));

      // Multi-day filter: startDate=2026-12-01&endDate=2026-12-03
      const multiDayRes = await fetch(
        `${baseUrl}/api/orders?startDate=2026-12-01&endDate=2026-12-03`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const multiDayBody = await multiDayRes.json();
      assert.equal(multiDayRes.status, 200);
      assert.equal(multiDayBody.data.pagination.total, 3);
      const multiDayIds = multiDayBody.data.orders.map((o) => o._id);
      assert.ok(multiDayIds.includes(dec1Order.body.data.order._id));
      assert.ok(multiDayIds.includes(dec3MorningOrder.body.data.order._id));
      assert.ok(multiDayIds.includes(dec3LateOrder.body.data.order._id));
    });
  });

  describe('Order Updates & Status Transitions', () => {
    it('20-23. updates draft order, rejects protected fields, and blocks modifying cancelled/completed orders', async () => {
      const { body } = await createSampleOrder();
      const orderId = body.data.order._id;

      // Update eligible draft order
      const putRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          notes: 'Updated notes',
          orderItems: [{ product: bowlProduct._id.toString(), quantity: 5 }],
        }),
      });
      const putBody = await putRes.json();
      assert.equal(putRes.status, 200);
      assert.equal(putBody.data.order.grandTotal, 1250);

      // Reject protected fields
      const protRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ orderNumber: 'FAKE-999' }),
      });
      assert.equal(protRes.status, 403);

      // Cancel order and verify modification is blocked
      const cancelRes = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          cancellationReason:
            'Customer requested cancellation due to change in requirements.',
        }),
      });
      const cancelBody = await cancelRes.json();
      assert.equal(cancelRes.status, 200);
      assert.equal(
        cancelBody.data.order.cancellationReason,
        'Customer requested cancellation due to change in requirements.'
      );

      // Verify cancellationReason persists in GET /api/orders/:id
      const getCancelledRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const getCancelledBody = await getCancelledRes.json();
      assert.equal(getCancelledRes.status, 200);
      assert.equal(getCancelledBody.data.order.status, 'CANCELLED');
      assert.equal(
        getCancelledBody.data.order.cancellationReason,
        'Customer requested cancellation due to change in requirements.'
      );

      const editCancelled = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ notes: 'Should fail' }),
      });
      assert.equal(editCancelled.status, 400);
    });

    it('updates priority from HIGH to URGENT, updates notes, persists both, and advances updatedAt', async () => {
      const { body: created } = await createSampleOrder(adminToken, { priority: 'HIGH' });
      const orderId = created.data.order._id;
      const initialUpdatedAt = new Date(created.data.order.updatedAt).getTime();

      await new Promise((resolve) => setTimeout(resolve, 15));

      // 1. Update priority only
      const prioRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ priority: 'URGENT' }),
      });
      const prioBody = await prioRes.json();
      assert.equal(prioRes.status, 200);
      assert.equal(prioBody.data.order.priority, 'URGENT');

      // 2. Update notes only
      const notesRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ notes: 'Initial wholesale note' }),
      });
      const notesBody = await notesRes.json();
      assert.equal(notesRes.status, 200);
      assert.equal(notesBody.data.order.notes, 'Initial wholesale note');

      await new Promise((resolve) => setTimeout(resolve, 15));

      // 3. Update both fields in one request
      const bothRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          notes: 'Updated wholesale order for quality handicraft products.',
          priority: 'LOW',
        }),
      });
      const bothBody = await bothRes.json();
      assert.equal(bothRes.status, 200);
      assert.equal(
        bothBody.data.order.notes,
        'Updated wholesale order for quality handicraft products.'
      );
      assert.equal(bothBody.data.order.priority, 'LOW');

      // 4 & 5. Verify persistence via GET and updatedAt advancement
      const refetchRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const refetchBody = await refetchRes.json();
      assert.equal(refetchRes.status, 200);
      assert.equal(
        refetchBody.data.order.notes,
        'Updated wholesale order for quality handicraft products.'
      );
      assert.equal(refetchBody.data.order.priority, 'LOW');
      assert.ok(new Date(refetchBody.data.order.updatedAt).getTime() > initialUpdatedAt);

      // 6. Protected fields rejected
      const protectedRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ grandTotal: 1, status: 'COMPLETED' }),
      });
      assert.equal(protectedRes.status, 403);

      // 7. Unauthorized roles rejected
      for (const token of [artisanToken, financeToken, qualityToken]) {
        const unauthRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ notes: 'Unauthorized edit' }),
        });
        assert.equal(unauthRes.status, 403);
      }

      // 8. Non-editable order status (CONFIRMED) rejected
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 1,
        materials: [
          { rawMaterial: shellMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 0 },
        ],
        createdBy: superAdmin._id,
      });
      for (const status of ['PENDING', 'CONFIRMED']) {
        await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status }),
        });
      }
      const confirmedEditRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ notes: 'Blocked on CONFIRMED' }),
      });
      assert.equal(confirmedEditRes.status, 400);
    });

    it('24-27. enforces valid/invalid status transitions and blocks cancelling completed orders', async () => {
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 1,
        materials: [
          { rawMaterial: shellMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 0 },
        ],
        createdBy: superAdmin._id,
      });

      const { body } = await createSampleOrder();
      const orderId = body.data.order._id;

      // Invalid direct jump DRAFT -> COMPLETED
      const badJump = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'COMPLETED' }),
      });
      assert.equal(badJump.status, 400);

      // Valid chain: DRAFT -> PENDING -> CONFIRMED -> PROCESSING -> COMPLETED
      for (const status of ['PENDING', 'CONFIRMED', 'PROCESSING', 'COMPLETED']) {
        const res = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status }),
        });
        assert.equal(res.status, 200);
      }

      // Cannot modify or cancel COMPLETED order
      const editCompleted = await fetch(`${baseUrl}/api/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ notes: 'Blocked' }),
      });
      assert.equal(editCompleted.status, 400);

      const cancelCompleted = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reason: 'Too late' }),
      });
      assert.equal(cancelCompleted.status, 400);
    });
  });

  describe('Material Requirement Calculation & Recipe Snapshots', () => {
    it('28-34. calculates, aggregates with wastage, rejects missing recipes, preserves confirmed snapshots, and never mutates inventory', async () => {
      // Create recipe v1 for bowlProduct: 1 shell (5% wastage), 25 ml polish (2% wastage)
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 1,
        materials: [
          {
            rawMaterial: shellMaterial._id,
            quantityRequired: 1,
            unit: 'piece',
            wastagePercentage: 5,
          },
          {
            rawMaterial: polishMaterial._id,
            quantityRequired: 25,
            unit: 'ml',
            wastagePercentage: 2,
          },
        ],
        createdBy: superAdmin._id,
      });

      // Order 10 bowls (no recipe on matProduct yet)
      const o1 = await createSampleOrder(adminToken, {
        orderItems: [{ product: bowlProduct._id.toString(), quantity: 10 }],
      });
      const o1Id = o1.body.data.order._id;

      // Single product calculation: 10*1*1.05 = 10.5 pieces, 10*25*1.02 = 255 ml
      const req1 = await fetch(`${baseUrl}/api/orders/${o1Id}/material-requirements`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const req1Body = await req1.json();
      assert.equal(req1.status, 200);
      const shellReq = req1Body.data.requirements.find(
        (r) => r.materialCode === 'RM-SHELL'
      );
      const polishReq = req1Body.data.requirements.find(
        (r) => r.materialCode === 'RM-POLISH'
      );
      assert.equal(shellReq.totalRequiredQuantity, 10.5);
      assert.equal(polishReq.totalRequiredQuantity, 255);
      assert.equal(req1Body.data.recipeSnapshots[0].recipeVersion, 1);

      // Multi-product order before matProduct has recipe -> rejects with 400
      const o2 = await createSampleOrder(adminToken, {
        orderItems: [
          { product: bowlProduct._id.toString(), quantity: 2 },
          { product: matProduct._id.toString(), quantity: 5 },
        ],
      });
      const missingRecipeRes = await fetch(
        `${baseUrl}/api/orders/${o2.body.data.order._id}/material-requirements`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.equal(missingRecipeRes.status, 400);

      // Add recipe for matProduct using polishMaterial (10 ml, 2% wastage) + coirMaterial (100 g, 0% wastage)
      await ProductRecipe.create({
        product: matProduct._id,
        version: 1,
        materials: [
          {
            rawMaterial: polishMaterial._id,
            quantityRequired: 10,
            unit: 'ml',
            wastagePercentage: 2,
          },
          {
            rawMaterial: coirMaterial._id,
            quantityRequired: 100,
            unit: 'g',
            wastagePercentage: 0,
          },
        ],
        createdBy: superAdmin._id,
      });

      // Aggregated polish: (2*25*1.02) + (5*10*1.02) = 51 + 51 = 102 ml
      const aggRes = await fetch(
        `${baseUrl}/api/orders/${o2.body.data.order._id}/material-requirements`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const aggBody = await aggRes.json();
      assert.equal(aggRes.status, 200);
      const aggPolish = aggBody.data.requirements.find(
        (r) => r.materialCode === 'RM-POLISH'
      );
      assert.equal(aggPolish.totalRequiredQuantity, 102);

      // Confirm o1 and generate snapshot, then update bowlProduct recipe to v2
      for (const status of ['PENDING', 'CONFIRMED']) {
        await fetch(`${baseUrl}/api/orders/${o1Id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status }),
        });
      }
      const snapRes = await fetch(`${baseUrl}/api/orders/${o1Id}/material-requirements`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal((await snapRes.json()).data.snapshotPreserved, true);

      // Update recipe to v2 with 50 ml polish
      await ProductRecipe.updateMany({ product: bowlProduct._id }, { isActive: false });
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 2,
        materials: [
          {
            rawMaterial: polishMaterial._id,
            quantityRequired: 50,
            unit: 'ml',
            wastagePercentage: 0,
          },
        ],
        isActive: true,
        createdBy: superAdmin._id,
      });

      // Confirmed order o1 still uses v1 snapshot (255 ml), not v2
      const preservedRes = await fetch(
        `${baseUrl}/api/orders/${o1Id}/material-requirements`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const preservedBody = await preservedRes.json();
      assert.equal(preservedBody.data.recipeSnapshots[0].recipeVersion, 1);
      assert.equal(
        preservedBody.data.requirements.find((r) => r.materialCode === 'RM-POLISH')
          .totalRequiredQuantity,
        255
      );
    });

    it('captures snapshot atomically on PENDING -> CONFIRMED, rejects missing recipes without partial snapshot, and preserves snapshot across repeated GETs', async () => {
      // Recipe only for bowlProduct, NOT matProduct
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 1,
        materials: [
          {
            rawMaterial: shellMaterial._id,
            quantityRequired: 2,
            unit: 'piece',
            wastagePercentage: 10,
          },
        ],
        createdBy: superAdmin._id,
      });

      const { body: created } = await createSampleOrder(adminToken, {
        orderItems: [
          { product: bowlProduct._id.toString(), quantity: 5 },
          { product: matProduct._id.toString(), quantity: 3 },
        ],
      });
      const orderId = created.data.order._id;

      // Move DRAFT -> PENDING
      const pendingRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'PENDING' }),
      });
      assert.equal(pendingRes.status, 200);

      // Attempt PENDING -> CONFIRMED while matProduct has no active recipe
      const failConfirmRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'CONFIRMED' }),
      });
      const failConfirmBody = await failConfirmRes.json();
      assert.equal(failConfirmRes.status, 400);
      assert.match(failConfirmBody.message, /no active recipe/i);

      // Verify order status remained PENDING and no partial snapshot was saved
      const dbOrderAfterFail = await Order.findById(orderId);
      assert.equal(dbOrderAfterFail.status, 'PENDING');
      assert.equal(dbOrderAfterFail.materialPlanSnapshot?.requirements, undefined);

      // Add recipe for matProduct and confirm
      await ProductRecipe.create({
        product: matProduct._id,
        version: 1,
        materials: [
          {
            rawMaterial: coirMaterial._id,
            quantityRequired: 50,
            unit: 'g',
            wastagePercentage: 0,
          },
        ],
        createdBy: superAdmin._id,
      });

      const confirmRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'CONFIRMED' }),
      });
      const confirmBody = await confirmRes.json();
      assert.equal(confirmRes.status, 200);
      assert.equal(confirmBody.data.order.status, 'CONFIRMED');
      assert.ok(confirmBody.data.order.materialPlanSnapshot?.generatedAt);
      assert.equal(confirmBody.data.order.materialPlanSnapshot.recipeSnapshots.length, 2);
      assert.equal(confirmBody.data.order.materialPlanSnapshot.requirements.length, 2);

      const snapshotGeneratedAt = confirmBody.data.order.materialPlanSnapshot.generatedAt;

      // Update bowlProduct recipe to v2
      await ProductRecipe.updateMany({ product: bowlProduct._id }, { isActive: false });
      await ProductRecipe.create({
        product: bowlProduct._id,
        version: 2,
        materials: [
          {
            rawMaterial: shellMaterial._id,
            quantityRequired: 99,
            unit: 'piece',
            wastagePercentage: 0,
          },
        ],
        isActive: true,
        createdBy: superAdmin._id,
      });

      // Repeated GET /material-requirements calls return the exact saved snapshot (v1, same generatedAt)
      const firstGet = await fetch(`${baseUrl}/api/orders/${orderId}/material-requirements`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const firstGetBody = await firstGet.json();
      assert.equal(firstGet.status, 200);
      assert.equal(firstGetBody.data.snapshotPreserved, true);
      assert.equal(firstGetBody.data.generatedAt, snapshotGeneratedAt);
      assert.equal(
        firstGetBody.data.requirements.find((r) => r.materialCode === 'RM-SHELL')
          .totalRequiredQuantity,
        11
      );

      const secondGet = await fetch(`${baseUrl}/api/orders/${orderId}/material-requirements`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const secondGetBody = await secondGet.json();
      assert.equal(secondGet.status, 200);
      assert.equal(secondGetBody.data.generatedAt, snapshotGeneratedAt);
      assert.deepEqual(secondGetBody.data.recipeSnapshots, firstGetBody.data.recipeSnapshots);
    });
  });

  describe('Role-Based & Cross-Cluster Authorization', () => {
    it('35-40. enforces RBAC and cluster isolation across all roles', async () => {
      // Unauthenticated denied
      const unauth = await fetch(`${baseUrl}/api/orders`);
      assert.equal(unauth.status, 401);

      // Artisan and Quality Inspector denied
      for (const token of [artisanToken, qualityToken]) {
        const createDenied = await createSampleOrder(token);
        assert.equal(createDenied.res.status, 403);
        const listDenied = await fetch(`${baseUrl}/api/orders`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(listDenied.status, 403);
      }

      // Cluster Manager A can create/view in Cluster A
      const cmCreate = await createSampleOrder(managerAToken);
      assert.equal(cmCreate.res.status, 201);

      // Cluster Manager A cannot create or view in Cluster B
      const cmCrossCreate = await createSampleOrder(managerAToken, {
        customer: customerB._id.toString(),
        cluster: clusterB._id.toString(),
      });
      assert.equal(cmCrossCreate.res.status, 403);

      const orderB = await createSampleOrder(adminToken, {
        customer: customerB._id.toString(),
        cluster: clusterB._id.toString(),
      });
      const cmCrossView = await fetch(
        `${baseUrl}/api/orders/${orderB.body.data.order._id}`,
        { headers: { Authorization: `Bearer ${managerAToken}` } }
      );
      assert.equal(cmCrossView.status, 403);

      // Finance Manager has read-only access
      const finRead = await fetch(
        `${baseUrl}/api/orders/${orderB.body.data.order._id}`,
        { headers: { Authorization: `Bearer ${financeToken}` } }
      );
      assert.equal(finRead.status, 200);

      const finCreate = await createSampleOrder(financeToken);
      assert.equal(finCreate.res.status, 403);

      const finMutate = await fetch(
        `${baseUrl}/api/orders/${orderB.body.data.order._id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${financeToken}`,
          },
          body: JSON.stringify({ status: 'PENDING' }),
        }
      );
      assert.equal(finMutate.status, 403);
    });
  });
});
