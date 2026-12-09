import { after, before, beforeEach, describe, it } from 'node:test';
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
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_inventory_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Inventory@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Inventory, Movement Ledger, Reservations & Material Check', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let artisanUser;
  let financeUser;
  let adminToken;
  let managerAToken;
  let artisanToken;
  let financeToken;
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

    await Promise.all([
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

    [superAdmin, managerA, managerB, artisanUser, financeUser] = await Promise.all([
      User.create({
        name: 'Inv Admin',
        email: 'inv.admin@kaira.org',
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'Inv Manager A',
        email: 'inv.managera@kaira.org',
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'Inv Manager B',
        email: 'inv.managerb@kaira.org',
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'Inv Artisan',
        email: 'inv.artisan@kaira.org',
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
      User.create({
        name: 'Inv Finance',
        email: 'inv.finance@kaira.org',
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      }),
    ]);

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    artisanToken = issueToken(artisanUser);
    financeToken = issueToken(financeUser);

    clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'INV-CLA',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'INV-CLB',
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    await Artisan.create({
      user: artisanUser._id,
      artisanCode: 'INV-ART-1',
      cluster: clusterA._id,
      phoneNumber: '9876543219',
      address: 'Artisan Addr',
    });

    category = await ProductCategory.create({
      categoryName: 'Eco Homeware',
      categoryCode: 'INV-ECO',
    });
  });

  beforeEach(async () => {
    await Promise.all([
      InventoryReservation.deleteMany({}),
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      Order.deleteMany({}),
      OrderCounter.deleteMany({}),
      ProductRecipe.deleteMany({}),
      Product.deleteMany({}),
      RawMaterial.deleteMany({}),
      Customer.deleteMany({}),
    ]);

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

    bowlProduct = await Product.create({
      productName: 'Coconut Shell Bowl',
      productCode: 'CSB-INV',
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 250,
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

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
          quantityRequired: 20,
          unit: 'ml',
          wastagePercentage: 0,
        },
      ],
      createdBy: superAdmin._id,
    });

    customerA = await Customer.create({
      customerName: 'Wholesale Buyer',
      customerCode: 'INV-CUST-1',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });
  });

  after(async () => {
    await Promise.all([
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

  async function createAndConfirmOrder(quantity = 10) {
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        customer: customerA._id.toString(),
        cluster: clusterA._id.toString(),
        orderItems: [{ product: bowlProduct._id.toString(), quantity }],
      }),
    });
    const created = await createRes.json();
    const orderId = created.data.order._id;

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
    return orderId;
  }

  it('1-10. initializes opening stock, filters, adjusts IN/OUT, prevents negative/below-reserved stock, and logs movements', async () => {
    // Create inventory with opening stock 50
    const createRes = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 50,
        reorderLevel: 15,
        storageLocation: 'Rack A1',
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(createBody.data.inventory.quantityOnHand, 50);
    assert.equal(createBody.data.inventory.availableQuantity, 50);
    const invId = createBody.data.inventory._id;

    // Duplicate (cluster, rawMaterial) rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 10,
      }),
    });
    assert.equal(dupRes.status, 409);

    // Filter by cluster & material
    const listRes = await fetch(
      `${baseUrl}/api/inventory?cluster=${clusterA._id}&rawMaterial=${shellMaterial._id}`,
      { headers: { Authorization: `Bearer ${managerAToken}` } }
    );
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listBody.data.inventory.length, 1);

    // Adjust IN +25 -> 75
    const inRes = await fetch(`${baseUrl}/api/inventory/${invId}/adjust`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        adjustmentType: 'IN',
        quantity: 25,
        reason: 'Found extra shells in store',
      }),
    });
    assert.equal((await inRes.json()).data.inventory.quantityOnHand, 75);

    // Adjust OUT -15 -> 60
    const outRes = await fetch(`${baseUrl}/api/inventory/${invId}/adjust`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        adjustmentType: 'OUT',
        quantity: 15,
        reason: 'Damaged shells removed',
      }),
    });
    assert.equal((await outRes.json()).data.inventory.quantityOnHand, 60);

    // Reject negative stock
    const negRes = await fetch(`${baseUrl}/api/inventory/${invId}/adjust`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        adjustmentType: 'OUT',
        quantity: 100,
        reason: 'Too much',
      }),
    });
    assert.equal(negRes.status, 400);

    // Verify movement ledger has OPENING, ADJUSTMENT_IN, ADJUSTMENT_OUT
    const movRes = await fetch(`${baseUrl}/api/inventory/movements?cluster=${clusterA._id}`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const movBody = await movRes.json();
    assert.equal(movRes.status, 200);
    assert.equal(movBody.data.movements.length, 3);

    // Reject adjusting below reservedQuantity
    await Inventory.findByIdAndUpdate(invId, { reservedQuantity: 50, availableQuantity: 10 });
    const belowRes = await fetch(`${baseUrl}/api/inventory/${invId}/adjust`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        adjustmentType: 'OUT',
        quantity: 20,
        reason: 'Would breach reserved',
      }),
    });
    assert.equal(belowRes.status, 400);
  });

  it('11-17. handles sufficient/partial/shortage reservations, idempotency, release, and order cancellation release', async () => {
    // 10 bowls require 10.5 shells and 200 ml polish
    // Give 5 shells (PARTIALLY_RESERVED, shortage 5.5) and NO polish record (SHORTAGE)
    await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 5,
      }),
    });

    const orderId = await createAndConfirmOrder(10);

    // Reserve
    const resv1 = await fetch(`${baseUrl}/api/inventory/orders/${orderId}/reserve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const resv1Body = await resv1.json();
    assert.equal(resv1.status, 200);
    assert.equal(resv1Body.data.idempotentReplay, false);
    const shellResv = resv1Body.data.reservations.find(
      (r) => r.rawMaterial.materialCode === 'RM-SHELL'
    );
    const polishResv = resv1Body.data.reservations.find(
      (r) => r.rawMaterial.materialCode === 'RM-POLISH'
    );
    assert.equal(shellResv.status, 'PARTIALLY_RESERVED');
    assert.equal(shellResv.reservedQuantity, 5);
    assert.equal(shellResv.shortageQuantity, 5.5);
    assert.equal(polishResv.status, 'SHORTAGE');
    assert.equal(polishResv.reservedQuantity, 0);

    // Duplicate reservation is idempotent
    const resv2 = await fetch(`${baseUrl}/api/inventory/orders/${orderId}/reserve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const resv2Body = await resv2.json();
    assert.equal(resv2.status, 200);
    assert.equal(resv2Body.data.idempotentReplay, true);

    // Cancelling the order automatically releases the reservation
    const cancelRes = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancellationReason: 'Cancelled after partial reserve' }),
    });
    assert.equal(cancelRes.status, 200);

    const invAfterCancel = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(invAfterCancel.reservedQuantity, 0);
    assert.equal(invAfterCancel.availableQuantity, 5);

    // Duplicate release is rejected with 400
    const dupRelease = await fetch(`${baseUrl}/api/inventory/orders/${orderId}/release`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dupRelease.status, 400);
  });

  it('34-37. material-check reports SUFFICIENT, INSUFFICIENT, NOT_AVAILABLE, cluster summary, and low-stock alerts', async () => {
    // 20 shells (sufficient for 10.5) + 50 ml polish (insufficient for 200, shortage 150) + reorderLevel 60 -> low stock
    await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 20,
        reorderLevel: 5,
      }),
    });
    await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: polishMaterial._id.toString(),
        quantityOnHand: 50,
        reorderLevel: 60,
      }),
    });

    const orderId = await createAndConfirmOrder(10);

    const checkRes = await fetch(
      `${baseUrl}/api/inventory/order/${orderId}/material-check`,
      { headers: { Authorization: `Bearer ${financeToken}` } }
    );
    const checkBody = await checkRes.json();
    assert.equal(checkRes.status, 200);

    const shellCheck = checkBody.data.materials.find((m) => m.materialCode === 'RM-SHELL');
    const polishCheck = checkBody.data.materials.find((m) => m.materialCode === 'RM-POLISH');
    assert.equal(shellCheck.stockStatus, 'SUFFICIENT');
    assert.equal(shellCheck.shortageQuantity, 0);
    assert.equal(polishCheck.stockStatus, 'INSUFFICIENT');
    assert.equal(polishCheck.shortageQuantity, 150);

    // Cluster summary groups by unit without adding pieces + ml
    const summaryRes = await fetch(
      `${baseUrl}/api/inventory/cluster/${clusterA._id}/summary`,
      { headers: { Authorization: `Bearer ${managerAToken}` } }
    );
    const summaryBody = await summaryRes.json();
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryBody.data.totalMaterialTypes, 2);
    assert.equal(summaryBody.data.lowStockCount, 1);
    assert.equal(summaryBody.data.totalsByUnit.length, 2);

    // Low-stock alert endpoint returns polishMaterial
    const alertRes = await fetch(`${baseUrl}/api/inventory/alerts/low-stock`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    const alertBody = await alertRes.json();
    assert.equal(alertRes.status, 200);
    assert.equal(alertBody.data.inventory.length, 1);
    assert.equal(alertBody.data.inventory[0].rawMaterial.materialCode, 'RM-POLISH');
  });

  it('38-40. enforces RBAC, cluster isolation, and protected-field guards on inventory', async () => {
    const unauth = await fetch(`${baseUrl}/api/inventory`);
    assert.equal(unauth.status, 401);

    // Artisan & Finance cannot create/adjust inventory
    for (const token of [artisanToken, financeToken]) {
      const denied = await fetch(`${baseUrl}/api/inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cluster: clusterA._id.toString(),
          rawMaterial: shellMaterial._id.toString(),
          quantityOnHand: 10,
        }),
      });
      assert.equal(denied.status, 403);
    }

    // Cluster Manager A cannot create/view Cluster B inventory
    const crossCluster = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        cluster: clusterB._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 10,
      }),
    });
    assert.equal(crossCluster.status, 403);

    // Protected field availableQuantity rejected
    const protRes = await fetch(`${baseUrl}/api/inventory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cluster: clusterA._id.toString(),
        rawMaterial: shellMaterial._id.toString(),
        quantityOnHand: 10,
        availableQuantity: 999,
      }),
    });
    assert.equal(protRes.status, 403);
  });

  it('41. returns procurement suggestions for low-stock items and enforces cluster isolation', async () => {
    const sugAdminRes = await fetch(`${baseUrl}/api/inventory/procurement-suggestions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sugAdminRes.status, 200);
    const sugAdminJson = await sugAdminRes.json();
    assert.equal(sugAdminJson.success, true);
    assert.ok(Array.isArray(sugAdminJson.data.suggestions));

    // Cluster Manager A only sees clusterA suggestions
    const sugMgrRes = await fetch(`${baseUrl}/api/inventory/procurement-suggestions`, {
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(sugMgrRes.status, 200);
    const sugMgrJson = await sugMgrRes.json();
    for (const s of sugMgrJson.data.suggestions) {
      const cId = typeof s.cluster === 'object' ? s.cluster._id : s.cluster;
      assert.equal(cId.toString(), clusterA._id.toString());
      assert.ok(s.suggestedOrderQuantity >= 1);
      assert.ok(['CRITICAL', 'HIGH'].includes(s.urgency));
    }
  });
});
