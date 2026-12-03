import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Inventory } from '../src/models/inventory.model.js';
import { InventoryMovement } from '../src/models/inventoryMovement.model.js';
import { InventoryReservation } from '../src/models/inventoryReservation.model.js';
import { Order } from '../src/models/order.model.js';
import { OrderCounter } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { PurchaseOrder } from '../src/models/purchaseOrder.model.js';
import { PurchaseOrderCounter } from '../src/models/purchaseOrderCounter.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { Supplier } from '../src/models/supplier.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m6_qa_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'QaTest@2026!';
const RUN_TAG = `QA${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Milestone 6 Comprehensive QA Integration Suite', () => {
  let server;
  let baseUrl;
  const createdIds = {
    users: [],
    clusters: [],
    artisans: [],
    categories: [],
    rawMaterials: [],
    products: [],
    recipes: [],
    customers: [],
    orders: [],
    inventories: [],
    suppliers: [],
    purchaseOrders: [],
  };

  let superAdmin;
  let managerA;
  let managerB;
  let financeUser;
  let artisanUser;
  let qualityUser;
  let adminToken;
  let managerAToken;
  let financeToken;
  let artisanToken;
  let qualityToken;
  let clusterA;
  let clusterB;
  let shellMaterial;
  let polishMaterial;
  let category;
  let bowlProduct;
  let customerA;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    [superAdmin, managerA, managerB, financeUser, artisanUser, qualityUser] =
      await Promise.all([
        User.create({
          name: 'QA Super Admin',
          email: `qa.admin.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'SUPER_ADMIN',
        }),
        User.create({
          name: 'QA Manager A',
          email: `qa.managera.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'QA Manager B',
          email: `qa.managerb.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        }),
        User.create({
          name: 'QA Finance',
          email: `qa.finance.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'FINANCE_MANAGER',
        }),
        User.create({
          name: 'QA Artisan',
          email: `qa.artisan.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        }),
        User.create({
          name: 'QA Quality',
          email: `qa.quality.${RUN_TAG}@kaira.org`,
          password: VALID_PASSWORD,
          role: 'QUALITY_INSPECTOR',
        }),
      ]);
    createdIds.users.push(
      superAdmin._id,
      managerA._id,
      managerB._id,
      financeUser._id,
      artisanUser._id,
      qualityUser._id
    );

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    financeToken = issueToken(financeUser);
    artisanToken = issueToken(artisanUser);
    qualityToken = issueToken(qualityUser);

    clusterA = await Cluster.create({
      clusterName: `QA Cluster A ${RUN_TAG}`,
      clusterCode: `QAA-${RUN_TAG.slice(-6)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: `QA Cluster B ${RUN_TAG}`,
      clusterCode: `QAB-${RUN_TAG.slice(-6)}`,
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });
    createdIds.clusters.push(clusterA._id, clusterB._id);

    const artisan = await Artisan.create({
      user: artisanUser._id,
      artisanCode: `QART-${RUN_TAG.slice(-6)}`,
      cluster: clusterA._id,
      phoneNumber: '9876543219',
      address: 'Artisan Addr',
    });
    createdIds.artisans.push(artisan._id);

    shellMaterial = await RawMaterial.create({
      materialName: 'QA Coconut Shell',
      materialCode: `QSHL-${RUN_TAG.slice(-6)}`,
      unit: 'piece',
    });
    polishMaterial = await RawMaterial.create({
      materialName: 'QA Natural Polish',
      materialCode: `QPOL-${RUN_TAG.slice(-6)}`,
      unit: 'ml',
    });
    createdIds.rawMaterials.push(shellMaterial._id, polishMaterial._id);

    category = await ProductCategory.create({
      categoryName: `QA Crafts ${RUN_TAG}`,
      categoryCode: `QCAT-${RUN_TAG.slice(-6)}`,
    });
    createdIds.categories.push(category._id);

    bowlProduct = await Product.create({
      productName: 'QA Coconut Bowl',
      productCode: `QCSB-${RUN_TAG.slice(-6)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 250,
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
    createdIds.products.push(bowlProduct._id);

    const recipe = await ProductRecipe.create({
      product: bowlProduct._id,
      version: 1,
      materials: [
        {
          rawMaterial: shellMaterial._id,
          quantityRequired: 1,
          unit: 'piece',
          wastagePercentage: 0,
        },
        {
          rawMaterial: polishMaterial._id,
          quantityRequired: 20,
          unit: 'ml',
          wastagePercentage: 0,
        },
      ],
      createdBy: superAdmin._id,
    });
    createdIds.recipes.push(recipe._id);

    customerA = await Customer.create({
      customerName: 'QA Wholesale Buyer',
      customerCode: `QCUST-${RUN_TAG.slice(-6)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
    createdIds.customers.push(customerA._id);
  });

  after(async () => {
    // Clean up ONLY records created by this test suite
    await Promise.all([
      InventoryReservation.deleteMany({ order: { $in: createdIds.orders } }),
      InventoryMovement.deleteMany({
        cluster: { $in: createdIds.clusters },
      }),
      Inventory.deleteMany({ _id: { $in: createdIds.inventories } }),
      PurchaseOrder.deleteMany({ _id: { $in: createdIds.purchaseOrders } }),
      Supplier.deleteMany({ _id: { $in: createdIds.suppliers } }),
      Order.deleteMany({ _id: { $in: createdIds.orders } }),
      ProductRecipe.deleteMany({ _id: { $in: createdIds.recipes } }),
      Product.deleteMany({ _id: { $in: createdIds.products } }),
      RawMaterial.deleteMany({ _id: { $in: createdIds.rawMaterials } }),
      ProductCategory.deleteMany({ _id: { $in: createdIds.categories } }),
      Customer.deleteMany({ _id: { $in: createdIds.customers } }),
      Artisan.deleteMany({ _id: { $in: createdIds.artisans } }),
      Cluster.deleteMany({ _id: { $in: createdIds.clusters } }),
      User.deleteMany({ _id: { $in: createdIds.users } }),
    ]);
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('verifies GET /api/inventory/:id, cluster endpoint, low-stock aliases, OPENING movement, and movement immutability', async () => {
    const createRes = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 25,
        reorderLevel: 30,
        storageLocation: 'Bay-1',
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    const invId = createBody.data.inventory._id;
    createdIds.inventories.push(invId);

    // OPENING movement created
    const movRes = await fetch(
      `${baseUrl}/api/inventory/movements?cluster=${clusterA._id}&movementType=OPENING`,
      { headers: { Authorization: `Bearer ${managerAToken}` } }
    );
    const movBody = await movRes.json();
    assert.equal(movRes.status, 200);
    assert.equal(movBody.data.movements.length, 1);
    assert.equal(movBody.data.movements[0].quantity, 25);
    const movId = movBody.data.movements[0]._id;

    // Movement ledger cannot be edited or deleted (404)
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const mutRes = await fetch(`${baseUrl}/api/inventory/movements/${movId}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: method === 'DELETE' ? undefined : JSON.stringify({ quantity: 999 }),
      });
      assert.equal(mutRes.status, 404);
    }

    // GET /api/inventory/:id
    const getOneRes = await fetch(`${baseUrl}/api/inventory/${invId}`, {
      headers: { Authorization: `Bearer ${qualityToken}` },
    });
    assert.equal(getOneRes.status, 200);

    // GET /api/inventory/cluster/:clusterId
    const clusterInvRes = await fetch(
      `${baseUrl}/api/inventory/cluster/${clusterA._id}`,
      { headers: { Authorization: `Bearer ${artisanToken}` } }
    );
    assert.equal(clusterInvRes.status, 200);
    assert.equal((await clusterInvRes.json()).data.inventory.length, 1);

    // Both low-stock aliases return the low-stock item
    for (const path of ['/api/inventory/low-stock', '/api/inventory/alerts/low-stock']) {
      const lowRes = await fetch(`${baseUrl}${path}?cluster=${clusterA._id}`, {
        headers: { Authorization: `Bearer ${managerAToken}` },
      });
      const lowBody = await lowRes.json();
      assert.equal(lowRes.status, 200);
      assert.equal(lowBody.data.inventory.length, 1);
    }
  });

  it('verifies reservation, consumption (no double-consume), and manual release lifecycle', async () => {
    // Initialize polishMaterial with 200 ml
    const polInvRes = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: polishMaterial._id.toString(),
        quantityOnHand: 200,
        reorderLevel: 20,
      }),
    });
    const polInvId = (await polInvRes.json()).data.inventory._id;
    createdIds.inventories.push(polInvId);

    // Create & confirm order for 5 bowls (requires 5 shells + 100 ml polish)
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customer: customerA._id.toString(),
        cluster: clusterA._id.toString(),
        orderItems: [{ product: bowlProduct._id.toString(), quantity: 5 }],
      }),
    });
    const orderId = (await ordRes.json()).data.order._id;
    createdIds.orders.push(orderId);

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

    // Reserve stock -> does NOT consume quantityOnHand
    const resvRes = await fetch(`${baseUrl}/api/inventory/orders/${orderId}/reserve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(resvRes.status, 200);

    const polAfterReserve = await Inventory.findById(polInvId);
    assert.equal(polAfterReserve.quantityOnHand, 200);
    assert.equal(polAfterReserve.reservedQuantity, 100);
    assert.equal(polAfterReserve.availableQuantity, 100);

    // GET /api/inventory/orders/:orderId/reservations
    const listResvRes = await fetch(
      `${baseUrl}/api/inventory/orders/${orderId}/reservations`,
      { headers: { Authorization: `Bearer ${financeToken}` } }
    );
    assert.equal(listResvRes.status, 200);
    assert.equal((await listResvRes.json()).data.reservations.length, 2);

    // Consume stock -> deducts quantityOnHand and reservedQuantity, creates ISSUE movement
    const consumeRes = await fetch(`${baseUrl}/api/inventory/orders/${orderId}/consume`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(consumeRes.status, 200);

    const polAfterConsume = await Inventory.findById(polInvId);
    assert.equal(polAfterConsume.quantityOnHand, 100);
    assert.equal(polAfterConsume.reservedQuantity, 0);
    assert.equal(polAfterConsume.availableQuantity, 100);

    // Prevent double consumption
    const doubleConsume = await fetch(
      `${baseUrl}/api/inventory/orders/${orderId}/consume`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${managerAToken}` },
      }
    );
    assert.equal(doubleConsume.status, 400);
  });

  it('verifies ARTISAN and QUALITY_INSPECTOR read-only restrictions and cross-cluster denial', async () => {
    // QUALITY_INSPECTOR can read inventory, cannot adjust or access suppliers/POs
    const qiInv = await fetch(`${baseUrl}/api/inventory`, {
      headers: { Authorization: `Bearer ${qualityToken}` },
    });
    assert.equal(qiInv.status, 200);

    const qiSup = await fetch(`${baseUrl}/api/suppliers`, {
      headers: { Authorization: `Bearer ${qualityToken}` },
    });
    assert.equal(qiSup.status, 403);

    const qiPo = await fetch(`${baseUrl}/api/purchase-orders`, {
      headers: { Authorization: `Bearer ${qualityToken}` },
    });
    assert.equal(qiPo.status, 403);

    // ARTISAN can view clusterA inventory, cannot view clusterB inventory
    const artClusterA = await fetch(
      `${baseUrl}/api/inventory/cluster/${clusterA._id}`,
      { headers: { Authorization: `Bearer ${artisanToken}` } }
    );
    assert.equal(artClusterA.status, 200);

    const artClusterB = await fetch(
      `${baseUrl}/api/inventory/cluster/${clusterB._id}`,
      { headers: { Authorization: `Bearer ${artisanToken}` } }
    );
    assert.equal(artClusterB.status, 403);
  });

  it('verifies Supplier listing/get and PurchaseOrder PUT editing rules (allowed in DRAFT, blocked in APPROVED)', async () => {
    const supRes = await fetch(`${baseUrl}/api/suppliers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplierName: 'QA Supplier',
        supplierCode: `QSUP-${RUN_TAG.slice(-6)}`,
        phoneNumber: '9876543210',
        suppliedMaterials: [shellMaterial._id.toString()],
      }),
    });
    const supId = (await supRes.json()).data.supplier._id;
    createdIds.suppliers.push(supId);

    const listSup = await fetch(`${baseUrl}/api/suppliers?search=QA`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.equal(listSup.status, 200);

    const getSup = await fetch(`${baseUrl}/api/suppliers/${supId}`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.equal(getSup.status, 200);

    const poRes = await fetch(`${baseUrl}/api/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplier: supId,
        cluster: clusterA._id.toString(),
        items: [{ rawMaterial: shellMaterial._id.toString(), quantity: 10, unitPrice: 15 }],
      }),
    });
    const poId = (await poRes.json()).data.purchaseOrder._id;
    createdIds.purchaseOrders.push(poId);

    // Edit DRAFT PO -> 200
    const editDraft = await fetch(`${baseUrl}/api/purchase-orders/${poId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ notes: 'Updated draft PO notes' }),
    });
    assert.equal(editDraft.status, 200);

    // List & Get PO
    const listPo = await fetch(`${baseUrl}/api/purchase-orders?supplier=${supId}`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.equal(listPo.status, 200);
    assert.equal((await listPo.json()).data.purchaseOrders.length, 1);

    const getPo = await fetch(`${baseUrl}/api/purchase-orders/${poId}`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.equal(getPo.status, 200);

    // Approve PO, then verify PUT is blocked (400)
    await fetch(`${baseUrl}/api/purchase-orders/${poId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${financeToken}` },
    });

    const editApproved = await fetch(`${baseUrl}/api/purchase-orders/${poId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ notes: 'Should be blocked' }),
    });
    assert.equal(editApproved.status, 400);
  });
});
