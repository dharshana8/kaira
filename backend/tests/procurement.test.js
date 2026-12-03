import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Inventory } from '../src/models/inventory.model.js';
import { InventoryMovement } from '../src/models/inventoryMovement.model.js';
import { PurchaseOrder } from '../src/models/purchaseOrder.model.js';
import { PurchaseOrderCounter } from '../src/models/purchaseOrderCounter.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { Supplier } from '../src/models/supplier.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_procurement_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Procure@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Supplier, Purchase Order & Goods Receipt Management', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let financeUser;
  let artisanUser;
  let adminToken;
  let managerAToken;
  let financeToken;
  let artisanToken;
  let clusterA;
  let shellMaterial;
  let polishMaterial;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await Promise.all([
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      PurchaseOrder.deleteMany({}),
      PurchaseOrderCounter.deleteMany({}),
      Supplier.deleteMany({}),
      RawMaterial.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [superAdmin, managerA, financeUser, artisanUser] = await Promise.all([
      User.create({
        name: 'Proc Admin',
        email: 'proc.admin@kaira.org',
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'Proc Manager',
        email: 'proc.manager@kaira.org',
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      }),
      User.create({
        name: 'Proc Finance',
        email: 'proc.finance@kaira.org',
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      }),
      User.create({
        name: 'Proc Artisan',
        email: 'proc.artisan@kaira.org',
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      }),
    ]);

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    financeToken = issueToken(financeUser);
    artisanToken = issueToken(artisanUser);

    clusterA = await Cluster.create({
      clusterName: 'Proc Cluster A',
      clusterCode: 'PROC-CLA',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
  });

  beforeEach(async () => {
    await Promise.all([
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      PurchaseOrder.deleteMany({}),
      PurchaseOrderCounter.deleteMany({}),
      Supplier.deleteMany({}),
      RawMaterial.deleteMany({}),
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
  });

  after(async () => {
    await Promise.all([
      InventoryMovement.deleteMany({}),
      Inventory.deleteMany({}),
      PurchaseOrder.deleteMany({}),
      PurchaseOrderCounter.deleteMany({}),
      Supplier.deleteMany({}),
      RawMaterial.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('18-21. creates, rejects duplicate code, updates, and deactivates suppliers', async () => {
    const createRes = await fetch(`${baseUrl}/api/suppliers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplierName: 'Pollachi Coconut Co-op',
        supplierCode: 'sup-001',
        phoneNumber: '9876543210',
        suppliedMaterials: [shellMaterial._id.toString()],
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(createBody.data.supplier.supplierCode, 'SUP-001');
    const supId = createBody.data.supplier._id;

    // Duplicate supplierCode -> 409
    const dupRes = await fetch(`${baseUrl}/api/suppliers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplierName: 'Dup',
        supplierCode: 'sup-001',
        phoneNumber: '9876543211',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Update supplier
    const putRes = await fetch(`${baseUrl}/api/suppliers/${supId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ paymentTerms: 'Net 30' }),
    });
    assert.equal((await putRes.json()).data.supplier.paymentTerms, 'Net 30');

    // Deactivate supplier
    const statusRes = await fetch(`${baseUrl}/api/suppliers/${supId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal((await statusRes.json()).data.supplier.isActive, false);
  });

  it('22-27. creates PO with backend totals, rejects invalid quantities, approves, validates transitions, and cancels', async () => {
    const supplier = await Supplier.create({
      supplierName: 'Eco Supplies',
      supplierCode: 'SUP-PO-1',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    // Reject invalid quantity (0)
    const badQty = await fetch(`${baseUrl}/api/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplier: supplier._id.toString(),
        cluster: clusterA._id.toString(),
        items: [{ rawMaterial: shellMaterial._id.toString(), quantity: 0, unitPrice: 10 }],
      }),
    });
    assert.equal(badQty.status, 400);

    // Create PO (ignore client grandTotal)
    const poRes = await fetch(`${baseUrl}/api/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        supplier: supplier._id.toString(),
        cluster: clusterA._id.toString(),
        grandTotal: 1,
        items: [
          {
            rawMaterial: shellMaterial._id.toString(),
            quantity: 100,
            unitPrice: 10,
            taxPercentage: 5,
          },
        ],
      }),
    });
    const poBody = await poRes.json();
    assert.equal(poRes.status, 201);
    assert.match(poBody.data.purchaseOrder.purchaseOrderNumber, /^KAIRA-PO-\d{4}-\d{6}$/);
    assert.equal(poBody.data.purchaseOrder.subtotal, 1000);
    assert.equal(poBody.data.purchaseOrder.totalTax, 50);
    assert.equal(poBody.data.purchaseOrder.grandTotal, 1050);
    const poId = poBody.data.purchaseOrder._id;

    // Invalid transition DRAFT -> RECEIVED rejected
    const badTrans = await fetch(`${baseUrl}/api/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'RECEIVED' }),
    });
    assert.equal(badTrans.status, 400);

    // Request PO
    await fetch(`${baseUrl}/api/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({ status: 'REQUESTED' }),
    });

    // CLUSTER_MANAGER cannot approve; FINANCE_MANAGER can approve
    const cmApprove = await fetch(`${baseUrl}/api/purchase-orders/${poId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${managerAToken}` },
    });
    assert.equal(cmApprove.status, 403);

    const finApprove = await fetch(`${baseUrl}/api/purchase-orders/${poId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    const finApproveBody = await finApprove.json();
    assert.equal(finApprove.status, 200);
    assert.equal(finApproveBody.data.purchaseOrder.status, 'APPROVED');

    // Cancel eligible PO
    const cancelRes = await fetch(`${baseUrl}/api/purchase-orders/${poId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancellationReason: 'Changed supplier' }),
    });
    assert.equal((await cancelRes.json()).data.purchaseOrder.status, 'CANCELLED');
  });

  it('28-33. supports partial and full goods receipt, prevents over-receiving and duplicate receipt, updates inventory and ledger', async () => {
    const supplier = await Supplier.create({
      supplierName: 'Reliable Co-op',
      supplierCode: 'SUP-GR-1',
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: superAdmin._id,
    });

    const poRes = await fetch(`${baseUrl}/api/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        supplier: supplier._id.toString(),
        cluster: clusterA._id.toString(),
        items: [
          { rawMaterial: shellMaterial._id.toString(), quantity: 100, unitPrice: 10 },
          { rawMaterial: polishMaterial._id.toString(), quantity: 500, unitPrice: 2 },
        ],
      }),
    });
    const poId = (await poRes.json()).data.purchaseOrder._id;

    await fetch(`${baseUrl}/api/purchase-orders/${poId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    // Partial receipt: 40 shells
    const partRes = await fetch(`${baseUrl}/api/purchase-orders/${poId}/receive`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        receiptReference: 'GRN-001',
        items: [{ rawMaterial: shellMaterial._id.toString(), quantityReceived: 40 }],
      }),
    });
    const partBody = await partRes.json();
    assert.equal(partRes.status, 200);
    assert.equal(partBody.data.purchaseOrder.status, 'PARTIALLY_RECEIVED');

    // Duplicate receiptReference -> 409
    const dupGrn = await fetch(`${baseUrl}/api/purchase-orders/${poId}/receive`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        receiptReference: 'GRN-001',
        items: [{ rawMaterial: shellMaterial._id.toString(), quantityReceived: 10 }],
      }),
    });
    assert.equal(dupGrn.status, 409);

    // Over-receiving (70 when only 60 remain) -> 400
    const overRes = await fetch(`${baseUrl}/api/purchase-orders/${poId}/receive`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        receiptReference: 'GRN-002',
        items: [{ rawMaterial: shellMaterial._id.toString(), quantityReceived: 70 }],
      }),
    });
    assert.equal(overRes.status, 400);

    // Receive remaining 60 shells + 500 ml polish -> RECEIVED
    const fullRes = await fetch(`${baseUrl}/api/purchase-orders/${poId}/receive`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerAToken}`,
      },
      body: JSON.stringify({
        receiptReference: 'GRN-003',
        items: [
          { rawMaterial: shellMaterial._id.toString(), quantityReceived: 60 },
          { rawMaterial: polishMaterial._id.toString(), quantityReceived: 500 },
        ],
      }),
    });
    const fullBody = await fullRes.json();
    assert.equal(fullRes.status, 200, JSON.stringify(fullBody));
    assert.equal(fullBody.data.purchaseOrder.status, 'RECEIVED');

    // Verify inventory & PURCHASE_RECEIPT movement ledger entries
    const shellInv = await Inventory.findOne({
      cluster: clusterA._id,
      rawMaterial: shellMaterial._id,
    });
    assert.equal(shellInv.quantityOnHand, 100);
    assert.equal(shellInv.availableQuantity, 100);

    const movements = await InventoryMovement.find({
      referenceType: 'GOODS_RECEIPT',
      referenceId: poId,
    });
    assert.equal(movements.length, 3);
    assert.ok(movements.every((m) => m.movementType === 'PURCHASE_RECEIPT'));

    // Artisan cannot create PO
    const artDenied = await fetch(`${baseUrl}/api/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${artisanToken}`,
      },
      body: JSON.stringify({
        supplier: supplier._id.toString(),
        cluster: clusterA._id.toString(),
        items: [{ rawMaterial: shellMaterial._id.toString(), quantity: 10, unitPrice: 10 }],
      }),
    });
    assert.equal(artDenied.status, 403);
  });
});
